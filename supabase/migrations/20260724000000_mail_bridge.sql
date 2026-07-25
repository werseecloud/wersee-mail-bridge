begin;

create table if not exists public.mail_bridge_jobs (
  resend_email_id text primary key,
  svix_id text unique,
  source_recipients jsonb not null default '[]'::jsonb,
  destinations jsonb not null default '[]'::jsonb,
  trigger text not null check (trigger in ('webhook', 'backfill')),
  status text not null check (status in ('processing', 'forwarded', 'failed', 'skipped')),
  attempts integer not null default 0 check (attempts >= 0),
  locked_at timestamptz,
  forwarded_email_id text,
  delivery_mode text,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  forwarded_at timestamptz
);

alter table public.mail_bridge_jobs enable row level security;
revoke all on table public.mail_bridge_jobs from public, anon, authenticated;
grant all on table public.mail_bridge_jobs to service_role;

create index if not exists mail_bridge_jobs_status_updated_idx
  on public.mail_bridge_jobs (status, updated_at desc);

create or replace function public.mail_bridge_claim(
  p_resend_email_id text,
  p_svix_id text,
  p_source_recipients jsonb,
  p_destinations jsonb,
  p_trigger text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_row public.mail_bridge_jobs%rowtype;
begin
  insert into public.mail_bridge_jobs (
    resend_email_id,
    svix_id,
    source_recipients,
    destinations,
    trigger,
    status,
    attempts,
    locked_at
  ) values (
    p_resend_email_id,
    nullif(p_svix_id, ''),
    coalesce(p_source_recipients, '[]'::jsonb),
    coalesce(p_destinations, '[]'::jsonb),
    p_trigger,
    'processing',
    1,
    now()
  )
  on conflict do nothing;

  if found then
    return 'claimed';
  end if;

  select * into current_row
  from public.mail_bridge_jobs
  where resend_email_id = p_resend_email_id
  for update;

  if not found then
    return 'duplicate_event';
  end if;

  if current_row.status = 'forwarded' or current_row.status = 'skipped' then
    return 'duplicate';
  end if;

  if current_row.status = 'processing'
     and current_row.locked_at is not null
     and current_row.locked_at > now() - interval '10 minutes' then
    return 'busy';
  end if;

  update public.mail_bridge_jobs
  set status = 'processing',
      attempts = attempts + 1,
      locked_at = now(),
      updated_at = now(),
      last_error = null,
      source_recipients = coalesce(p_source_recipients, source_recipients),
      destinations = coalesce(p_destinations, destinations)
  where resend_email_id = p_resend_email_id;

  return 'claimed';
end;
$$;

create or replace function public.mail_bridge_mark_forwarded(
  p_resend_email_id text,
  p_forwarded_email_id text,
  p_delivery_mode text
) returns void
language sql
security definer
set search_path = ''
as $$
  update public.mail_bridge_jobs
  set status = 'forwarded',
      forwarded_email_id = p_forwarded_email_id,
      delivery_mode = p_delivery_mode,
      forwarded_at = now(),
      locked_at = null,
      last_error = null,
      updated_at = now()
  where resend_email_id = p_resend_email_id;
$$;

create or replace function public.mail_bridge_mark_failed(
  p_resend_email_id text,
  p_error text
) returns void
language sql
security definer
set search_path = ''
as $$
  update public.mail_bridge_jobs
  set status = 'failed',
      locked_at = null,
      last_error = left(coalesce(p_error, 'Forwarding failed'), 1000),
      updated_at = now()
  where resend_email_id = p_resend_email_id;
$$;

create or replace function public.mail_bridge_mark_skipped(
  p_resend_email_id text,
  p_reason text
) returns void
language sql
security definer
set search_path = ''
as $$
  update public.mail_bridge_jobs
  set status = 'skipped',
      locked_at = null,
      last_error = left(coalesce(p_reason, 'Skipped'), 1000),
      updated_at = now()
  where resend_email_id = p_resend_email_id;
$$;

create or replace function public.mail_bridge_status()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'counts', coalesce((
      select jsonb_object_agg(status, count)
      from (
        select status, count(*)::integer as count
        from public.mail_bridge_jobs
        group by status
      ) counts_by_status
    ), '{}'::jsonb),
    'recent_failures', coalesce((
      select jsonb_agg(to_jsonb(failure_row))
      from (
        select resend_email_id, attempts, left(last_error, 240) as error, updated_at
        from public.mail_bridge_jobs
        where status = 'failed'
        order by updated_at desc
        limit 10
      ) failure_row
    ), '[]'::jsonb),
    'last_forwarded_at', (select max(forwarded_at) from public.mail_bridge_jobs)
  );
$$;

revoke all on function public.mail_bridge_claim(text, text, jsonb, jsonb, text) from public, anon, authenticated;
revoke all on function public.mail_bridge_mark_forwarded(text, text, text) from public, anon, authenticated;
revoke all on function public.mail_bridge_mark_failed(text, text) from public, anon, authenticated;
revoke all on function public.mail_bridge_mark_skipped(text, text) from public, anon, authenticated;
revoke all on function public.mail_bridge_status() from public, anon, authenticated;

grant execute on function public.mail_bridge_claim(text, text, jsonb, jsonb, text) to service_role;
grant execute on function public.mail_bridge_mark_forwarded(text, text, text) to service_role;
grant execute on function public.mail_bridge_mark_failed(text, text) to service_role;
grant execute on function public.mail_bridge_mark_skipped(text, text) to service_role;
grant execute on function public.mail_bridge_status() to service_role;

commit;
