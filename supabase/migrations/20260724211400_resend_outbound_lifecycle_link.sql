-- Reuse the existing signed Resend webhook event table for outbound lifecycle status.
create or replace function public.mail_bridge_after_platform_webhook_event()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.event_type like 'email.%' and new.event_type <> 'email.received' and coalesce(new.resend_email_id,'') <> '' then
    perform public.mail_bridge_apply_outbound_provider_event(new.resend_email_id,new.event_type,new.raw_payload);
  end if;
  return new;
end;
$$;
drop trigger if exists mail_bridge_platform_webhook_link on public.platform_email_webhook_events;
create trigger mail_bridge_platform_webhook_link after insert on public.platform_email_webhook_events
for each row execute function public.mail_bridge_after_platform_webhook_event();
