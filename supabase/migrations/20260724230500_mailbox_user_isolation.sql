-- Wersee Mail 3.0 multi-user isolation.
-- Existing platform mail is assigned to the oldest configured mail admin.
-- Connected-account mail is assigned to the Wersee user who connected it.

create or replace function public.mail_bridge_platform_owner_id()
returns uuid
language sql
stable
security definer
set search_path=''
as $$
  select user_id
  from public.resend_inbox_admins
  order by created_at asc
  limit 1;
$$;
revoke all on function public.mail_bridge_platform_owner_id() from public,anon,authenticated;
grant execute on function public.mail_bridge_platform_owner_id() to service_role;

alter table public.resend_inbound_emails
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.mail_bridge_identities
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.mail_bridge_ai_jobs
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.mail_bridge_events
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.mail_bridge_automation_runs
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;
alter table public.mail_bridge_summary_runs
  add column if not exists owner_user_id uuid references auth.users(id) on delete cascade;

update public.resend_inbound_emails e
set owner_user_id=coalesce(
  (select a.user_id from public.mail_bridge_connected_accounts a where a.id=e.source_account_id),
  public.mail_bridge_platform_owner_id()
)
where e.owner_user_id is null;

update public.mail_bridge_identities i
set owner_user_id=coalesce(
  (select a.user_id from public.mail_bridge_connected_accounts a where a.id=i.connected_account_id),
  public.mail_bridge_platform_owner_id()
)
where i.owner_user_id is null;

update public.mail_bridge_outbound_messages o
set created_by=coalesce(o.created_by,i.owner_user_id,public.mail_bridge_platform_owner_id())
from public.mail_bridge_identities i
where i.id=o.identity_id and o.created_by is null;

update public.mail_bridge_automations
set created_by=public.mail_bridge_platform_owner_id()
where created_by is null;

update public.mail_bridge_summary_subscriptions
set created_by=public.mail_bridge_platform_owner_id()
where created_by is null;

update public.mail_bridge_ai_jobs j
set owner_user_id=coalesce(
  (select e.owner_user_id from public.resend_inbound_emails e where e.id=j.inbound_email_id),
  (select o.created_by from public.mail_bridge_outbound_messages o where o.id=j.outbound_message_id),
  public.mail_bridge_platform_owner_id()
)
where j.owner_user_id is null;

update public.mail_bridge_events ev
set owner_user_id=coalesce(
  (select e.owner_user_id from public.resend_inbound_emails e where e.id=ev.inbound_email_id),
  (select o.created_by from public.mail_bridge_outbound_messages o where o.id=ev.outbound_message_id),
  (select a.created_by from public.mail_bridge_automations a where a.id=ev.entity_id and ev.entity_type='automation'),
  public.mail_bridge_platform_owner_id()
)
where ev.owner_user_id is null;

update public.mail_bridge_automation_runs r
set owner_user_id=coalesce(
  (select a.created_by from public.mail_bridge_automations a where a.id=r.automation_id),
  public.mail_bridge_platform_owner_id()
)
where r.owner_user_id is null;

update public.mail_bridge_summary_runs r
set owner_user_id=coalesce(
  (select s.created_by from public.mail_bridge_summary_subscriptions s where s.id=r.subscription_id),
  public.mail_bridge_platform_owner_id()
)
where r.owner_user_id is null;

alter table public.resend_inbound_emails alter column owner_user_id set not null;
alter table public.mail_bridge_identities alter column owner_user_id set not null;
alter table public.mail_bridge_ai_jobs alter column owner_user_id set not null;
alter table public.mail_bridge_events alter column owner_user_id set not null;
alter table public.mail_bridge_automation_runs alter column owner_user_id set not null;
alter table public.mail_bridge_summary_runs alter column owner_user_id set not null;

create index if not exists resend_inbound_owner_received_idx on public.resend_inbound_emails(owner_user_id,received_at desc);
create index if not exists mail_bridge_identities_owner_idx on public.mail_bridge_identities(owner_user_id,is_default desc,email);
create index if not exists mail_bridge_outbound_owner_idx on public.mail_bridge_outbound_messages(created_by,created_at desc);
create index if not exists mail_bridge_ai_jobs_owner_idx on public.mail_bridge_ai_jobs(owner_user_id,created_at desc);
create index if not exists mail_bridge_events_owner_idx on public.mail_bridge_events(owner_user_id,created_at desc);
create index if not exists mail_bridge_automation_runs_owner_idx on public.mail_bridge_automation_runs(owner_user_id,created_at desc);
create index if not exists mail_bridge_summary_runs_owner_idx on public.mail_bridge_summary_runs(owner_user_id,created_at desc);

create or replace function public.mail_bridge_assign_inbound_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null and new.source_account_id is not null then
    select user_id into new.owner_user_id
    from public.mail_bridge_connected_accounts
    where id=new.source_account_id;
  end if;
  new.owner_user_id:=coalesce(new.owner_user_id,public.mail_bridge_platform_owner_id());
  if new.owner_user_id is null then raise exception 'mailbox owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_inbound_owner_trigger on public.resend_inbound_emails;
create trigger mail_bridge_assign_inbound_owner_trigger
before insert or update of source_account_id,owner_user_id on public.resend_inbound_emails
for each row execute function public.mail_bridge_assign_inbound_owner();

create or replace function public.mail_bridge_assign_identity_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null and new.connected_account_id is not null then
    select user_id into new.owner_user_id
    from public.mail_bridge_connected_accounts
    where id=new.connected_account_id;
  end if;
  new.owner_user_id:=coalesce(new.owner_user_id,public.mail_bridge_platform_owner_id());
  if new.owner_user_id is null then raise exception 'identity owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_identity_owner_trigger on public.mail_bridge_identities;
create trigger mail_bridge_assign_identity_owner_trigger
before insert or update of connected_account_id,owner_user_id on public.mail_bridge_identities
for each row execute function public.mail_bridge_assign_identity_owner();

create or replace function public.mail_bridge_assign_ai_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null and new.inbound_email_id is not null then
    select owner_user_id into new.owner_user_id from public.resend_inbound_emails where id=new.inbound_email_id;
  end if;
  if new.owner_user_id is null and new.outbound_message_id is not null then
    select created_by into new.owner_user_id from public.mail_bridge_outbound_messages where id=new.outbound_message_id;
  end if;
  new.owner_user_id:=coalesce(new.owner_user_id,public.mail_bridge_platform_owner_id());
  if new.owner_user_id is null then raise exception 'AI job owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_ai_owner_trigger on public.mail_bridge_ai_jobs;
create trigger mail_bridge_assign_ai_owner_trigger
before insert or update of inbound_email_id,outbound_message_id,owner_user_id on public.mail_bridge_ai_jobs
for each row execute function public.mail_bridge_assign_ai_owner();

create or replace function public.mail_bridge_assign_event_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null and new.inbound_email_id is not null then
    select owner_user_id into new.owner_user_id from public.resend_inbound_emails where id=new.inbound_email_id;
  end if;
  if new.owner_user_id is null and new.outbound_message_id is not null then
    select created_by into new.owner_user_id from public.mail_bridge_outbound_messages where id=new.outbound_message_id;
  end if;
  if new.owner_user_id is null and new.entity_type='automation' and new.entity_id is not null then
    select created_by into new.owner_user_id from public.mail_bridge_automations where id=new.entity_id;
  end if;
  new.owner_user_id:=coalesce(new.owner_user_id,public.mail_bridge_platform_owner_id());
  if new.owner_user_id is null then raise exception 'mail event owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_event_owner_trigger on public.mail_bridge_events;
create trigger mail_bridge_assign_event_owner_trigger
before insert or update of inbound_email_id,outbound_message_id,entity_id,owner_user_id on public.mail_bridge_events
for each row execute function public.mail_bridge_assign_event_owner();

create or replace function public.mail_bridge_assign_automation_run_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null then
    select created_by into new.owner_user_id from public.mail_bridge_automations where id=new.automation_id;
  end if;
  if new.owner_user_id is null then raise exception 'automation owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_automation_run_owner_trigger on public.mail_bridge_automation_runs;
create trigger mail_bridge_assign_automation_run_owner_trigger
before insert or update of automation_id,owner_user_id on public.mail_bridge_automation_runs
for each row execute function public.mail_bridge_assign_automation_run_owner();

create or replace function public.mail_bridge_assign_summary_run_owner()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
begin
  if new.owner_user_id is null then
    select created_by into new.owner_user_id from public.mail_bridge_summary_subscriptions where id=new.subscription_id;
  end if;
  if new.owner_user_id is null then raise exception 'summary owner unavailable'; end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_assign_summary_run_owner_trigger on public.mail_bridge_summary_runs;
create trigger mail_bridge_assign_summary_run_owner_trigger
before insert or update of subscription_id,owner_user_id on public.mail_bridge_summary_runs
for each row execute function public.mail_bridge_assign_summary_run_owner();

create or replace function public.mail_bridge_user_owns_inbound(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select exists(select 1 from public.resend_inbound_emails e where e.id=p_id and e.owner_user_id=auth.uid());
$$;
create or replace function public.mail_bridge_user_owns_outbound(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select exists(select 1 from public.mail_bridge_outbound_messages o where o.id=p_id and o.created_by=auth.uid());
$$;
revoke all on function public.mail_bridge_user_owns_inbound(uuid) from public,anon;
revoke all on function public.mail_bridge_user_owns_outbound(uuid) from public,anon;
grant execute on function public.mail_bridge_user_owns_inbound(uuid) to authenticated,service_role;
grant execute on function public.mail_bridge_user_owns_outbound(uuid) to authenticated,service_role;

-- Replace global admin-only policies with per-user mailbox policies.
drop policy if exists "resend inbox admins can read messages" on public.resend_inbound_emails;
create policy mail_bridge_owner_read_inbound on public.resend_inbound_emails
for select to authenticated using(owner_user_id=auth.uid());

-- Related inbound data.
alter table public.mail_bridge_email_labels enable row level security;
alter table public.mail_bridge_attachment_scans enable row level security;
alter table public.mail_bridge_delivery_jobs enable row level security;
alter table public.mail_bridge_quarantine enable row level security;
drop policy if exists mail_bridge_owner_read_labels on public.mail_bridge_email_labels;
create policy mail_bridge_owner_read_labels on public.mail_bridge_email_labels
for select to authenticated using(public.mail_bridge_user_owns_inbound(inbound_email_id));
drop policy if exists mail_bridge_owner_read_scans on public.mail_bridge_attachment_scans;
create policy mail_bridge_owner_read_scans on public.mail_bridge_attachment_scans
for select to authenticated using(public.mail_bridge_user_owns_inbound(inbound_email_id));
drop policy if exists "mail bridge admins read jobs" on public.mail_bridge_delivery_jobs;
create policy mail_bridge_owner_read_delivery_jobs on public.mail_bridge_delivery_jobs
for select to authenticated using(public.mail_bridge_user_owns_inbound(inbound_email_id));
drop policy if exists "mail bridge admins read quarantine" on public.mail_bridge_quarantine;
create policy mail_bridge_owner_read_quarantine on public.mail_bridge_quarantine
for select to authenticated using(public.mail_bridge_user_owns_inbound(inbound_email_id));

-- Directly owned mail entities.
drop policy if exists mail_bridge_admin_all_mail_bridge_identities on public.mail_bridge_identities;
create policy mail_bridge_owner_read_identities on public.mail_bridge_identities
for select to authenticated using(owner_user_id=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_outbound_messages on public.mail_bridge_outbound_messages;
create policy mail_bridge_owner_read_outbound on public.mail_bridge_outbound_messages
for select to authenticated using(created_by=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_outbound_attachments on public.mail_bridge_outbound_attachments;
create policy mail_bridge_owner_read_outbound_attachments on public.mail_bridge_outbound_attachments
for select to authenticated using(public.mail_bridge_user_owns_outbound(outbound_message_id));

drop policy if exists mail_bridge_admin_all_mail_bridge_ai_jobs on public.mail_bridge_ai_jobs;
create policy mail_bridge_owner_read_ai_jobs on public.mail_bridge_ai_jobs
for select to authenticated using(owner_user_id=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_events on public.mail_bridge_events;
create policy mail_bridge_owner_read_events on public.mail_bridge_events
for select to authenticated using(owner_user_id=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_automations on public.mail_bridge_automations;
create policy mail_bridge_owner_read_automations on public.mail_bridge_automations
for select to authenticated using(created_by=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_automation_runs on public.mail_bridge_automation_runs;
create policy mail_bridge_owner_read_automation_runs on public.mail_bridge_automation_runs
for select to authenticated using(owner_user_id=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_summary_subscriptions on public.mail_bridge_summary_subscriptions;
create policy mail_bridge_owner_read_summary_subscriptions on public.mail_bridge_summary_subscriptions
for select to authenticated using(created_by=auth.uid());

drop policy if exists mail_bridge_admin_all_mail_bridge_summary_runs on public.mail_bridge_summary_runs;
create policy mail_bridge_owner_read_summary_runs on public.mail_bridge_summary_runs
for select to authenticated using(owner_user_id=auth.uid());

drop policy if exists mail_bridge_connected_accounts_admin_select on public.mail_bridge_connected_accounts;
create policy mail_bridge_owner_read_connected_accounts on public.mail_bridge_connected_accounts
for select to authenticated using(user_id=auth.uid());

drop policy if exists mail_bridge_provider_messages_admin_select on public.mail_bridge_provider_messages;
create policy mail_bridge_owner_read_provider_messages on public.mail_bridge_provider_messages
for select to authenticated using(exists(
  select 1 from public.mail_bridge_connected_accounts a
  where a.id=account_id and a.user_id=auth.uid()
));

-- Browser clients only need SELECT on mail data; all mutations go through the app API.
revoke insert,update,delete on public.resend_inbound_emails from authenticated;
revoke insert,update,delete on public.mail_bridge_email_labels from authenticated;
revoke insert,update,delete on public.mail_bridge_attachment_scans from authenticated;
revoke insert,update,delete on public.mail_bridge_delivery_jobs from authenticated;
revoke insert,update,delete on public.mail_bridge_quarantine from authenticated;
revoke insert,update,delete on public.mail_bridge_identities from authenticated;
revoke insert,update,delete on public.mail_bridge_outbound_messages from authenticated;
revoke insert,update,delete on public.mail_bridge_outbound_attachments from authenticated;
revoke insert,update,delete on public.mail_bridge_ai_jobs from authenticated;
revoke insert,update,delete on public.mail_bridge_events from authenticated;
revoke insert,update,delete on public.mail_bridge_automations from authenticated;
revoke insert,update,delete on public.mail_bridge_automation_runs from authenticated;
revoke insert,update,delete on public.mail_bridge_summary_subscriptions from authenticated;
revoke insert,update,delete on public.mail_bridge_summary_runs from authenticated;

-- Private outbound attachment storage. The first path component is the
-- outbound message UUID, which must belong to the current Wersee user.
drop policy if exists mail_bridge_outbound_storage_admin_select on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_insert on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_update on storage.objects;
drop policy if exists mail_bridge_outbound_storage_admin_delete on storage.objects;
create policy mail_bridge_outbound_storage_owner_select on storage.objects
for select to authenticated using(
  bucket_id='mail-bridge-outbound-attachments'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.mail_bridge_user_owns_outbound(((storage.foldername(name))[1])::uuid)
);
create policy mail_bridge_outbound_storage_owner_insert on storage.objects
for insert to authenticated with check(
  bucket_id='mail-bridge-outbound-attachments'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.mail_bridge_user_owns_outbound(((storage.foldername(name))[1])::uuid)
);
create policy mail_bridge_outbound_storage_owner_update on storage.objects
for update to authenticated using(
  bucket_id='mail-bridge-outbound-attachments'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.mail_bridge_user_owns_outbound(((storage.foldername(name))[1])::uuid)
) with check(
  bucket_id='mail-bridge-outbound-attachments'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.mail_bridge_user_owns_outbound(((storage.foldername(name))[1])::uuid)
);
create policy mail_bridge_outbound_storage_owner_delete on storage.objects
for delete to authenticated using(
  bucket_id='mail-bridge-outbound-attachments'
  and (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
  and public.mail_bridge_user_owns_outbound(((storage.foldername(name))[1])::uuid)
);

-- Exclude Wersee Mail's private bucket from the legacy broad public-read rule.
drop policy if exists "Allow Public Access to All Buckets" on storage.objects;
create policy "Allow Public Access to All Buckets" on storage.objects
for select to public using(
  bucket_id <> all(array[
    'site-upload-staging'::text,'site-preview-assets'::text,'site-icons'::text,'chat-attachments'::text,
    'mail-bridge-outbound-attachments'::text
  ])
);

-- Explicit service-role queue functions used by the static app API and workers.
create or replace function public.mail_bridge_queue_outbound_for_user(
  p_owner_user_id uuid,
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
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  if not exists(select 1 from auth.users where id=p_owner_user_id) then raise exception 'owner unavailable'; end if;
  select * into v_identity from public.mail_bridge_identities
  where lower(email)=lower(trim(p_identity_email)) and owner_user_id=p_owner_user_id and enabled limit 1;
  if not found then raise exception 'sender identity unavailable'; end if;
  if p_in_reply_to_inbound_id is not null and not exists(
    select 1 from public.resend_inbound_emails where id=p_in_reply_to_inbound_id and owner_user_id=p_owner_user_id
  ) then raise exception 'reply message unavailable'; end if;
  if length(v_subject)>998 then raise exception 'subject too long'; end if;
  if coalesce(length(p_text),0)>2000000 or coalesce(length(p_html),0)>4000000 then raise exception 'body too large'; end if;
  insert into public.mail_bridge_outbound_messages(
    created_by,identity_id,thread_key,in_reply_to_inbound_id,to_addresses,cc_addresses,bcc_addresses,
    reply_to_addresses,subject,text_body,html_body,headers,status,scheduled_at,next_attempt_at,idempotency_key
  ) values(
    p_owner_user_id,v_identity.id,p_thread_key,p_in_reply_to_inbound_id,
    public.mail_bridge_validate_addresses(p_to,p_as_draft),
    public.mail_bridge_validate_addresses(coalesce(p_cc,'{}'::text[]),true),
    public.mail_bridge_validate_addresses(coalesce(p_bcc,'{}'::text[]),true),
    public.mail_bridge_validate_addresses(coalesce(p_reply_to,'{}'::text[]),true),
    v_subject,p_text,p_html,coalesce(p_headers,'{}'::jsonb),case when p_as_draft then 'draft' else 'queued' end,
    greatest(coalesce(p_scheduled_at,now()),now()),greatest(coalesce(p_scheduled_at,now()),now()),v_key
  ) on conflict(idempotency_key) do update set updated_at=now()
  where public.mail_bridge_outbound_messages.created_by=p_owner_user_id
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.mail_bridge_outbound_messages where idempotency_key=v_key and created_by=p_owner_user_id;
  end if;
  if v_id is null then raise exception 'idempotency key is owned by another mailbox'; end if;
  insert into public.mail_bridge_events(owner_user_id,event_type,entity_type,entity_id,outbound_message_id,payload)
  values(p_owner_user_id,case when p_as_draft then 'draft.saved' else 'outbound.queued' end,
    case when p_as_draft then 'draft' else 'outbound' end,v_id,v_id,jsonb_build_object('subject',v_subject));
  return v_id;
end;
$$;

create or replace function public.mail_bridge_queue_reply_for_user(
  p_owner_user_id uuid,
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
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select * into e from public.resend_inbound_emails where id=p_inbound_id and owner_user_id=p_owner_user_id;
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
  return public.mail_bridge_queue_outbound_for_user(
    p_owner_user_id,p_identity_email,v_to,v_subject,p_text,p_html,v_cc,'{}'::text[],'{}'::text[],
    v_headers,e.id,e.thread_key,now(),p_idempotency_key,p_as_draft
  );
end;
$$;

revoke all on function public.mail_bridge_queue_outbound_for_user(uuid,text,text[],text,text,text,text[],text[],text[],jsonb,uuid,text,timestamptz,text,boolean) from public,anon,authenticated;
revoke all on function public.mail_bridge_queue_reply_for_user(uuid,uuid,text,text,text,text,boolean,text,boolean) from public,anon,authenticated;
grant execute on function public.mail_bridge_queue_outbound_for_user(uuid,text,text[],text,text,text,text[],text[],text[],jsonb,uuid,text,timestamptz,text,boolean) to service_role;
grant execute on function public.mail_bridge_queue_reply_for_user(uuid,uuid,text,text,text,text,boolean,text,boolean) to service_role;

-- Existing public RPCs become user-scoped for any direct authenticated use.
create or replace function public.mail_bridge_actor_allowed()
returns boolean
language sql
stable
security definer
set search_path=''
as $$
  select coalesce(auth.role(),'')='service_role' or auth.uid() is not null;
$$;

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
declare v_owner uuid;
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  v_owner:=case when coalesce(auth.role(),'')='service_role' then public.mail_bridge_platform_owner_id() else auth.uid() end;
  return public.mail_bridge_queue_outbound_for_user(v_owner,p_identity_email,p_to,p_subject,p_text,p_html,p_cc,p_bcc,p_reply_to,p_headers,p_in_reply_to_inbound_id,p_thread_key,p_scheduled_at,p_idempotency_key,p_as_draft);
end;
$$;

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
declare v_owner uuid;
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  v_owner:=case when coalesce(auth.role(),'')='service_role' then public.mail_bridge_platform_owner_id() else auth.uid() end;
  return public.mail_bridge_queue_reply_for_user(v_owner,p_inbound_id,p_identity_email,p_text,p_html,p_subject,p_reply_all,p_idempotency_key,p_as_draft);
end;
$$;

-- Account completion now creates a sender identity owned by that Wersee user.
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
declare v_secret_name text; v_owner uuid;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  select user_id into v_owner from public.mail_bridge_connected_accounts where id=p_account_id;
  if v_owner is null then raise exception 'connected account unavailable'; end if;
  v_secret_name:=public.mail_bridge_store_account_secret(p_account_id,p_secret,'OAuth or password credential for a connected business mailbox');
  update public.mail_bridge_connected_accounts
  set email=lower(trim(p_email)),display_name=coalesce(nullif(trim(p_display_name),''),split_part(p_email,'@',1)),status='connected',
      secret_name=v_secret_name,scopes=coalesce(p_scopes,'{}'::text[]),token_expires_at=p_expires_at,
      provider_config=coalesce(provider_config,'{}'::jsonb)||coalesce(p_provider_config,'{}'::jsonb),last_error=null,next_sync_at=now(),updated_at=now()
  where id=p_account_id;

  insert into public.mail_bridge_identities(email,display_name,provider,is_default,enabled,connected_account_id,owner_user_id)
  select lower(trim(p_email)),coalesce(nullif(trim(p_display_name),''),split_part(p_email,'@',1)),provider,false,true,id,v_owner
  from public.mail_bridge_connected_accounts where id=p_account_id
  on conflict (connected_account_id) where connected_account_id is not null
  do update set email=excluded.email,display_name=excluded.display_name,provider=excluded.provider,enabled=true,owner_user_id=excluded.owner_user_id,updated_at=now();
end;
$$;

-- Owner-aware AI and automation dispatch.
create or replace function public.mail_bridge_enqueue_ai_job(
  p_job_type text,
  p_inbound_id uuid default null,
  p_outbound_id uuid default null,
  p_input jsonb default '{}'::jsonb,
  p_model text default 'gpt-5.6'
)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
declare v_id uuid; v_owner uuid;
begin
  if not public.mail_bridge_actor_allowed() then raise exception 'not authorized'; end if;
  if p_inbound_id is not null then select owner_user_id into v_owner from public.resend_inbound_emails where id=p_inbound_id; end if;
  if v_owner is null and p_outbound_id is not null then select created_by into v_owner from public.mail_bridge_outbound_messages where id=p_outbound_id; end if;
  v_owner:=coalesce(v_owner,case when coalesce(auth.role(),'')='service_role' then public.mail_bridge_platform_owner_id() else auth.uid() end);
  if coalesce(auth.role(),'')<>'service_role' and v_owner<>auth.uid() then raise exception 'not authorized'; end if;
  insert into public.mail_bridge_ai_jobs(owner_user_id,job_type,inbound_email_id,outbound_message_id,input,model)
  values(v_owner,p_job_type,p_inbound_id,p_outbound_id,coalesce(p_input,'{}'::jsonb),coalesce(nullif(p_model,''),'gpt-5.6'))
  on conflict do nothing returning id into v_id;
  if v_id is null then
    select id into v_id from public.mail_bridge_ai_jobs
    where owner_user_id=v_owner and inbound_email_id is not distinct from p_inbound_id
      and outbound_message_id is not distinct from p_outbound_id and job_type=p_job_type
    order by created_at desc limit 1;
  end if;
  return v_id;
end;
$$;

create or replace function public.mail_bridge_queue_automation_runs(p_event_id uuid)
returns integer
language plpgsql
security definer
set search_path=''
as $$
declare ev public.mail_bridge_events%rowtype; v_count integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'not authorized'; end if;
  select * into ev from public.mail_bridge_events where id=p_event_id;
  if not found then return 0; end if;
  insert into public.mail_bridge_automation_runs(owner_user_id,automation_id,event_id,inbound_email_id,outbound_message_id,input)
  select ev.owner_user_id,a.id,ev.id,ev.inbound_email_id,ev.outbound_message_id,jsonb_build_object('event_type',ev.event_type,'payload',ev.payload)
  from public.mail_bridge_automations a
  where a.enabled and a.created_by=ev.owner_user_id and (
    (a.trigger_type='inbound_received' and ev.event_type='inbound.received') or
    (a.trigger_type='outbound_status' and ev.event_type like 'outbound.%') or
    (a.trigger_type='label_applied' and ev.event_type='label.applied')
  ) on conflict do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

-- New inbound events and AI jobs inherit the inbound message owner.
create or replace function public.mail_bridge_after_inbound_received()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare v_event uuid;
begin
  insert into public.mail_bridge_events(owner_user_id,event_type,entity_type,entity_id,inbound_email_id,payload)
  values(new.owner_user_id,'inbound.received','inbound',new.id,new.id,jsonb_build_object('subject',new.subject,'sender',new.sender,'folder',new.folder_key,'primary_label',new.primary_label_key))
  returning id into v_event;
  if not coalesce(new.quarantined,false) and coalesce(new.category,'')<>'automated-report' then
    perform public.mail_bridge_enqueue_ai_job('message_summary',new.id,null,'{}'::jsonb,'gpt-5.6');
    perform public.mail_bridge_enqueue_ai_job('action_items',new.id,null,'{}'::jsonb,'gpt-5.6');
  end if;
  return new;
end;
$$;

create or replace function public.mail_bridge_after_label_change()
returns trigger
language plpgsql
security definer
set search_path=''
as $$
declare v_owner uuid;
begin
  if new.source='automation' then return new; end if;
  if tg_op='UPDATE' and new.score=old.score and new.is_primary=old.is_primary and new.source=old.source then return new; end if;
  select owner_user_id into v_owner from public.resend_inbound_emails where id=new.inbound_email_id;
  insert into public.mail_bridge_events(owner_user_id,event_type,entity_type,entity_id,inbound_email_id,payload)
  values(v_owner,'label.applied','inbound',new.inbound_email_id,new.inbound_email_id,
    jsonb_build_object('label',new.label_key,'score',new.score,'source',new.source,'primary',new.is_primary));
  return new;
end;
$$;

-- Realtime now applies the owner-aware SELECT policies above.
do $$
declare t text;
begin
  foreach t in array array[
    'resend_inbound_emails','mail_bridge_identities','mail_bridge_connected_accounts','mail_bridge_outbound_messages',
    'mail_bridge_outbound_attachments','mail_bridge_ai_jobs','mail_bridge_events','mail_bridge_automations',
    'mail_bridge_automation_runs','mail_bridge_summary_subscriptions','mail_bridge_summary_runs'
  ] loop
    if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I',t);
    end if;
    execute format('alter table public.%I replica identity full',t);
  end loop;
end $$;
