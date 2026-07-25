-- Secure scheduler for connected business mailbox synchronization.

do $$
declare v_id uuid;
begin
  select id into v_id from vault.secrets where name='mail_bridge_account_sync_token' order by created_at desc limit 1;
  if v_id is null then
    perform vault.create_secret(encode(gen_random_bytes(32),'hex'),'mail_bridge_account_sync_token','Private token for connected mailbox synchronization',null);
  end if;
  select id into v_id from vault.secrets where name='mail_bridge_account_sync_url' order by created_at desc limit 1;
  if v_id is null then
    perform vault.create_secret('https://pkgwzusngqwnmdfpifnd.supabase.co/functions/v1/mail-bridge-account-sync','mail_bridge_account_sync_url','Internal connected mailbox sync endpoint',null);
  else
    perform vault.update_secret(v_id,'https://pkgwzusngqwnmdfpifnd.supabase.co/functions/v1/mail-bridge-account-sync','mail_bridge_account_sync_url','Internal connected mailbox sync endpoint',null);
  end if;
end $$;

create or replace function public.mail_bridge_trigger_account_sync()
returns bigint
language plpgsql security definer set search_path=''
as $$
declare v_token text; v_url text; v_request bigint;
begin
  select decrypted_secret into v_token from vault.decrypted_secrets where name='mail_bridge_account_sync_token' order by created_at desc limit 1;
  select decrypted_secret into v_url from vault.decrypted_secrets where name='mail_bridge_account_sync_url' order by created_at desc limit 1;
  if v_token is null or v_url is null then raise exception 'connected account sync unavailable'; end if;
  select net.http_post(url:=v_url,headers:=jsonb_build_object('Content-Type','application/json','x-mail-bridge-worker-token',v_token),body:='{}'::jsonb,timeout_milliseconds:=120000) into v_request;
  return v_request;
end;
$$;
revoke all on function public.mail_bridge_trigger_account_sync() from public,anon,authenticated;
grant execute on function public.mail_bridge_trigger_account_sync() to service_role;

do $$ begin perform cron.unschedule('wersee-mail-connected-account-sync'); exception when others then null; end $$;
select cron.schedule('wersee-mail-connected-account-sync','*/5 * * * *','select public.mail_bridge_trigger_account_sync();');
