-- Wersee Mail Bridge 2.0: outbound mail, drafts, summaries, automations,
-- AI jobs and Supabase Realtime support.

create table if not exists public.mail_bridge_identities (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  display_name text not null default 'Wersee',
  provider text not null default 'resend' check (provider in ('resend','strato_smtp')),
  provider_config jsonb not null default '{}'::jsonb,
  signature_text text,
  signature_html text,
  enabled boolean not null default true,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')
);

create unique index if not exists mail_bridge_one_default_identity_idx
  on public.mail_bridge_identities ((is_default)) where is_default;

insert into public.mail_bridge_identities(email,display_name,provider,provider_config,is_default,enabled)
values
  ('hello@wersee.com','Wersee','resend','{"from_name":"Wersee"}'::jsonb,true,true),
  ('mailbridge@wersee.com','Wersee Mail Bridge','resend','{"from_name":"Wersee Mail Bridge"}'::jsonb,false,true)
on conflict (email) do update set
  display_name=excluded.display_name,
  provider=excluded.provider,
  provider_config=public.mail_bridge_identities.provider_config || excluded.provider_config,
  enabled=true,
  updated_at=now();

create table if not exists public.mail_bridge_outbound_messages (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  identity_id uuid not null references public.mail_bridge_identities(id) on delete restrict,
  thread_key text,
  in_reply_to_inbound_id uuid references public.resend_inbound_emails(id) on delete set null,
  parent_outbound_id uuid references public.mail_bridge_outbound_messages(id) on delete set null,
  to_addresses text[] not null default '{}'::text[],
  cc_addresses text[] not null default '{}'::text[],
  bcc_addresses text[] not null default '{}'::text[],
  reply_to_addresses text[] not null default '{}'::text[],
  subject text not null default '',
  text_body text,
  html_body text,
  headers jsonb not null default '{}'::jsonb,
  status text not null default 'draft' check (status in ('draft','queued','processing','sent','delivered','failed','cancelled')),
  provider text,
  provider_message_id text,
  idempotency_key text not null unique default ('outbound:' || gen_random_uuid()::text),
  scheduled_at timestamptz not null default now(),
  next_attempt_at timestamptz not null default now(),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  locked_at timestamptz,
  locked_by text,
  last_error_code text,
  last_error text,
  sent_at timestamptz,
  delivered_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  bounced_at timestamptz,
  complained_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (cardinality(to_addresses) between 0 and 50),
  check (cardinality(cc_addresses) between 0 and 50),
  check (cardinality(bcc_addresses) between 0 and 50),
  check (length(subject) <= 998),
  check (coalesce(length(text_body),0) <= 2000000),
  check (coalesce(length(html_body),0) <= 4000000)
);

create index if not exists mail_bridge_outbound_status_idx
  on public.mail_bridge_outbound_messages(status,next_attempt_at,scheduled_at);
create index if not exists mail_bridge_outbound_thread_idx
  on public.mail_bridge_outbound_messages(thread_key,created_at desc);
create index if not exists mail_bridge_outbound_provider_id_idx
  on public.mail_bridge_outbound_messages(provider_message_id) where provider_message_id is not null;
create index if not exists mail_bridge_outbound_reply_idx
  on public.mail_bridge_outbound_messages(in_reply_to_inbound_id) where in_reply_to_inbound_id is not null;

create table if not exists public.mail_bridge_outbound_attachments (
  id uuid primary key default gen_random_uuid(),
  outbound_message_id uuid not null references public.mail_bridge_outbound_messages(id) on delete cascade,
  storage_bucket text not null default 'mail-bridge-outbound-attachments',
  storage_path text not null,
  filename text not null,
  content_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes between 0 and 24000000),
  sha256 text,
  scan_status text not null default 'pending' check (scan_status in ('pending','clean','suspicious','malicious','error')),
  created_at timestamptz not null default now(),
  unique(outbound_message_id,storage_path)
);

create index if not exists mail_bridge_outbound_attachments_message_idx
  on public.mail_bridge_outbound_attachments(outbound_message_id);

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('mail-bridge-outbound-attachments','mail-bridge-outbound-attachments',false,24000000,null)
on conflict(id) do update set public=false,file_size_limit=24000000;

create table if not exists public.mail_bridge_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null,
  entity_type text not null check (entity_type in ('inbound','outbound','draft','automation','summary','ai','system')),
  entity_id uuid,
  inbound_email_id uuid references public.resend_inbound_emails(id) on delete cascade,
  outbound_message_id uuid references public.mail_bridge_outbound_messages(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists mail_bridge_events_created_idx on public.mail_bridge_events(created_at desc);
create index if not exists mail_bridge_events_type_idx on public.mail_bridge_events(event_type,created_at desc);

create table if not exists public.mail_bridge_automations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  enabled boolean not null default true,
  trigger_type text not null check (trigger_type in ('inbound_received','label_applied','outbound_status','schedule','manual')),
  trigger_config jsonb not null default '{}'::jsonb,
  condition_config jsonb not null default '{}'::jsonb,
  actions jsonb not null default '[]'::jsonb,
  priority smallint not null default 100 check (priority between 1 and 1000),
  created_by uuid references auth.users(id) on delete set null,
  next_run_at timestamptz,
  last_run_at timestamptz,
  run_count bigint not null default 0,
  success_count bigint not null default 0,
  failure_count bigint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (jsonb_typeof(actions)='array')
);

create index if not exists mail_bridge_automations_trigger_idx
  on public.mail_bridge_automations(enabled,trigger_type,priority);
create index if not exists mail_bridge_automations_schedule_idx
  on public.mail_bridge_automations(enabled,next_run_at) where trigger_type='schedule';

create table if not exists public.mail_bridge_automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references public.mail_bridge_automations(id) on delete cascade,
  event_id uuid references public.mail_bridge_events(id) on delete set null,
  inbound_email_id uuid references public.resend_inbound_emails(id) on delete cascade,
  outbound_message_id uuid references public.mail_bridge_outbound_messages(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','processing','waiting','completed','failed','skipped','cancelled')),
  input jsonb not null default '{}'::jsonb,
  output jsonb not null default '{}'::jsonb,
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(automation_id,event_id)
);

create index if not exists mail_bridge_automation_runs_queue_idx
  on public.mail_bridge_automation_runs(status,next_attempt_at,created_at);

create table if not exists public.mail_bridge_ai_jobs (
  id uuid primary key default gen_random_uuid(),
  job_type text not null check (job_type in ('message_summary','draft_reply','action_items','classification','digest_summary')),
  inbound_email_id uuid references public.resend_inbound_emails(id) on delete cascade,
  outbound_message_id uuid references public.mail_bridge_outbound_messages(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','processing','waiting_for_provider','completed','failed','cancelled')),
  provider text not null default 'openai',
  model text not null default 'gpt-5.6',
  input jsonb not null default '{}'::jsonb,
  result jsonb not null default '{}'::jsonb,
  attempt_count integer not null default 0,
  max_attempts integer not null default 5,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  check (inbound_email_id is not null or outbound_message_id is not null or job_type='digest_summary')
);

create index if not exists mail_bridge_ai_jobs_queue_idx
  on public.mail_bridge_ai_jobs(status,next_attempt_at,created_at);
create unique index if not exists mail_bridge_ai_message_summary_once_idx
  on public.mail_bridge_ai_jobs(inbound_email_id,job_type)
  where inbound_email_id is not null and job_type in ('message_summary','action_items','classification');

alter table public.resend_inbound_emails
  add column if not exists ai_summary text,
  add column if not exists ai_action_items jsonb not null default '[]'::jsonb,
  add column if not exists ai_sentiment text,
  add column if not exists ai_reply_draft text,
  add column if not exists ai_provider text,
  add column if not exists ai_model text,
  add column if not exists ai_processed_at timestamptz;

create table if not exists public.mail_bridge_summary_subscriptions (
  id uuid primary key default gen_random_uuid(),
  recipient text not null,
  frequency text not null default 'daily' check (frequency in ('daily','weekdays','weekly')),
  timezone text not null default 'Europe/Amsterdam',
  local_time time not null default '08:00',
  weekday smallint not null default 1 check (weekday between 0 and 6),
  include_folders text[] not null default '{}'::text[],
  include_labels text[] not null default '{}'::text[],
  include_unread boolean not null default true,
  include_quarantine boolean not null default true,
  include_delivery_failures boolean not null default true,
  ai_enabled boolean not null default true,
  enabled boolean not null default true,
  last_sent_at timestamptz,
  next_run_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(recipient,frequency),
  check (recipient ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')
);

create index if not exists mail_bridge_summary_due_idx
  on public.mail_bridge_summary_subscriptions(enabled,next_run_at);

create table if not exists public.mail_bridge_summary_runs (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.mail_bridge_summary_subscriptions(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','processing','sent','failed','cancelled')),
  period_start timestamptz not null,
  period_end timestamptz not null,
  subject text,
  text_body text,
  html_body text,
  summary_payload jsonb not null default '{}'::jsonb,
  provider_message_id text,
  attempt_count integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  error text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(subscription_id,period_start,period_end)
);

create index if not exists mail_bridge_summary_runs_queue_idx
  on public.mail_bridge_summary_runs(status,next_attempt_at,created_at);

create table if not exists public.mail_bridge_mcp_audit (
  id uuid primary key default gen_random_uuid(),
  request_id text,
  tool_name text not null,
  actor text,
  arguments_hash text,
  status text not null,
  result_preview jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists mail_bridge_mcp_audit_created_idx on public.mail_bridge_mcp_audit(created_at desc);

-- Admin RLS. Service-role workers bypass RLS.
do $$
declare t text;
begin
  foreach t in array array[
    'mail_bridge_identities','mail_bridge_outbound_messages','mail_bridge_outbound_attachments',
    'mail_bridge_events','mail_bridge_automations','mail_bridge_automation_runs','mail_bridge_ai_jobs',
    'mail_bridge_summary_subscriptions','mail_bridge_summary_runs','mail_bridge_mcp_audit'
  ] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('drop policy if exists %I on public.%I','mail_bridge_admin_all_'||t,t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.is_resend_inbox_admin()) with check (public.is_resend_inbox_admin())',
      'mail_bridge_admin_all_'||t,t
    );
    execute format('revoke all on public.%I from anon',t);
    execute format('grant select,insert,update,delete on public.%I to authenticated',t);
    execute format('grant all on public.%I to service_role',t);
  end loop;
end $$;

-- Private outbound attachment storage. Browser/API access is only through
-- authenticated, server-side signed operations.
drop policy if exists mail_bridge_outbound_storage_admin_select on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_insert on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_update on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_delete on storage.objects;
create policy mail_bridge_outbound_storage_admin_select on storage.objects for select to authenticated
  using (bucket_id='mail-bridge-outbound-attachments' and public.is_resend_inbox_admin());
create policy mail_bridge_outbound_storage_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id='mail-bridge-outbound-attachments' and public.is_resend_inbox_admin());
create policy mail_bridge_outbound_storage_admin_update on storage.objects for update to authenticated
  using (bucket_id='mail-bridge-outbound-attachments' and public.is_resend_inbox_admin())
  with check (bucket_id='mail-bridge-outbound-attachments' and public.is_resend_inbox_admin());
create policy mail_bridge_outbound_storage_admin_delete on storage.objects for delete to authenticated
  using (bucket_id='mail-bridge-outbound-attachments' and public.is_resend_inbox_admin());

create or replace function public.mail_bridge_actor_allowed()
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select coalesce(auth.role(),'')='service_role' or public.is_resend_inbox_admin();
$$;
revoke all on function public.mail_bridge_actor_allowed() from public,anon;
grant execute on function public.mail_bridge_actor_allowed() to authenticated,service_role;

create or replace function public.mail_bridge_validate_addresses(p_addresses text[], p_allow_empty boolean default false)
returns text[]
language plpgsql
immutable
set search_path=''
as $$
declare v text; out_addresses text[]='{}'::text[];
begin
  if cardinality(coalesce(p_addresses,'{}'::text[]))=0 then
    if p_allow_empty then return '{}'::text[]; end if;
    raise exception 'at least one recipient is required';
  end if;
  if cardinality(p_addresses)>50 then raise exception 'too many recipients'; end if;
  foreach v in array p_addresses loop
    v:=lower(trim(v));
    if v !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then raise exception 'invalid email address'; end if;
    if not v=any(out_addresses) then out_addresses:=array_append(out_addresses,v); end if;
  end loop;
  return out_addresses;
end;
$$;
revoke all on function public.mail_bridge_validate_addresses(text[],boolean) from public,anon;
grant execute on function public.mail_bridge_validate_addresses(text[],boolean) to authenticated,service_role;

create or replace function public.mail_bridge_queue_outbound(
  p_identity_email text,
  p_to text[],
  p_subject text,
  p_text text default null,
  p_html text default null,
  p_cc text[] default '{}'::text[],
  p_bcc text[] default '{}'::text[],
  p_reply_to text[] default '{}'::text[],
  p_headers jsonb default '{}'::jsonb,
  p_in_reply_to_inbound_id uuid default null,
  p_thread_key text default null,
  p_scheduled_at timestamptz default now(),
  p_idempotency_key text default null,
  p_as_draft boolean default false
)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare
  v_identity public.mail_bridge_identities%rowtype;
  v_id uuid;
  v_subject text:=regexp_replace(coalesce(p_subject,''),'[\r\n]+',' ','g');
  v_key text:=coalesce(nullif(trim(p_idempotency_key),''),'outbound:'||gen_random_uuid()::text);
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  select * into v_identity from public.mail_bridge_identities
    where lower(email)=lower(trim(p_identity_email)) and enabled limit 1;
  if not found then raise exception 'sender identity unavailable'; end if;
  if length(v_subject)>998 then raise exception 'subject too long'; end if;
  if coalesce(length(p_text),0)>2000000 or coalesce(length(p_html),0)>4000000 then raise exception 'body too large'; end if;
  insert into public.mail_bridge_outbound_messages(
    created_by,identity_id,thread_key,in_reply_to_inbound_id,to_addresses,cc_addresses,bcc_addresses,
    reply_to_addresses,subject,text_body,html_body,headers,status,scheduled_at,next_attempt_at,idempotency_key
  ) values(
    case when auth.role()='service_role' then null else auth.uid() end,
    v_identity.id,p_thread_key,p_in_reply_to_inbound_id,
    public.mail_bridge_validate_addresses(p_to,p_as_draft),
    public.mail_bridge_validate_addresses(coalesce(p_cc,'{}'::text[]),true),
    public.mail_bridge_validate_addresses(coalesce(p_bcc,'{}'::text[]),true),
    public.mail_bridge_validate_addresses(coalesce(p_reply_to,'{}'::text[]),true),
    v_subject,p_text,p_html,coalesce(p_headers,'{}'::jsonb),case when p_as_draft then 'draft' else 'queued' end,
    greatest(coalesce(p_scheduled_at,now()),now()),greatest(coalesce(p_scheduled_at,now()),now()),v_key
  ) on conflict(idempotency_key) do update set updated_at=now()
  returning id into v_id;
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,outbound_message_id,payload)
    values(case when p_as_draft then 'draft.saved' else 'outbound.queued' end,
      case when p_as_draft then 'draft' else 'outbound' end,v_id,v_id,jsonb_build_object('subject',v_subject));
  return v_id;
end;
$$;
revoke all on function public.mail_bridge_queue_outbound(text,text[],text,text,text,text[],text[],text[],jsonb,uuid,text,timestamptz,text,boolean) from public,anon;
grant execute on function public.mail_bridge_queue_outbound(text,text[],text,text,text,text[],text[],text[],jsonb,uuid,text,timestamptz,text,boolean) to authenticated,service_role;

create or replace function public.mail_bridge_queue_reply(
  p_inbound_id uuid,
  p_identity_email text,
  p_text text,
  p_html text default null,
  p_subject text default null,
  p_reply_all boolean default false,
  p_idempotency_key text default null,
  p_as_draft boolean default false
)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare e public.resend_inbound_emails%rowtype; v_to text[]; v_cc text[]='{}'::text[]; v_subject text; v_headers jsonb;
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  select * into e from public.resend_inbound_emails where id=p_inbound_id;
  if not found then raise exception 'message not found'; end if;
  v_to:=case when cardinality(e.reply_to)>0 then e.reply_to else array[regexp_replace(lower(e.sender),'^.*<([^>]+)>.*$','\1')] end;
  if p_reply_all then
    v_cc:=array(select distinct x from unnest(coalesce(e.recipients,'{}'::text[])||coalesce(e.cc,'{}'::text[])) x
      where lower(x)<>lower(p_identity_email) and lower(x)<>all(v_to));
  end if;
  v_subject:=coalesce(nullif(trim(p_subject),''),case when coalesce(e.subject,'')~*'^re:' then e.subject else 'Re: '||coalesce(e.subject,'') end);
  v_headers:=jsonb_strip_nulls(jsonb_build_object(
    'In-Reply-To',nullif(e.message_id,''),
    'References',nullif(coalesce(e.headers->>'references',e.message_id),''),
    'X-Wersee-Reply-To-Inbound',e.id::text
  ));
  return public.mail_bridge_queue_outbound(p_identity_email,v_to,v_subject,p_text,p_html,v_cc,'{}'::text[],'{}'::text[],v_headers,e.id,e.thread_key,now(),p_idempotency_key,p_as_draft);
end;
$$;
revoke all on function public.mail_bridge_queue_reply(uuid,text,text,text,text,boolean,text,boolean) from public,anon;
grant execute on function public.mail_bridge_queue_reply(uuid,text,text,text,text,boolean,text,boolean) to authenticated,service_role;

create or replace function public.mail_bridge_claim_outbound(p_limit integer default 10,p_worker text default 'outbound-worker')
returns setof public.mail_bridge_outbound_messages
language plpgsql
security definer
set search_path=''
as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  return query
  with picked as (
    select id from public.mail_bridge_outbound_messages
    where status in ('queued','failed') and next_attempt_at<=now() and scheduled_at<=now() and attempt_count<max_attempts
    order by scheduled_at,created_at for update skip locked limit greatest(1,least(p_limit,25))
  )
  update public.mail_bridge_outbound_messages m set
    status='processing',attempt_count=m.attempt_count+1,locked_at=now(),locked_by=left(coalesce(p_worker,'worker'),128),updated_at=now()
  from picked where m.id=picked.id returning m.*;
end;
$$;
revoke all on function public.mail_bridge_claim_outbound(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_outbound(integer,text) to service_role;

create or replace function public.mail_bridge_mark_outbound_sent(p_id uuid,p_provider text,p_provider_message_id text,p_metadata jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  update public.mail_bridge_outbound_messages set status='sent',provider=p_provider,provider_message_id=p_provider_message_id,
    sent_at=coalesce(sent_at,now()),last_error_code=null,last_error=null,locked_at=null,locked_by=null,
    headers=headers||jsonb_build_object('delivery_metadata',coalesce(p_metadata,'{}'::jsonb)),updated_at=now() where id=p_id;
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,outbound_message_id,payload)
    values('outbound.sent','outbound',p_id,p_id,jsonb_build_object('provider',p_provider,'provider_message_id',p_provider_message_id));
end;$$;
revoke all on function public.mail_bridge_mark_outbound_sent(uuid,text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mail_bridge_mark_outbound_sent(uuid,text,text,jsonb) to service_role;

create or replace function public.mail_bridge_mark_outbound_failed(p_id uuid,p_code text,p_error text,p_retryable boolean default true)
returns void language plpgsql security definer set search_path='' as $$
declare m public.mail_bridge_outbound_messages%rowtype; v_next timestamptz;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select * into m from public.mail_bridge_outbound_messages where id=p_id for update;
  if not found then return; end if;
  v_next:=now()+make_interval(secs=>least(21600,greatest(30,(power(2,greatest(0,m.attempt_count-1))*60)::integer)));
  update public.mail_bridge_outbound_messages set
    status=case when p_retryable and attempt_count<max_attempts then 'failed' else 'cancelled' end,
    next_attempt_at=v_next,last_error_code=left(coalesce(p_code,'delivery_error'),100),
    last_error=left(regexp_replace(coalesce(p_error,'delivery failed'),'[\r\n\0]+',' ','g'),2000),
    locked_at=null,locked_by=null,updated_at=now() where id=p_id;
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,outbound_message_id,payload)
    values('outbound.failed','outbound',p_id,p_id,jsonb_build_object('code',p_code,'retryable',p_retryable));
end;$$;
revoke all on function public.mail_bridge_mark_outbound_failed(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.mail_bridge_mark_outbound_failed(uuid,text,text,boolean) to service_role;

create or replace function public.mail_bridge_apply_outbound_provider_event(p_provider_message_id text,p_event_type text,p_payload jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_status text;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select id into v_id from public.mail_bridge_outbound_messages where provider_message_id=p_provider_message_id limit 1;
  if v_id is null then return null; end if;
  v_status:=case
    when p_event_type='email.delivered' then 'delivered'
    when p_event_type in ('email.bounced','email.failed','email.suppressed','email.complained') then 'failed'
    else null end;
  update public.mail_bridge_outbound_messages set
    status=coalesce(v_status,status),
    delivered_at=case when p_event_type='email.delivered' then coalesce(delivered_at,now()) else delivered_at end,
    opened_at=case when p_event_type='email.opened' then coalesce(opened_at,now()) else opened_at end,
    clicked_at=case when p_event_type='email.clicked' then coalesce(clicked_at,now()) else clicked_at end,
    bounced_at=case when p_event_type='email.bounced' then coalesce(bounced_at,now()) else bounced_at end,
    complained_at=case when p_event_type='email.complained' then coalesce(complained_at,now()) else complained_at end,
    last_error_code=case when p_event_type in ('email.bounced','email.failed','email.suppressed','email.complained') then p_event_type else last_error_code end,
    headers=headers||jsonb_build_object('last_provider_event',p_payload),updated_at=now()
  where id=v_id;
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,outbound_message_id,payload)
    values(p_event_type,'outbound',v_id,v_id,coalesce(p_payload,'{}'::jsonb));
  return v_id;
end;$$;
revoke all on function public.mail_bridge_apply_outbound_provider_event(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.mail_bridge_apply_outbound_provider_event(text,text,jsonb) to service_role;

create or replace function public.mail_bridge_enqueue_ai_job(p_job_type text,p_inbound_id uuid default null,p_outbound_id uuid default null,p_input jsonb default '{}'::jsonb,p_model text default 'gpt-5.6')
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid;
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  insert into public.mail_bridge_ai_jobs(job_type,inbound_email_id,outbound_message_id,input,model)
  values(p_job_type,p_inbound_id,p_outbound_id,coalesce(p_input,'{}'::jsonb),coalesce(nullif(p_model,''),'gpt-5.6'))
  on conflict do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.mail_bridge_ai_jobs where inbound_email_id=p_inbound_id and job_type=p_job_type order by created_at desc limit 1; end if;
  return v_id;
end;$$;
revoke all on function public.mail_bridge_enqueue_ai_job(text,uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.mail_bridge_enqueue_ai_job(text,uuid,uuid,jsonb,text) to authenticated,service_role;

create or replace function public.mail_bridge_claim_ai_jobs(p_limit integer default 5,p_worker text default 'ai-worker')
returns setof public.mail_bridge_ai_jobs language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  return query with picked as (
    select id from public.mail_bridge_ai_jobs where status in ('queued','failed','waiting_for_provider') and next_attempt_at<=now() and attempt_count<max_attempts
    order by created_at for update skip locked limit greatest(1,least(p_limit,20))
  ) update public.mail_bridge_ai_jobs j set status='processing',attempt_count=case when j.status='waiting_for_provider' then j.attempt_count else j.attempt_count+1 end,locked_at=now(),locked_by=p_worker,updated_at=now()
    from picked where j.id=picked.id returning j.*;
end;$$;
revoke all on function public.mail_bridge_claim_ai_jobs(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_ai_jobs(integer,text) to service_role;

create or replace function public.mail_bridge_queue_automation_runs(p_event_id uuid)
returns integer language plpgsql security definer set search_path='' as $$
declare ev public.mail_bridge_events%rowtype; v_count integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select * into ev from public.mail_bridge_events where id=p_event_id;
  if not found then return 0; end if;
  insert into public.mail_bridge_automation_runs(automation_id,event_id,inbound_email_id,outbound_message_id,input)
  select a.id,ev.id,ev.inbound_email_id,ev.outbound_message_id,jsonb_build_object('event_type',ev.event_type,'payload',ev.payload)
  from public.mail_bridge_automations a
  where a.enabled and (
    (a.trigger_type='inbound_received' and ev.event_type='inbound.received') or
    (a.trigger_type='outbound_status' and ev.event_type like 'outbound.%') or
    (a.trigger_type='label_applied' and ev.event_type='label.applied')
  ) on conflict do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;$$;
revoke all on function public.mail_bridge_queue_automation_runs(uuid) from public,anon,authenticated;
grant execute on function public.mail_bridge_queue_automation_runs(uuid) to service_role;

create or replace function public.mail_bridge_claim_automation_runs(p_limit integer default 10,p_worker text default 'automation-worker')
returns setof public.mail_bridge_automation_runs language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  return query with picked as (
    select id from public.mail_bridge_automation_runs where status in ('queued','failed','waiting') and next_attempt_at<=now() and attempt_count<max_attempts
    order by created_at for update skip locked limit greatest(1,least(p_limit,25))
  ) update public.mail_bridge_automation_runs r set status='processing',attempt_count=r.attempt_count+1,locked_at=now(),locked_by=p_worker,
    started_at=coalesce(started_at,now()),updated_at=now() from picked where r.id=picked.id returning r.*;
end;$$;
revoke all on function public.mail_bridge_claim_automation_runs(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_automation_runs(integer,text) to service_role;

create or replace function public.mail_bridge_next_summary_run(p_frequency text,p_timezone text,p_local_time time,p_weekday integer,p_from timestamptz default now())
returns timestamptz language plpgsql stable set search_path='' as $$
declare local_now timestamp; candidate timestamp; dow integer;
begin
  local_now:=p_from at time zone p_timezone;
  candidate:=date_trunc('day',local_now)+p_local_time;
  if p_frequency='daily' then if candidate<=local_now then candidate:=candidate+interval '1 day'; end if;
  elsif p_frequency='weekdays' then
    if candidate<=local_now then candidate:=candidate+interval '1 day'; end if;
    while extract(isodow from candidate) in (6,7) loop candidate:=candidate+interval '1 day'; end loop;
  else
    dow:=extract(dow from candidate)::integer;
    candidate:=candidate+make_interval(days=>((p_weekday-dow+7)%7));
    if candidate<=local_now then candidate:=candidate+interval '7 days'; end if;
  end if;
  return candidate at time zone p_timezone;
end;$$;

create or replace function public.mail_bridge_claim_summary_runs(p_limit integer default 5,p_worker text default 'summary-worker')
returns setof public.mail_bridge_summary_runs language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  insert into public.mail_bridge_summary_runs(subscription_id,period_start,period_end)
  select s.id,coalesce(s.last_sent_at,now()-case when s.frequency='weekly' then interval '7 days' else interval '1 day' end),now()
  from public.mail_bridge_summary_subscriptions s
  where s.enabled and coalesce(s.next_run_at,now())<=now()
  on conflict do nothing;
  update public.mail_bridge_summary_subscriptions s set
    next_run_at=public.mail_bridge_next_summary_run(s.frequency,s.timezone,s.local_time,s.weekday,now()),updated_at=now()
  where s.enabled and coalesce(s.next_run_at,now())<=now();
  return query with picked as (
    select id from public.mail_bridge_summary_runs where status in ('queued','failed') and next_attempt_at<=now()
    order by created_at for update skip locked limit greatest(1,least(p_limit,20))
  ) update public.mail_bridge_summary_runs r set status='processing',attempt_count=r.attempt_count+1,locked_at=now(),locked_by=p_worker,updated_at=now()
    from picked where r.id=picked.id returning r.*;
end;$$;
revoke all on function public.mail_bridge_claim_summary_runs(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_summary_runs(integer,text) to service_role;

-- New inbound messages become realtime events, AI jobs and automation runs.
create or replace function public.mail_bridge_after_inbound_received()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_event uuid;
begin
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,inbound_email_id,payload)
  values('inbound.received','inbound',new.id,new.id,jsonb_build_object('subject',new.subject,'sender',new.sender,'folder',new.folder_key,'primary_label',new.primary_label_key))
  returning id into v_event;
  perform public.mail_bridge_queue_automation_runs(v_event);
  if not coalesce(new.quarantined,false) and coalesce(new.category,'')<>'automated-report' then
    perform public.mail_bridge_enqueue_ai_job('message_summary',new.id,null,'{}'::jsonb,'gpt-5.6');
    perform public.mail_bridge_enqueue_ai_job('action_items',new.id,null,'{}'::jsonb,'gpt-5.6');
  end if;
  return new;
end;$$;

drop trigger if exists mail_bridge_inbound_event_trigger on public.resend_inbound_emails;
create trigger mail_bridge_inbound_event_trigger after insert on public.resend_inbound_emails
for each row execute function public.mail_bridge_after_inbound_received();

-- Realtime tables. Postgres Changes is sufficient for the private admin UI;
-- clients still require a valid Supabase Auth session and RLS authorization.
do $$
declare t text;
begin
  foreach t in array array[
    'resend_inbound_emails','mail_bridge_email_labels','mail_bridge_delivery_jobs','mail_bridge_outbound_messages',
    'mail_bridge_outbound_attachments','mail_bridge_events','mail_bridge_automation_runs','mail_bridge_ai_jobs','mail_bridge_summary_runs'
  ] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
    execute format('alter table public.%I replica identity full',t);
  end loop;
end $$;

-- Default automations. These are deterministic; AI is queued separately.
insert into public.mail_bridge_automations(name,description,trigger_type,condition_config,actions,priority,enabled)
values
  ('Security escalation','Escalate high-scoring security mail and request an AI summary.','inbound_received',
   '{"labels_any":["security"],"minimum_label_score":55}'::jsonb,
   '[{"type":"set_priority","priority":1},{"type":"add_label","label":"important","score":95},{"type":"ai_summary"}]'::jsonb,10,true),
  ('Support reply preparation','Mark support requests as needing a reply and create an AI draft.','inbound_received',
   '{"labels_any":["support"],"minimum_label_score":55}'::jsonb,
   '[{"type":"add_label","label":"needs-reply","score":90},{"type":"ai_draft_reply"}]'::jsonb,20,true),
  ('Invoice organization','Keep invoice and billing mail in Finance.','inbound_received',
   '{"labels_any":["invoice"],"minimum_label_score":50}'::jsonb,
   '[{"type":"move_folder","folder":"finance"},{"type":"set_priority","priority":2}]'::jsonb,30,true)
on conflict do nothing;

-- Default owner summary at 08:00 Europe/Amsterdam. It can be disabled or edited
-- from the dashboard/MCP without changing code.
insert into public.mail_bridge_summary_subscriptions(recipient,frequency,timezone,local_time,ai_enabled,enabled,next_run_at)
values('wersee.cloud@outlook.com','daily','Europe/Amsterdam','08:00',true,true,
  public.mail_bridge_next_summary_run('daily','Europe/Amsterdam','08:00',1,now()))
on conflict(recipient,frequency) do update set enabled=true,updated_at=now();

-- Vault-backed worker triggers. URLs/tokens are populated after deploying functions.
create or replace function public.mail_bridge_call_worker(p_url_secret text,p_token_secret text)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_url text; v_token text; v_request bigint;
begin
  if coalesce(auth.role(),'')<>'service_role' and current_user<>'postgres' then raise exception 'not authorized'; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name=p_url_secret order by created_at desc limit 1;
  select decrypted_secret into v_token from vault.decrypted_secrets where name=p_token_secret order by created_at desc limit 1;
  if v_url is null or v_token is null then return null; end if;
  select net.http_post(url:=v_url,body:='{}'::jsonb,headers:=jsonb_build_object('Content-Type','application/json','x-mail-bridge-worker-token',v_token),timeout_milliseconds:=120000) into v_request;
  return v_request;
end;$$;
revoke all on function public.mail_bridge_call_worker(text,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_call_worker(text,text) to service_role,postgres;

-- Schedule workers once per minute. Calls no-op until Vault URLs are installed.
do $$
begin
  perform cron.unschedule('wersee-mail-bridge-outbound-v2'); exception when others then null; end $$;
do $$
begin
  perform cron.unschedule('wersee-mail-bridge-automation-v2'); exception when others then null; end $$;
do $$
begin
  perform cron.unschedule('wersee-mail-bridge-ai-v2'); exception when others then null; end $$;
do $$
begin
  perform cron.unschedule('wersee-mail-bridge-summary-v2'); exception when others then null; end $$;
select cron.schedule('wersee-mail-bridge-outbound-v2','* * * * *',$$select public.mail_bridge_call_worker('mail_bridge_outbound_worker_url','mail_bridge_outbound_worker_token')$$);
select cron.schedule('wersee-mail-bridge-automation-v2','* * * * *',$$select public.mail_bridge_call_worker('mail_bridge_automation_worker_url','mail_bridge_automation_worker_token')$$);
select cron.schedule('wersee-mail-bridge-ai-v2','* * * * *',$$select public.mail_bridge_call_worker('mail_bridge_ai_worker_url','mail_bridge_ai_worker_token')$$);
select cron.schedule('wersee-mail-bridge-summary-v2','*/5 * * * *',$$select public.mail_bridge_call_worker('mail_bridge_summary_worker_url','mail_bridge_summary_worker_token')$$);

-- Outbound attachments use the same fail-closed security layer before Resend
-- delivery. Uploads remain queued until every attachment is verified clean.
alter table public.mail_bridge_outbound_attachments
  add column if not exists attempt_count integer not null default 0,
  add column if not exists max_attempts integer not null default 5,
  add column if not exists next_attempt_at timestamptz not null default now(),
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by text,
  add column if not exists scan_provider text,
  add column if not exists threat_score smallint not null default 0,
  add column if not exists scan_reasons jsonb not null default '[]'::jsonb,
  add column if not exists scan_error text,
  add column if not exists scanned_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

do $$
declare c text;
begin
  select conname into c from pg_constraint
  where conrelid='public.mail_bridge_outbound_attachments'::regclass
    and contype='c' and pg_get_constraintdef(oid) ilike '%scan_status%';
  if c is not null then execute format('alter table public.mail_bridge_outbound_attachments drop constraint %I',c); end if;
end $$;
alter table public.mail_bridge_outbound_attachments
  add constraint mail_bridge_outbound_attachments_scan_status_check
  check (scan_status in ('pending','processing','clean','suspicious','malicious','error'));
create index if not exists mail_bridge_outbound_attachment_scan_queue_idx
  on public.mail_bridge_outbound_attachments(scan_status,next_attempt_at,created_at);

create or replace function public.mail_bridge_claim_outbound_attachment_scans(p_limit integer default 8,p_worker text default 'scanner')
returns table(
  attachment_id uuid,outbound_message_id uuid,storage_bucket text,storage_path text,filename text,
  content_type text,size_bytes bigint,attempt_count integer,max_scan_bytes bigint,scanner_mode text,
  quarantine_archives boolean,quarantine_macro_documents boolean,allow_public_malware_uploads boolean
)
language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  return query
  with picked as (
    select a.id from public.mail_bridge_outbound_attachments a
    join public.mail_bridge_outbound_messages m on m.id=a.outbound_message_id
    where a.scan_status in ('pending','error') and a.next_attempt_at<=now() and a.attempt_count<a.max_attempts
      and m.status in ('draft','queued','failed')
    order by a.created_at for update of a skip locked limit greatest(1,least(p_limit,25))
  ), claimed as (
    update public.mail_bridge_outbound_attachments a set scan_status='processing',attempt_count=a.attempt_count+1,
      locked_at=now(),locked_by=left(coalesce(p_worker,'scanner'),128),updated_at=now()
    from picked where a.id=picked.id returning a.*
  )
  select c.id,c.outbound_message_id,c.storage_bucket,c.storage_path,c.filename,c.content_type,c.size_bytes,c.attempt_count,
    p.max_scan_bytes,p.scanner_mode,p.quarantine_archives,p.quarantine_macro_documents,p.allow_public_malware_uploads
  from claimed c cross join public.mail_bridge_attachment_policies p where p.id=true;
end;$$;
revoke all on function public.mail_bridge_claim_outbound_attachment_scans(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_outbound_attachment_scans(integer,text) to service_role;

create or replace function public.mail_bridge_complete_outbound_attachment_scan(
  p_attachment_id uuid,p_verdict text,p_provider text,p_sha256 text,p_threat_score integer,
  p_reasons jsonb default '[]'::jsonb,p_error text default null,p_retryable boolean default false,
  p_retry_after_seconds integer default null
)
returns text language plpgsql security definer set search_path='' as $$
declare a public.mail_bridge_outbound_attachments%rowtype; v_status text; v_all_clean boolean;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select * into a from public.mail_bridge_outbound_attachments where id=p_attachment_id for update;
  if not found then raise exception 'attachment not found'; end if;
  v_status:=case
    when p_verdict in ('clean','suspicious','malicious') then p_verdict
    when p_retryable and a.attempt_count<a.max_attempts then 'error'
    else 'error' end;
  update public.mail_bridge_outbound_attachments set
    scan_status=v_status,scan_provider=left(coalesce(p_provider,'unknown'),100),sha256=nullif(lower(trim(p_sha256)),''),
    threat_score=greatest(0,least(100,coalesce(p_threat_score,0))),scan_reasons=coalesce(p_reasons,'[]'::jsonb),
    scan_error=case when v_status='clean' then null else left(regexp_replace(coalesce(p_error,''),'[\r\n\0]+',' ','g'),2000) end,
    next_attempt_at=case when v_status='error' and p_retryable and a.attempt_count<a.max_attempts then now()+make_interval(secs=>coalesce(p_retry_after_seconds,300)) else next_attempt_at end,
    scanned_at=case when v_status in ('clean','suspicious','malicious') or not p_retryable then now() else scanned_at end,
    locked_at=null,locked_by=null,updated_at=now()
  where id=p_attachment_id;

  if v_status in ('suspicious','malicious') or (v_status='error' and not p_retryable) then
    update public.mail_bridge_outbound_messages set status='cancelled',last_error_code='attachment_'||v_status,
      last_error='Outbound attachment security blocked delivery',updated_at=now()
    where id=a.outbound_message_id and status in ('draft','queued','failed','processing');
  elsif v_status='clean' then
    select bool_and(scan_status='clean') into v_all_clean from public.mail_bridge_outbound_attachments where outbound_message_id=a.outbound_message_id;
    if v_all_clean then perform public.mail_bridge_call_worker('mail_bridge_outbound_worker_url','mail_bridge_outbound_worker_token'); end if;
  end if;
  return v_status;
end;$$;
revoke all on function public.mail_bridge_complete_outbound_attachment_scan(uuid,text,text,text,integer,jsonb,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.mail_bridge_complete_outbound_attachment_scan(uuid,text,text,text,integer,jsonb,text,boolean,integer) to service_role;

-- Replace the outbound claim function with attachment-clean gating.
create or replace function public.mail_bridge_claim_outbound(p_limit integer default 10,p_worker text default 'outbound-worker')
returns setof public.mail_bridge_outbound_messages
language plpgsql security definer set search_path='' as $$
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  return query
  with picked as (
    select m.id from public.mail_bridge_outbound_messages m
    where m.status in ('queued','failed') and m.next_attempt_at<=now() and m.scheduled_at<=now() and m.attempt_count<m.max_attempts
      and not exists(select 1 from public.mail_bridge_outbound_attachments a where a.outbound_message_id=m.id and a.scan_status<>'clean')
    order by m.scheduled_at,m.created_at for update of m skip locked limit greatest(1,least(p_limit,25))
  )
  update public.mail_bridge_outbound_messages m set
    status='processing',attempt_count=m.attempt_count+1,locked_at=now(),locked_by=left(coalesce(p_worker,'worker'),128),updated_at=now()
  from picked where m.id=picked.id returning m.*;
end;$$;

-- Preserve the exact user-facing reply relationship for outbound thread views.
create index if not exists mail_bridge_outbound_attachment_status_idx
  on public.mail_bridge_outbound_attachments(outbound_message_id,scan_status);

-- Event-driven automation dispatch. Label events are emitted from the scored
-- label table, while automation-created labels are excluded to prevent loops.
create or replace function public.mail_bridge_after_event_created()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform public.mail_bridge_queue_automation_runs(new.id);
  return new;
end;$$;
drop trigger if exists mail_bridge_event_automation_trigger on public.mail_bridge_events;
create trigger mail_bridge_event_automation_trigger after insert on public.mail_bridge_events
for each row execute function public.mail_bridge_after_event_created();

create or replace function public.mail_bridge_after_label_change()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.source='automation' then return new; end if;
  if tg_op='UPDATE' and new.score=old.score and new.is_primary=old.is_primary and new.source=old.source then return new; end if;
  insert into public.mail_bridge_events(event_type,entity_type,entity_id,inbound_email_id,payload)
  values('label.applied','inbound',new.inbound_email_id,new.inbound_email_id,
    jsonb_build_object('label',new.label_key,'score',new.score,'source',new.source,'primary',new.is_primary));
  return new;
end;$$;
drop trigger if exists mail_bridge_label_event_trigger on public.mail_bridge_email_labels;
create trigger mail_bridge_label_event_trigger after insert or update on public.mail_bridge_email_labels
for each row execute function public.mail_bridge_after_label_change();

update public.mail_bridge_automations set trigger_type='label_applied',updated_at=now()
where name in ('Security escalation','Support reply preparation','Invoice organization') and trigger_type='inbound_received';
