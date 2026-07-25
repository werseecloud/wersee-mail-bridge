-- Persist deterministic summary content before an SMTP fallback claims a failed Resend run.
create or replace function public.mail_bridge_prepare_summary_run(p_run_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare
  r public.mail_bridge_summary_runs%rowtype;
  s public.mail_bridge_summary_subscriptions%rowtype;
  v_received bigint; v_unread bigint; v_quarantined bigint; v_failures bigint;
  v_top text; v_subject text; v_text text; v_html text;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  select * into r from public.mail_bridge_summary_runs where id=p_run_id for update;
  if not found or (r.subject is not null and r.text_body is not null) then return; end if;
  select * into s from public.mail_bridge_summary_subscriptions where id=r.subscription_id;
  select count(*),count(*) filter(where read_at is null),count(*) filter(where quarantined)
  into v_received,v_unread,v_quarantined
  from public.resend_inbound_emails e
  where e.received_at between r.period_start and r.period_end
    and (cardinality(s.include_folders)=0 or e.folder_key=any(s.include_folders))
    and (cardinality(s.include_labels)=0 or e.primary_label_key=any(s.include_labels))
    and (s.include_quarantine or not e.quarantined)
    and (s.include_unread or e.read_at is not null);
  select count(*) into v_failures from public.mail_bridge_delivery_jobs j
  where s.include_delivery_failures and j.status in('retry','dead') and j.updated_at between r.period_start and r.period_end;
  select string_agg(format('- %s — %s [%s %s/100]',coalesce(x.subject,'(no subject)'),coalesce(x.sender,'unknown'),coalesce(x.primary_label_key,'general'),coalesce(x.primary_label_score,0)),E'\n' order by x.priority,x.received_at desc)
  into v_top from (
    select subject,sender,primary_label_key,primary_label_score,priority,received_at
    from public.resend_inbound_emails e where e.received_at between r.period_start and r.period_end
    order by priority,received_at desc limit 12
  ) x;
  v_subject := 'Wersee Mail Summary — '||to_char(r.period_end at time zone s.timezone,'DD Mon YYYY HH24:MI');
  v_text := format('Wersee Mail Summary\n\n%s received, %s unread, %s quarantined and %s delivery failures.\n\nPriority messages:\n%s',v_received,v_unread,v_quarantined,v_failures,coalesce(v_top,'No priority messages.'));
  v_html := '<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body><h1>Wersee Mail Summary</h1><p>'||v_received||' received, '||v_unread||' unread, '||v_quarantined||' quarantined and '||v_failures||' delivery failures.</p><pre>'||replace(replace(replace(coalesce(v_top,'No priority messages.'),'&','&amp;'),'<','&lt;'),'>','&gt;')||'</pre></body></html>';
  update public.mail_bridge_summary_runs set subject=v_subject,text_body=v_text,html_body=v_html,
    summary_payload=summary_payload||jsonb_build_object('totals',jsonb_build_object('received',v_received,'unread',v_unread,'quarantined',v_quarantined,'delivery_failures',v_failures),'prepared_by','database-fallback'),updated_at=now()
  where id=p_run_id;
end;
$$;
revoke all on function public.mail_bridge_prepare_summary_run(uuid) from public,anon,authenticated;
grant execute on function public.mail_bridge_prepare_summary_run(uuid) to service_role;
