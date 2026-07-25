begin;

do $$
begin
  if to_regclass('public.resend_inbound_emails') is not null then
    execute 'create index if not exists resend_inbound_emails_thread_key_idx on public.resend_inbound_emails(thread_key) where thread_key is not null';
  end if;

  if to_regclass('public.mail_bridge_dead_letters') is not null then
    execute 'create index if not exists mail_bridge_dead_letters_inbound_email_id_idx on public.mail_bridge_dead_letters(inbound_email_id)';
  end if;
end
$$;

commit;
