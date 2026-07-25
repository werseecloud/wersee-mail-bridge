alter table public.mail_bridge_outbound_messages alter column created_by set not null;
alter table public.mail_bridge_automations alter column created_by set not null;
alter table public.mail_bridge_summary_subscriptions alter column created_by set not null;

alter table public.mail_bridge_summary_subscriptions
  drop constraint if exists mail_bridge_summary_subscriptions_recipient_frequency_key;
alter table public.mail_bridge_summary_subscriptions
  add constraint mail_bridge_summary_subscriptions_owner_recipient_frequency_key
  unique(created_by,recipient,frequency);
