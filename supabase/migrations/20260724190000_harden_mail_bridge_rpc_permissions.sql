begin;

do $$
begin
  if to_regprocedure('public.mail_bridge_enqueue_outlook_fallback()') is not null then
    execute 'revoke execute on function public.mail_bridge_enqueue_outlook_fallback() from public, anon, authenticated';
    execute 'grant execute on function public.mail_bridge_enqueue_outlook_fallback() to service_role';
  end if;

  if to_regprocedure('public.resend_inbox_claim_forward(text)') is not null then
    execute 'revoke execute on function public.resend_inbox_claim_forward(text) from public, anon, authenticated';
    execute 'grant execute on function public.resend_inbox_claim_forward(text) to service_role';
  end if;

  if to_regprocedure('public.resend_inbox_claim_worker()') is not null then
    execute 'revoke execute on function public.resend_inbox_claim_worker() from public, anon, authenticated';
    execute 'grant execute on function public.resend_inbox_claim_worker() to service_role';
  end if;

  if to_regprocedure('public.resend_inbox_finish_backfill_page(text,text,integer,integer,integer,integer,boolean,text)') is not null then
    execute 'revoke execute on function public.resend_inbox_finish_backfill_page(text,text,integer,integer,integer,integer,boolean,text) from public, anon, authenticated';
    execute 'grant execute on function public.resend_inbox_finish_backfill_page(text,text,integer,integer,integer,integer,boolean,text) to service_role';
  end if;

  if to_regprocedure('public.resend_inbox_release_worker()') is not null then
    execute 'revoke execute on function public.resend_inbox_release_worker() from public, anon, authenticated';
    execute 'grant execute on function public.resend_inbox_release_worker() to service_role';
  end if;

  if to_regprocedure('public.mail_bridge_touch_updated_at()') is not null then
    execute 'revoke execute on function public.mail_bridge_touch_updated_at() from public, anon, authenticated';
  end if;

  if to_regprocedure('public.resend_inbox_touch_updated_at()') is not null then
    execute 'revoke execute on function public.resend_inbox_touch_updated_at() from public, anon, authenticated';
  end if;

  if to_regprocedure('public.is_resend_inbox_admin()') is not null then
    execute 'revoke execute on function public.is_resend_inbox_admin() from public, anon';
  end if;
end
$$;

commit;
