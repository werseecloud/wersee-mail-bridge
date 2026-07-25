-- Connected Gmail, Microsoft 365 and generic IMAP/SMTP accounts for the static Wersee Mail client.
-- Secrets and provider tokens never appear in public tables. They are stored in Supabase Vault.

create table if not exists public.mail_bridge_connected_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('gmail','microsoft','imap')),
  email text not null,
  display_name text not null default '',
  status text not null default 'authorization_required' check (status in ('authorization_required','pending_verification','connected','error','disabled')),
  auth_type text not null default 'oauth2' check (auth_type in ('oauth2','password')),
  sync_enabled boolean not null default true,
  send_enabled boolean not null default true,
  provider_config jsonb not null default '{}'::jsonb,
  secret_name text,
  scopes text[] not null default '{}'::text[],
  token_expires_at timestamptz,
  last_synced_at timestamptz,
  next_sync_at timestamptz not null default now(),
  sync_cursor text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, provider, email)
);

create index if not exists mail_bridge_connected_accounts_sync_idx
  on public.mail_bridge_connected_accounts(status, sync_enabled, next_sync_at)
  where status='connected' and sync_enabled;
create index if not exists mail_bridge_connected_accounts_user_idx
  on public.mail_bridge_connected_accounts(user_id, created_at desc);

create table if not exists public.mail_bridge_oauth_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.mail_bridge_connected_accounts(id) on delete cascade,
  provider text not null check (provider in ('gmail','microsoft')),
  state_hash text not null unique,
  verifier_secret_name text not null,
  redirect_uri text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mail_bridge_oauth_states_expiry_idx on public.mail_bridge_oauth_states(expires_at) where used_at is null;

create table if not exists public.mail_bridge_provider_messages (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.mail_bridge_connected_accounts(id) on delete cascade,
  provider_message_id text not null,
  provider_thread_id text,
  inbound_email_id uuid references public.resend_inbound_emails(id) on delete cascade,
  direction text not null default 'inbound' check (direction in ('inbound','outbound')),
  provider_data jsonb not null default '{}'::jsonb,
  received_at timestamptz,
  created_at timestamptz not null default now(),
  unique(account_id, provider_message_id, direction)
);
create index if not exists mail_bridge_provider_messages_inbound_idx on public.mail_bridge_provider_messages(inbound_email_id);

alter table public.resend_inbound_emails
  add column if not exists source_provider text not null default 'resend',
  add column if not exists source_account_id uuid references public.mail_bridge_connected_accounts(id) on delete set null,
  add column if not exists provider_external_id text;
create unique index if not exists resend_inbound_provider_external_unique
  on public.resend_inbound_emails(source_account_id, provider_external_id)
  where source_account_id is not null and provider_external_id is not null;
create index if not exists resend_inbound_source_account_idx on public.resend_inbound_emails(source_account_id, received_at desc);

alter table public.mail_bridge_identities
  add column if not exists connected_account_id uuid references public.mail_bridge_connected_accounts(id) on delete set null;
create unique index if not exists mail_bridge_identities_connected_account_unique
  on public.mail_bridge_identities(connected_account_id)
  where connected_account_id is not null;

alter table public.mail_bridge_connected_accounts enable row level security;
alter table public.mail_bridge_oauth_states enable row level security;
alter table public.mail_bridge_provider_messages enable row level security;

revoke all on public.mail_bridge_connected_accounts from anon, authenticated;
revoke all on public.mail_bridge_oauth_states from anon, authenticated;
revoke all on public.mail_bridge_provider_messages from anon, authenticated;
grant select on public.mail_bridge_connected_accounts to authenticated;
grant select on public.mail_bridge_provider_messages to authenticated;

create policy mail_bridge_connected_accounts_admin_select
on public.mail_bridge_connected_accounts for select to authenticated
using (public.is_resend_inbox_admin() and user_id = auth.uid());

create policy mail_bridge_provider_messages_admin_select
on public.mail_bridge_provider_messages for select to authenticated
using (
  public.is_resend_inbox_admin()
  and exists (
    select 1 from public.mail_bridge_connected_accounts a
    where a.id=account_id and a.user_id=auth.uid()
  )
);

create or replace function public.mail_bridge_store_account_secret(
  p_account_id uuid,
  p_secret text,
  p_description text default 'Wersee connected mail account credential'
) returns text
language plpgsql security definer set search_path=''
as $$
declare
  v_name text := 'mail_bridge_account_' || replace(p_account_id::text,'-','_');
  v_id uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  if length(coalesce(p_secret,'')) < 8 then raise exception 'secret is invalid'; end if;
  select id into v_id from vault.secrets where name=v_name order by created_at desc limit 1;
  if v_id is null then
    perform vault.create_secret(p_secret, v_name, p_description, null);
  else
    perform vault.update_secret(v_id, p_secret, v_name, p_description, null);
  end if;
  update public.mail_bridge_connected_accounts set secret_name=v_name,updated_at=now() where id=p_account_id;
  return v_name;
end;
$$;

create or replace function public.mail_bridge_create_oauth_state(
  p_account_id uuid,
  p_provider text,
  p_state_hash text,
  p_verifier text,
  p_redirect_uri text,
  p_expires_at timestamptz
) returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  v_user uuid;
  v_state_id uuid;
  v_secret_name text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  select user_id into v_user from public.mail_bridge_connected_accounts where id=p_account_id;
  if v_user is null then raise exception 'account not found'; end if;
  insert into public.mail_bridge_oauth_states(user_id,account_id,provider,state_hash,verifier_secret_name,redirect_uri,expires_at)
  values(v_user,p_account_id,p_provider,p_state_hash,'pending',p_redirect_uri,p_expires_at)
  returning id into v_state_id;
  v_secret_name := 'mail_bridge_oauth_' || replace(v_state_id::text,'-','_');
  perform vault.create_secret(p_verifier,v_secret_name,'Temporary OAuth PKCE verifier',null);
  update public.mail_bridge_oauth_states set verifier_secret_name=v_secret_name where id=v_state_id;
  return v_state_id;
end;
$$;

create or replace function public.mail_bridge_complete_connected_account(
  p_account_id uuid,
  p_email text,
  p_display_name text,
  p_secret text,
  p_scopes text[],
  p_expires_at timestamptz,
  p_provider_config jsonb default '{}'::jsonb
) returns void
language plpgsql security definer set search_path=''
as $$
declare v_secret_name text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  v_secret_name := public.mail_bridge_store_account_secret(p_account_id,p_secret,'OAuth tokens for a connected business mailbox');
  update public.mail_bridge_connected_accounts
  set email=lower(trim(p_email)),display_name=coalesce(nullif(trim(p_display_name),''),split_part(p_email,'@',1)),status='connected',
      secret_name=v_secret_name,scopes=coalesce(p_scopes,'{}'::text[]),token_expires_at=p_expires_at,
      provider_config=coalesce(provider_config,'{}'::jsonb)||coalesce(p_provider_config,'{}'::jsonb),last_error=null,next_sync_at=now(),updated_at=now()
  where id=p_account_id;

  insert into public.mail_bridge_identities(email,display_name,provider,is_default,enabled,connected_account_id)
  select lower(trim(p_email)),coalesce(nullif(trim(p_display_name),''),split_part(p_email,'@',1)),provider,false,true,id
  from public.mail_bridge_connected_accounts where id=p_account_id
  on conflict (connected_account_id) where connected_account_id is not null
  do update set email=excluded.email,display_name=excluded.display_name,provider=excluded.provider,enabled=true,updated_at=now();
end;
$$;

revoke all on function public.mail_bridge_store_account_secret(uuid,text,text) from public, anon, authenticated;
revoke all on function public.mail_bridge_create_oauth_state(uuid,text,text,text,text,timestamptz) from public, anon, authenticated;
revoke all on function public.mail_bridge_complete_connected_account(uuid,text,text,text,text[],timestamptz,jsonb) from public, anon, authenticated;
grant execute on function public.mail_bridge_store_account_secret(uuid,text,text) to service_role;
grant execute on function public.mail_bridge_create_oauth_state(uuid,text,text,text,text,timestamptz) to service_role;
grant execute on function public.mail_bridge_complete_connected_account(uuid,text,text,text,text[],timestamptz,jsonb) to service_role;

-- Prepare the owner's Gmail connection without granting provider access. The user still completes OAuth consent.
insert into public.mail_bridge_connected_accounts(user_id,provider,email,display_name,status,auth_type,sync_enabled,send_enabled,provider_config)
select u.id,'gmail','raevenvoge2@gmail.com','Raeven Gmail','authorization_required','oauth2',true,true,
       jsonb_build_object('prepared_by','wersee-mail-v3','requested_scopes',jsonb_build_array('gmail.readonly','gmail.send','gmail.modify'))
from auth.users u
where lower(u.email)=lower('raevenvoge2@gmail.com')
on conflict(user_id,provider,email) do update set
  display_name=excluded.display_name,
  status=case when public.mail_bridge_connected_accounts.status='connected' then 'connected' else 'authorization_required' end,
  provider_config=public.mail_bridge_connected_accounts.provider_config||excluded.provider_config,
  updated_at=now();

alter table public.mail_bridge_connected_accounts replica identity full;
do $$ begin
  alter publication supabase_realtime add table public.mail_bridge_connected_accounts;
exception when duplicate_object then null; end $$;
