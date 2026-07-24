create or replace function public.mail_bridge_claim_smtp_fallback_outbound(
  p_limit integer default 8,
  p_worker text default 'smtp-fallback'
)
returns setof public.mail_bridge_outbound_messages
language plpgsql
security definer
set search_path=''
as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  return query
  with picked as (
    select m.id
    from public.mail_bridge_outbound_messages m
    where m.status='failed'
      and (
        m.last_error_code in ('daily_quota_exceeded','provider_quota','rate_limit_exceeded')
        or coalesce(m.last_error,'') ~* 'quota|rate limit|temporar'
      )
      and not exists (
        select 1 from public.mail_bridge_outbound_attachments a
        where a.outbound_message_id=m.id and a.scan_status <> 'clean'
      )
    order by m.updated_at,m.created_at
    for update of m skip locked
    limit greatest(1,least(p_limit,20))
  )
  update public.mail_bridge_outbound_messages m
  set status='processing',locked_at=now(),locked_by=left(p_worker,128),updated_at=now()
  from picked where m.id=picked.id returning m.*;
end;
$$;
revoke all on function public.mail_bridge_claim_smtp_fallback_outbound(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_smtp_fallback_outbound(integer,text) to service_role;

create or replace function public.mail_bridge_claim_smtp_fallback_summaries(
  p_limit integer default 3,
  p_worker text default 'smtp-fallback'
)
returns setof public.mail_bridge_summary_runs
language plpgsql
security definer
set search_path=''
as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  return query
  with picked as (
    select id from public.mail_bridge_summary_runs
    where status='failed' and coalesce(error,'') ~* 'quota|rate limit|temporar'
    order by updated_at,created_at for update skip locked
    limit greatest(1,least(p_limit,10))
  )
  update public.mail_bridge_summary_runs r
  set status='processing',locked_at=now(),locked_by=left(p_worker,128),updated_at=now()
  from picked where r.id=picked.id returning r.*;
end;
$$;
revoke all on function public.mail_bridge_claim_smtp_fallback_summaries(integer,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_claim_smtp_fallback_summaries(integer,text) to service_role;

create or replace function public.mail_bridge_complete_summary_fallback(
  p_run_id uuid,p_provider_message_id text,p_provider text default 'strato_smtp'
)
returns void language plpgsql security definer set search_path=''
as $$
declare v_subscription uuid;v_period_end timestamptz;begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  update public.mail_bridge_summary_runs set status='sent',provider_message_id=p_provider_message_id,
    summary_payload=summary_payload||jsonb_build_object('provider',p_provider),sent_at=coalesce(sent_at,now()),
    error=null,locked_at=null,locked_by=null,updated_at=now()
  where id=p_run_id returning subscription_id,period_end into v_subscription,v_period_end;
  if v_subscription is not null then
    update public.mail_bridge_summary_subscriptions set last_sent_at=v_period_end,updated_at=now() where id=v_subscription;
    insert into public.mail_bridge_events(event_type,entity_type,entity_id,payload)
    values('summary.sent','summary',p_run_id,jsonb_build_object('provider',p_provider,'provider_message_id',p_provider_message_id));
  end if;
end;
$$;
revoke all on function public.mail_bridge_complete_summary_fallback(uuid,text,text) from public,anon,authenticated;
grant execute on function public.mail_bridge_complete_summary_fallback(uuid,text,text) to service_role;

create or replace function public.mail_bridge_fail_summary_fallback(
  p_run_id uuid,p_error text,p_retryable boolean default true
)
returns void language plpgsql security definer set search_path=''
as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  update public.mail_bridge_summary_runs
  set status=case when p_retryable and attempt_count<5 then 'failed' else 'cancelled' end,
      error=left(regexp_replace(coalesce(p_error,'fallback failed'),'[\r\n\0]+',' ','g'),2000),
      next_attempt_at=now()+interval '15 minutes',locked_at=null,locked_by=null,updated_at=now()
  where id=p_run_id;
end;
$$;
revoke all on function public.mail_bridge_fail_summary_fallback(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.mail_bridge_fail_summary_fallback(uuid,text,boolean) to service_role;
