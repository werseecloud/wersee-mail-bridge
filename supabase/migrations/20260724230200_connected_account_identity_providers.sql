-- Allow connected mailbox providers to become sender identities.
alter table public.mail_bridge_identities drop constraint if exists mail_bridge_identities_provider_check;
alter table public.mail_bridge_identities add constraint mail_bridge_identities_provider_check
  check (provider in ('resend','strato_smtp','gmail','microsoft','imap'));
