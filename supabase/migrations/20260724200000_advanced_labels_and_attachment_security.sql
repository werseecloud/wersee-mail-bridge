-- Advanced folders, scored labels, and fail-closed attachment security.
-- This migration is safe to apply after the canonical Wersee mail bridge schema.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.mail_bridge_folders (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  description text not null default '',
  icon text not null default 'folder',
  sort_order integer not null default 100,
  system boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mail_bridge_labels (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  display_name text not null check (char_length(display_name) between 1 and 80),
  description text not null default '',
  folder_key text not null references public.mail_bridge_folders(key) on update cascade on delete restrict,
  color text not null default '#737373' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  kind text not null default 'classification' check (kind in ('classification','priority','action','security','system')),
  severity smallint not null default 0 check (severity between 0 and 5),
  minimum_score smallint not null default 40 check (minimum_score between 0 and 100),
  rules jsonb not null default '{}'::jsonb check (jsonb_typeof(rules) = 'object'),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.mail_bridge_email_labels (
  inbound_email_id uuid not null references public.resend_inbound_emails(id) on delete cascade,
  label_key text not null references public.mail_bridge_labels(key) on update cascade on delete cascade,
  score smallint not null check (score between 0 and 100),
  confidence numeric(5,4) not null default 0 check (confidence between 0 and 1),
  source text not null default 'rules-v1' check (char_length(source) between 1 and 64),
  reasons jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (inbound_email_id, label_key)
);

create index if not exists mail_bridge_email_labels_label_score_idx
  on public.mail_bridge_email_labels(label_key, score desc, created_at desc);
create index if not exists mail_bridge_email_labels_email_score_idx
  on public.mail_bridge_email_labels(inbound_email_id, score desc);
create unique index if not exists mail_bridge_email_labels_one_primary_idx
  on public.mail_bridge_email_labels(inbound_email_id)
  where is_primary;

alter table public.resend_inbound_emails
  add column if not exists folder_key text references public.mail_bridge_folders(key) on update cascade on delete set null,
  add column if not exists primary_label_key text references public.mail_bridge_labels(key) on update cascade on delete set null,
  add column if not exists primary_label_score smallint check (primary_label_score between 0 and 100),
  add column if not exists label_scores jsonb not null default '{}'::jsonb check (jsonb_typeof(label_scores) = 'object'),
  add column if not exists attachment_security_status text not null default 'not_applicable'
    check (attachment_security_status in ('not_applicable','pending','scanning','clean','suspicious','malicious','error','quarantined')),
  add column if not exists attachment_threat_score smallint not null default 0 check (attachment_threat_score between 0 and 100),
  add column if not exists attachment_scan_coverage text not null default 'none'
    check (attachment_scan_coverage in ('none','heuristic','private_scanner','virustotal_hash','combined'));

create index if not exists resend_inbound_emails_folder_received_idx
  on public.resend_inbound_emails(folder_key, received_at desc);
create index if not exists resend_inbound_emails_primary_label_received_idx
  on public.resend_inbound_emails(primary_label_key, primary_label_score desc, received_at desc);
create index if not exists resend_inbound_emails_attachment_security_idx
  on public.resend_inbound_emails(attachment_security_status, received_at desc)
  where has_attachments;

create table if not exists public.mail_bridge_attachment_scans (
  id uuid primary key default gen_random_uuid(),
  inbound_email_id uuid not null references public.resend_inbound_emails(id) on delete cascade,
  resend_email_id text not null,
  attachment_id text not null,
  filename text not null default 'attachment',
  content_type text not null default 'application/octet-stream',
  size_bytes bigint not null default 0 check (size_bytes >= 0),
  status text not null default 'pending'
    check (status in ('pending','processing','retry','clean','suspicious','malicious','error','skipped')),
  verdict text not null default 'unscanned'
    check (verdict in ('unscanned','clean','suspicious','malicious','error','skipped')),
  provider text not null default 'pending',
  sha256 text check (sha256 is null or sha256 ~ '^[0-9a-f]{64}$'),
  threat_score smallint not null default 0 check (threat_score between 0 and 100),
  detection_count integer not null default 0 check (detection_count >= 0),
  engine_count integer not null default 0 check (engine_count >= 0),
  signatures jsonb not null default '[]'::jsonb check (jsonb_typeof(signatures) = 'array'),
  reasons jsonb not null default '[]'::jsonb check (jsonb_typeof(reasons) = 'array'),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  next_attempt_at timestamptz not null default now(),
  locked_at timestamptz,
  locked_by text,
  scanned_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (inbound_email_id, attachment_id)
);

create index if not exists mail_bridge_attachment_scans_queue_idx
  on public.mail_bridge_attachment_scans(status, next_attempt_at, created_at)
  where status in ('pending','retry');
create index if not exists mail_bridge_attachment_scans_email_idx
  on public.mail_bridge_attachment_scans(inbound_email_id, threat_score desc, created_at);
create index if not exists mail_bridge_attachment_scans_hash_idx
  on public.mail_bridge_attachment_scans(sha256)
  where sha256 is not null;

alter table public.mail_bridge_attachment_policies
  add column if not exists scanning_enabled boolean not null default true,
  add column if not exists require_verified_clean boolean not null default true,
  add column if not exists max_scan_bytes bigint not null default 25000000 check (max_scan_bytes between 1024 and 32000000),
  add column if not exists quarantine_archives boolean not null default false,
  add column if not exists quarantine_macro_documents boolean not null default true,
  add column if not exists allow_public_malware_uploads boolean not null default false,
  add column if not exists scanner_mode text not null default 'heuristic'
    check (scanner_mode in ('heuristic','private_scanner','virustotal_hash','combined'));

insert into public.mail_bridge_folders(key, display_name, description, icon, sort_order, system)
values
  ('priority','Priority','Urgent and high-value messages.','star',10,true),
  ('support','Support','Customer questions, incidents and requested help.','life-buoy',20,true),
  ('finance','Finance','Invoices, payments, bills and financial administration.','receipt',30,true),
  ('creators','Creators','Creators, affiliates, sponsorships and collaborations.','users',40,true),
  ('security','Security','Security alerts, suspicious messages and attachment findings.','shield',50,true),
  ('legal','Legal','Contracts, compliance and legal notices.','scale',60,true),
  ('general','General','Normal business correspondence.','inbox',70,true),
  ('system','System','Automated reports and system-generated messages.','server',80,true),
  ('quarantine','Quarantine','Messages blocked pending security review.','shield-alert',90,true)
on conflict (key) do update set
  display_name=excluded.display_name,
  description=excluded.description,
  icon=excluded.icon,
  sort_order=excluded.sort_order,
  updated_at=now();

insert into public.mail_bridge_labels(
  key, display_name, description, folder_key, color, kind, severity, minimum_score, rules, enabled
)
values
  ('important','Important','High-priority message requiring prompt attention.','priority','#F59E0B','priority',3,55,
   '{"base_score":5,"categories":["security","finance"],"category_weight":25,"priority_lte":2,"priority_weight":35,"subject_keywords":["urgent","important","action required","immediate","asap"],"subject_weight":50,"body_keywords":["please respond","requires your attention","today"],"body_weight":30}'::jsonb,true),
  ('support','Support','Support request, incident, bug or customer question.','support','#3B82F6','classification',1,42,
   '{"categories":["support"],"category_weight":65,"subject_keywords":["support","help","issue","problem","bug","ticket","not working"],"subject_weight":50,"body_keywords":["can you help","need help","error","does not work"],"body_weight":30}'::jsonb,true),
  ('invoice','Invoice','Invoice, receipt, payment request or overdue bill.','finance','#10B981','classification',2,42,
   '{"categories":["finance"],"category_weight":35,"subject_keywords":["invoice","factuur","receipt","payment due","overdue","billing","credit note"],"subject_weight":50,"body_keywords":["amount due","bank transfer","payment reference","due date"],"body_weight":30,"has_attachments_weight":8}'::jsonb,true),
  ('creator','Creator','Creator, influencer, affiliate or sponsorship conversation.','creators','#8B5CF6','classification',1,42,
   '{"categories":["partnership"],"category_weight":20,"subject_keywords":["creator","influencer","affiliate","sponsorship","collab","collaboration","youtube","tiktok"],"subject_weight":45,"body_keywords":["audience","channel","followers","commission","content creator"],"body_weight":30}'::jsonb,true),
  ('partnership','Partnership','Business partnership, collaboration or proposal.','creators','#6366F1','classification',1,44,
   '{"categories":["partnership"],"category_weight":60,"subject_keywords":["partnership","proposal","collaboration","business opportunity","meeting","intro call"],"subject_weight":45,"body_keywords":["work together","partner with","schedule a call"],"body_weight":30}'::jsonb,true),
  ('security','Security','Account, login, verification or security warning.','security','#EF4444','security',4,45,
   '{"categories":["security"],"category_weight":65,"subject_keywords":["security","password","login","sign-in","2fa","verification","suspicious","account alert"],"subject_weight":55,"body_keywords":["unauthorized","new device","reset your password","verification code"],"body_weight":35,"auth_failure_weight":25}'::jsonb,true),
  ('legal','Legal','Contract, compliance, privacy or legal notice.','legal','#64748B','classification',2,44,
   '{"subject_keywords":["contract","agreement","legal","privacy","gdpr","dpa","terms","compliance","notice"],"subject_weight":50,"body_keywords":["sign the agreement","legal notice","data processing"],"body_weight":30,"has_attachments_weight":6}'::jsonb,true),
  ('deadline','Deadline','A date, due time or deadline was detected.','priority','#F97316','action',3,46,
   '{"subject_keywords":["deadline","due today","overdue","expires","final reminder"],"subject_weight":55,"body_keywords":["deadline","due date","before end of day","by tomorrow","expires on","respond by"],"body_weight":35}'::jsonb,true),
  ('needs-reply','Needs reply','The sender appears to expect a response.','priority','#EAB308','action',2,44,
   '{"subject_keywords":["question","please confirm","follow up","following up"],"subject_weight":45,"body_keywords":["please reply","let me know","can you confirm","could you confirm","what do you think","would you be available","awaiting your response"],"body_weight":50,"automated_penalty":45}'::jsonb,true),
  ('automated','Automated','Automated report, notification or no-reply message.','system','#6B7280','system',0,45,
   '{"categories":["automated-report"],"category_weight":70,"sender_keywords":["no-reply","noreply","mailer-daemon","postmaster"],"sender_weight":35,"subject_keywords":["automated report","delivery status notification","dmarc report"],"subject_weight":25}'::jsonb,true),
  ('suspicious','Suspicious','Authentication, sender or content signals require review.','security','#DC2626','security',4,50,
   '{"spam_score_weight":1,"risk_score_weight":1,"auth_failure_weight":35,"subject_keywords":["verify immediately","account suspended","unusual activity","wire transfer"],"subject_weight":20}'::jsonb,true),
  ('suspicious-attachment','Suspicious attachment','A risky or incompletely verified attachment was detected.','quarantine','#DC2626','security',5,1,
   '{"scanner_managed":true}'::jsonb,true),
  ('malware','Malware','An attachment was identified as malicious.','quarantine','#991B1B','security',5,1,
   '{"scanner_managed":true}'::jsonb,true),
  ('general','General','General correspondence without a stronger classification.','general','#737373','classification',0,1,
   '{"fallback":true}'::jsonb,true)
on conflict (key) do update set
  display_name=excluded.display_name,
  description=excluded.description,
  folder_key=excluded.folder_key,
  color=excluded.color,
  kind=excluded.kind,
  severity=excluded.severity,
  minimum_score=excluded.minimum_score,
  rules=excluded.rules,
  enabled=excluded.enabled,
  updated_at=now();

create or replace function public.mail_bridge_jsonb_text_array(p_value jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(value), '{}'::text[])
  from jsonb_array_elements_text(case when jsonb_typeof(p_value)='array' then p_value else '[]'::jsonb end) as t(value);
$$;

create or replace function public.mail_bridge_apply_advanced_labels(p_inbound_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.resend_inbound_emails%rowtype;
  l public.mail_bridge_labels%rowtype;
  v_subject text;
  v_body text;
  v_sender text;
  v_auth text;
  v_score integer;
  v_weight integer;
  v_keyword text;
  v_categories text[];
  v_reasons jsonb;
  v_primary text;
  v_primary_score smallint;
  v_folder text;
  v_scores jsonb;
  v_confidence numeric(5,4);
  v_automated boolean;
begin
  select * into e from public.resend_inbound_emails where id = p_inbound_id;
  if not found then return '{}'::jsonb; end if;

  v_subject := lower(coalesce(e.subject,''));
  v_body := lower(left(coalesce(e.text_body, regexp_replace(coalesce(e.html_body,''), '<[^>]*>', ' ', 'g')), 100000));
  v_sender := lower(coalesce(e.sender,''));
  v_auth := lower(coalesce(e.headers->>'authentication-results','') || ' ' || coalesce(e.headers->>'Authentication-Results',''));
  v_automated := coalesce(e.category,'')='automated-report' or v_sender ~ '(no-?reply|mailer-daemon|postmaster)';

  delete from public.mail_bridge_email_labels
  where inbound_email_id = p_inbound_id and source = 'rules-v1';

  for l in
    select * from public.mail_bridge_labels
    where enabled and coalesce((rules->>'scanner_managed')::boolean,false)=false
    order by severity desc, key
  loop
    v_score := greatest(0, least(100, coalesce((l.rules->>'base_score')::integer,0)));
    v_reasons := '[]'::jsonb;

    v_categories := public.mail_bridge_jsonb_text_array(l.rules->'categories');
    if coalesce(e.category,'') = any(v_categories) then
      v_weight := coalesce((l.rules->>'category_weight')::integer,30);
      v_score := v_score + v_weight;
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','category','value',e.category,'weight',v_weight));
    end if;

    for v_keyword in select unnest(public.mail_bridge_jsonb_text_array(l.rules->'subject_keywords')) loop
      if v_keyword <> '' and position(lower(v_keyword) in v_subject) > 0 then
        v_weight := coalesce((l.rules->>'subject_weight')::integer,15);
        v_score := v_score + v_weight;
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','subject_keyword','value',v_keyword,'weight',v_weight));
      end if;
    end loop;

    for v_keyword in select unnest(public.mail_bridge_jsonb_text_array(l.rules->'body_keywords')) loop
      if v_keyword <> '' and position(lower(v_keyword) in v_body) > 0 then
        v_weight := coalesce((l.rules->>'body_weight')::integer,10);
        v_score := v_score + v_weight;
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','body_keyword','value',v_keyword,'weight',v_weight));
      end if;
    end loop;

    for v_keyword in select unnest(public.mail_bridge_jsonb_text_array(l.rules->'sender_keywords')) loop
      if v_keyword <> '' and position(lower(v_keyword) in v_sender) > 0 then
        v_weight := coalesce((l.rules->>'sender_weight')::integer,15);
        v_score := v_score + v_weight;
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','sender_keyword','value',v_keyword,'weight',v_weight));
      end if;
    end loop;

    if l.rules ? 'priority_lte' and coalesce(e.priority,5) <= (l.rules->>'priority_lte')::integer then
      v_weight := coalesce((l.rules->>'priority_weight')::integer,20);
      v_score := v_score + v_weight;
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','priority','value',e.priority,'weight',v_weight));
    end if;

    if coalesce(e.has_attachments,false) and l.rules ? 'has_attachments_weight' then
      v_weight := (l.rules->>'has_attachments_weight')::integer;
      v_score := v_score + v_weight;
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','has_attachments','value',true,'weight',v_weight));
    end if;

    if (v_auth ~ '(spf=fail|dkim=fail|dmarc=fail|compauth=fail)') and l.rules ? 'auth_failure_weight' then
      v_weight := (l.rules->>'auth_failure_weight')::integer;
      v_score := v_score + v_weight;
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','authentication_failure','value',true,'weight',v_weight));
    end if;

    if l.rules ? 'spam_score_weight' then
      v_weight := least(50, round(coalesce(e.spam_score,0) * (l.rules->>'spam_score_weight')::numeric)::integer);
      if v_weight > 0 then
        v_score := v_score + v_weight;
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','spam_score','value',e.spam_score,'weight',v_weight));
      end if;
    end if;

    if l.rules ? 'risk_score_weight' then
      v_weight := least(50, round(coalesce(e.risk_score,0) * (l.rules->>'risk_score_weight')::numeric)::integer);
      if v_weight > 0 then
        v_score := v_score + v_weight;
        v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','risk_score','value',e.risk_score,'weight',v_weight));
      end if;
    end if;

    if v_automated and l.rules ? 'automated_penalty' then
      v_weight := (l.rules->>'automated_penalty')::integer;
      v_score := v_score - v_weight;
      v_reasons := v_reasons || jsonb_build_array(jsonb_build_object('signal','automated_penalty','value',true,'weight',-v_weight));
    end if;

    v_score := greatest(0, least(100, v_score));
    if v_score >= l.minimum_score then
      v_confidence := least(0.99, greatest(0.35, v_score::numeric / 100));
      insert into public.mail_bridge_email_labels(
        inbound_email_id,label_key,score,confidence,source,reasons,is_primary,updated_at
      ) values (
        p_inbound_id,l.key,v_score,v_confidence,'rules-v1',v_reasons,false,now()
      )
      on conflict (inbound_email_id,label_key) do update set
        score=excluded.score,
        confidence=excluded.confidence,
        source=excluded.source,
        reasons=excluded.reasons,
        is_primary=false,
        updated_at=now();
    end if;
  end loop;

  if not exists(select 1 from public.mail_bridge_email_labels where inbound_email_id=p_inbound_id) then
    insert into public.mail_bridge_email_labels(inbound_email_id,label_key,score,confidence,source,reasons)
    values(p_inbound_id,'general',35,0.35,'rules-v1','[{"signal":"fallback","value":true,"weight":35}]'::jsonb)
    on conflict (inbound_email_id,label_key) do update set score=excluded.score,confidence=excluded.confidence,reasons=excluded.reasons,updated_at=now();
  end if;

  select el.label_key, el.score, lbl.folder_key
  into v_primary, v_primary_score, v_folder
  from public.mail_bridge_email_labels el
  join public.mail_bridge_labels lbl on lbl.key=el.label_key
  where el.inbound_email_id=p_inbound_id
  order by lbl.severity desc, el.score desc, case lbl.kind when 'security' then 0 when 'priority' then 1 when 'action' then 2 else 3 end, el.label_key
  limit 1;

  update public.mail_bridge_email_labels
  set is_primary=(label_key=v_primary), updated_at=now()
  where inbound_email_id=p_inbound_id;

  select coalesce(jsonb_object_agg(label_key,score order by score desc),'{}'::jsonb)
  into v_scores
  from public.mail_bridge_email_labels
  where inbound_email_id=p_inbound_id;

  update public.resend_inbound_emails
  set primary_label_key=v_primary,
      primary_label_score=v_primary_score,
      folder_key=v_folder,
      label_scores=v_scores,
      updated_at=now()
  where id=p_inbound_id;

  return jsonb_build_object('primary_label',v_primary,'primary_score',v_primary_score,'folder',v_folder,'scores',v_scores);
end;
$$;

create or replace function public.mail_bridge_prepare_attachment_scans(p_inbound_id uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  e public.resend_inbound_emails%rowtype;
  a jsonb;
  v_id text;
  v_filename text;
  v_count integer := 0;
  v_index integer := 0;
  p public.mail_bridge_attachment_policies%rowtype;
begin
  select * into e from public.resend_inbound_emails where id=p_inbound_id;
  if not found then return 0; end if;
  select * into p from public.mail_bridge_attachment_policies where id=true;

  if not coalesce(e.has_attachments,false) or jsonb_typeof(e.attachments)<>'array' or jsonb_array_length(e.attachments)=0 then
    update public.resend_inbound_emails
      set attachment_security_status='not_applicable',attachment_threat_score=0,attachment_scan_coverage='none'
      where id=p_inbound_id;
    return 0;
  end if;

  if coalesce(p.scanning_enabled,true)=false then
    update public.resend_inbound_emails
      set attachment_security_status='clean',attachment_scan_coverage='none'
      where id=p_inbound_id;
    return 0;
  end if;

  for a in select value from jsonb_array_elements(e.attachments) loop
    v_index := v_index + 1;
    v_filename := coalesce(nullif(a->>'filename',''),nullif(a->>'name',''),'attachment-'||v_index::text);
    v_id := coalesce(
      nullif(a->>'id',''),
      nullif(a->>'attachment_id',''),
      encode(extensions.digest(e.resend_email_id||':'||v_filename||':'||v_index::text,'sha256'),'hex')
    );
    insert into public.mail_bridge_attachment_scans(
      inbound_email_id,resend_email_id,attachment_id,filename,content_type,size_bytes,status,verdict,next_attempt_at,updated_at
    ) values (
      p_inbound_id,e.resend_email_id,v_id,v_filename,
      coalesce(nullif(a->>'content_type',''),nullif(a->>'contentType',''),'application/octet-stream'),
      greatest(0,coalesce(
        case when coalesce(a->>'size','') ~ '^[0-9]+$' then (a->>'size')::bigint end,
        case when coalesce(a->>'size_bytes','') ~ '^[0-9]+$' then (a->>'size_bytes')::bigint end,
        0
      )),
      'pending','unscanned',now(),now()
    )
    on conflict (inbound_email_id,attachment_id) do update set
      filename=excluded.filename,
      content_type=excluded.content_type,
      size_bytes=excluded.size_bytes,
      updated_at=now();
    v_count := v_count + 1;
  end loop;

  update public.resend_inbound_emails
  set attachment_security_status='pending',attachment_threat_score=0,attachment_scan_coverage='none',updated_at=now()
  where id=p_inbound_id;
  return v_count;
end;
$$;

create or replace function public.mail_bridge_label_and_scan_trigger()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.mail_bridge_apply_advanced_labels(new.id);
  if tg_op='INSERT' then
    perform public.mail_bridge_prepare_attachment_scans(new.id);
  elsif new.attachments is distinct from old.attachments or new.has_attachments is distinct from old.has_attachments then
    perform public.mail_bridge_prepare_attachment_scans(new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists mail_bridge_label_and_scan_after_write on public.resend_inbound_emails;
create trigger mail_bridge_label_and_scan_after_write
after insert or update of sender,subject,text_body,html_body,headers,attachments,has_attachments,category,priority,spam_score,risk_score,security_flags
on public.resend_inbound_emails
for each row execute function public.mail_bridge_label_and_scan_trigger();

create or replace function public.mail_bridge_claim_attachment_scans(p_limit integer default 8,p_worker text default 'scanner')
returns table(
  scan_id uuid,
  inbound_email_id uuid,
  resend_email_id text,
  attachment_id text,
  filename text,
  content_type text,
  size_bytes bigint,
  attempt_count integer,
  max_scan_bytes bigint,
  scanner_mode text,
  quarantine_archives boolean,
  quarantine_macro_documents boolean,
  allow_public_malware_uploads boolean
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  return query
  with selected as (
    select s.id
    from public.mail_bridge_attachment_scans s
    where s.status in ('pending','retry') and s.next_attempt_at<=now()
    order by s.next_attempt_at,s.created_at
    for update skip locked
    limit greatest(1,least(p_limit,20))
  ), claimed as (
    update public.mail_bridge_attachment_scans s
    set status='processing',locked_at=now(),locked_by=left(coalesce(p_worker,'scanner'),128),attempt_count=s.attempt_count+1,updated_at=now()
    from selected x where s.id=x.id returning s.*
  )
  select c.id,c.inbound_email_id,c.resend_email_id,c.attachment_id,c.filename,c.content_type,c.size_bytes,c.attempt_count,
         p.max_scan_bytes,p.scanner_mode,p.quarantine_archives,p.quarantine_macro_documents,p.allow_public_malware_uploads
  from claimed c cross join public.mail_bridge_attachment_policies p
  where p.id=true
  order by c.created_at;
end;
$$;

create or replace function public.mail_bridge_refresh_attachment_security(p_inbound_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status text;
  v_score integer;
  v_coverage text;
  v_reasons text[];
  v_quarantine boolean;
  v_label text;
  v_policy public.mail_bridge_attachment_policies%rowtype;
begin
  select * into v_policy from public.mail_bridge_attachment_policies where id=true;
  select
    case
      when count(*)=0 then 'not_applicable'
      when bool_or(status='malicious') then 'malicious'
      when bool_or(status='suspicious') then 'suspicious'
      when bool_or(status='error') then 'error'
      when bool_or(status in ('pending','processing','retry')) then 'pending'
      when bool_and(status in ('clean','skipped')) then 'clean'
      else 'pending'
    end,
    coalesce(max(threat_score),0),
    case
      when bool_or(provider like 'clamav%') and bool_or(provider like 'virustotal%') then 'combined'
      when bool_or(provider like 'clamav%') then 'private_scanner'
      when bool_or(provider like 'virustotal%') then 'virustotal_hash'
      when count(*)>0 then 'heuristic'
      else 'none'
    end,
    coalesce(array_agg(distinct reason) filter(where reason is not null),'{}'::text[])
  into v_status,v_score,v_coverage,v_reasons
  from public.mail_bridge_attachment_scans s
  left join lateral jsonb_array_elements_text(s.reasons) r(reason) on true
  where s.inbound_email_id=p_inbound_id;

  v_quarantine := v_status in ('malicious','suspicious') or (v_status='error' and coalesce(v_policy.require_verified_clean,true));
  if v_quarantine then v_status := case when v_status='error' then 'quarantined' else v_status end; end if;

  update public.resend_inbound_emails
  set attachment_security_status=v_status,
      attachment_threat_score=greatest(0,least(100,v_score)),
      attachment_scan_coverage=v_coverage,
      quarantined=case when v_quarantine then true else quarantined end,
      quarantined_at=case when v_quarantine then coalesce(quarantined_at,now()) else quarantined_at end,
      folder_key=case when v_quarantine then 'quarantine' else folder_key end,
      updated_at=now()
  where id=p_inbound_id;

  delete from public.mail_bridge_email_labels
  where inbound_email_id=p_inbound_id and source='attachment-scanner';

  if v_status='malicious' then v_label:='malware';
  elsif v_status in ('suspicious','quarantined','error') then v_label:='suspicious-attachment';
  else v_label:=null;
  end if;

  if v_label is not null then
    update public.mail_bridge_email_labels set is_primary=false,updated_at=now() where inbound_email_id=p_inbound_id and is_primary;
    insert into public.mail_bridge_email_labels(inbound_email_id,label_key,score,confidence,source,reasons,is_primary)
    values(p_inbound_id,v_label,greatest(60,least(100,v_score)),0.99,'attachment-scanner',to_jsonb(v_reasons),true)
    on conflict(inbound_email_id,label_key) do update set
      score=excluded.score,confidence=excluded.confidence,source=excluded.source,reasons=excluded.reasons,is_primary=true,updated_at=now();
    update public.mail_bridge_email_labels set is_primary=(label_key=v_label) where inbound_email_id=p_inbound_id;
    update public.resend_inbound_emails
      set primary_label_key=v_label,primary_label_score=greatest(60,least(100,v_score)),folder_key='quarantine',
          label_scores=(select coalesce(jsonb_object_agg(label_key,score),'{}'::jsonb) from public.mail_bridge_email_labels where inbound_email_id=p_inbound_id)
      where id=p_inbound_id;
  elsif v_status='clean' then
    delete from public.mail_bridge_quarantine
    where inbound_email_id=p_inbound_id
      and reason_codes <@ array['attachment-security']::text[];

    update public.mail_bridge_quarantine
    set reason_codes=array_remove(reason_codes,'attachment-security'),updated_at=now()
    where inbound_email_id=p_inbound_id
      and 'attachment-security'=any(reason_codes);

    if not exists (
      select 1 from public.mail_bridge_quarantine
      where inbound_email_id=p_inbound_id and status='pending'
    ) then
      update public.resend_inbound_emails
      set quarantined=false,quarantined_at=null,updated_at=now()
      where id=p_inbound_id;

      update public.mail_bridge_delivery_jobs
      set status='retry',next_attempt_at=now(),attempt_count=greatest(0,attempt_count-1),
          last_error_code=null,last_error=null,completed_at=null,locked_at=null,locked_by=null,updated_at=now()
      where inbound_email_id=p_inbound_id
        and status='skipped'
        and last_error_code='attachment_quarantined';

      perform public.mail_bridge_apply_advanced_labels(p_inbound_id);
    else
      update public.resend_inbound_emails
      set quarantined=true,folder_key='quarantine',updated_at=now()
      where id=p_inbound_id;
    end if;
  end if;

  if v_quarantine then
    insert into public.mail_bridge_quarantine(inbound_email_id,reason_codes,risk_score,evidence,status,updated_at)
    values(p_inbound_id,array['attachment-security'],greatest(60,least(100,v_score)),jsonb_build_object('attachment_status',v_status,'reasons',v_reasons),'pending',now())
    on conflict(inbound_email_id) do update set
      reason_codes=(select array_agg(distinct x) from unnest(public.mail_bridge_quarantine.reason_codes||excluded.reason_codes) x),
      risk_score=greatest(public.mail_bridge_quarantine.risk_score,excluded.risk_score),
      evidence=public.mail_bridge_quarantine.evidence||excluded.evidence,
      status='pending',updated_at=now();
    update public.mail_bridge_delivery_jobs
      set status='skipped',last_error_code='attachment_quarantined',last_error='Attachment security review blocked delivery',completed_at=now(),updated_at=now()
      where inbound_email_id=p_inbound_id and status in ('pending','retry','processing');
  elsif v_status='clean' and to_regprocedure('public.mail_bridge_trigger_delivery_worker()') is not null then
    perform public.mail_bridge_trigger_delivery_worker();
  end if;

  return v_status;
end;
$$;

create or replace function public.mail_bridge_complete_attachment_scan(
  p_scan_id uuid,
  p_verdict text,
  p_provider text,
  p_sha256 text,
  p_threat_score integer,
  p_detection_count integer default 0,
  p_engine_count integer default 0,
  p_signatures jsonb default '[]'::jsonb,
  p_reasons jsonb default '[]'::jsonb,
  p_metadata jsonb default '{}'::jsonb,
  p_error text default null,
  p_retryable boolean default false,
  p_retry_after_seconds integer default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.mail_bridge_attachment_scans%rowtype;
  v_status text;
  v_next timestamptz;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  select * into s from public.mail_bridge_attachment_scans where id=p_scan_id for update;
  if not found then raise exception 'scan not found'; end if;

  if p_retryable and s.attempt_count < s.max_attempts then
    v_status:='retry';
    v_next:=now()+make_interval(secs=>coalesce(p_retry_after_seconds,least(21600,30*(2^greatest(0,s.attempt_count-1)))));
    update public.mail_bridge_attachment_scans set
      status=v_status,verdict='unscanned',provider=left(coalesce(p_provider,'error'),80),last_error=left(coalesce(p_error,'temporary scan failure'),2000),
      next_attempt_at=v_next,locked_at=null,locked_by=null,updated_at=now()
    where id=p_scan_id;
  else
    v_status:=case when p_verdict in ('clean','suspicious','malicious','skipped') then p_verdict else 'error' end;
    update public.mail_bridge_attachment_scans set
      status=v_status,verdict=case when p_verdict in ('clean','suspicious','malicious','skipped') then p_verdict else 'error' end,
      provider=left(coalesce(p_provider,'unknown'),80),sha256=case when p_sha256 ~ '^[0-9a-f]{64}$' then p_sha256 else null end,
      threat_score=greatest(0,least(100,coalesce(p_threat_score,0))),detection_count=greatest(0,coalesce(p_detection_count,0)),
      engine_count=greatest(0,coalesce(p_engine_count,0)),signatures=coalesce(p_signatures,'[]'::jsonb),reasons=coalesce(p_reasons,'[]'::jsonb),
      metadata=coalesce(p_metadata,'{}'::jsonb),last_error=left(p_error,2000),scanned_at=now(),locked_at=null,locked_by=null,updated_at=now()
    where id=p_scan_id;
  end if;

  perform public.mail_bridge_refresh_attachment_security(s.inbound_email_id);
  return v_status;
end;
$$;

create or replace function public.mail_bridge_release_stale_attachment_scans(p_minutes integer default 15)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_count integer;
begin
  if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
  update public.mail_bridge_attachment_scans
  set status='retry',next_attempt_at=now(),locked_at=null,locked_by=null,last_error='Recovered stale scan lock',updated_at=now()
  where status='processing' and locked_at<now()-make_interval(mins=>greatest(1,least(p_minutes,120)));
  get diagnostics v_count=row_count;
  return v_count;
end;
$$;

-- Replace the delivery claim function so messages with attachments are held until scans are clean.
do $$
begin
  if to_regprocedure('public.mail_bridge_claim_delivery_jobs(integer,text)') is not null then
    execute $fn$
      create or replace function public.mail_bridge_claim_delivery_jobs(p_limit integer default 10,p_worker text default 'worker')
      returns table(job_id uuid,inbound_email_id uuid,resend_email_id text,destination_id uuid,destination_key text,delivery_type text,destination_address text,destination_config jsonb,attempt_count integer,idempotency_key text,sender text,recipients text[],reply_to text[],subject text,html_body text,text_body text,headers jsonb,attachments jsonb,received_at timestamptz,category text,priority smallint,thread_key text)
      language plpgsql security definer set search_path='public'
      as $body$
      begin
        if coalesce(auth.role(),'') <> 'service_role' then raise exception 'not authorized'; end if;
        return query
        with selected as (
          select j.id
          from public.mail_bridge_delivery_jobs j
          join public.resend_inbound_emails e on e.id=j.inbound_email_id
          where j.status in ('pending','retry') and j.next_attempt_at<=now()
            and not e.quarantined and not e.loop_detected
            and (not e.has_attachments or e.attachment_security_status='clean')
          order by e.priority asc,j.next_attempt_at asc,j.created_at asc
          for update of j skip locked
          limit greatest(1,least(p_limit,50))
        ), claimed as (
          update public.mail_bridge_delivery_jobs j
          set status='processing',locked_at=now(),locked_by=left(coalesce(p_worker,'worker'),128),attempt_count=j.attempt_count+1,updated_at=now()
          from selected s where j.id=s.id returning j.*
        )
        select c.id,c.inbound_email_id,e.resend_email_id,d.id,d.key,d.delivery_type,d.address,d.config,c.attempt_count,c.idempotency_key,
               e.sender,e.recipients,e.reply_to,e.subject,e.html_body,e.text_body,e.headers,e.attachments,e.received_at,e.category,e.priority,e.thread_key
        from claimed c join public.resend_inbound_emails e on e.id=c.inbound_email_id join public.mail_bridge_destinations d on d.id=c.destination_id
        order by e.priority asc,c.created_at asc;
      end;
      $body$;
    $fn$;
  end if;
end $$;


create or replace function public.mail_bridge_trigger_attachment_scanner()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_token text;
  v_request_id bigint;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name='mail_bridge_attachment_scanner_url' order by created_at desc limit 1;
  select decrypted_secret into v_token from vault.decrypted_secrets where name='mail_bridge_scanner_token' order by created_at desc limit 1;
  if v_url is null or v_token is null then return null; end if;
  if v_url !~ '^https://[^[:space:]]+$' then raise exception 'attachment scanner URL must use HTTPS'; end if;
  select net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type','application/json','x-mail-bridge-scanner-token',v_token),
    timeout_milliseconds := 120000
  ) into v_request_id;
  return v_request_id;
end;
$$;

do $$
begin
  if to_regprocedure('cron.schedule(text,text,text)') is not null then
    if exists(select 1 from cron.job where jobname='wersee-mail-bridge-attachment-scanner') then
      perform cron.unschedule('wersee-mail-bridge-attachment-scanner');
    end if;
    perform cron.schedule(
      'wersee-mail-bridge-attachment-scanner',
      '* * * * *',
      'select public.mail_bridge_trigger_attachment_scanner();'
    );
  end if;
end $$;

alter table public.mail_bridge_folders enable row level security;
alter table public.mail_bridge_labels enable row level security;
alter table public.mail_bridge_email_labels enable row level security;
alter table public.mail_bridge_attachment_scans enable row level security;

revoke all on table public.mail_bridge_folders,public.mail_bridge_labels,public.mail_bridge_email_labels,public.mail_bridge_attachment_scans from public,anon,authenticated;
grant all on table public.mail_bridge_folders,public.mail_bridge_labels,public.mail_bridge_email_labels,public.mail_bridge_attachment_scans to service_role;

revoke all on function public.mail_bridge_jsonb_text_array(jsonb) from public,anon,authenticated;
revoke all on function public.mail_bridge_apply_advanced_labels(uuid) from public,anon,authenticated;
revoke all on function public.mail_bridge_prepare_attachment_scans(uuid) from public,anon,authenticated;
revoke all on function public.mail_bridge_claim_attachment_scans(integer,text) from public,anon,authenticated;
revoke all on function public.mail_bridge_refresh_attachment_security(uuid) from public,anon,authenticated;
revoke all on function public.mail_bridge_complete_attachment_scan(uuid,text,text,text,integer,integer,integer,jsonb,jsonb,jsonb,text,boolean,integer) from public,anon,authenticated;
revoke all on function public.mail_bridge_release_stale_attachment_scans(integer) from public,anon,authenticated;

revoke all on function public.mail_bridge_trigger_attachment_scanner() from public,anon,authenticated;

grant execute on function public.mail_bridge_jsonb_text_array(jsonb) to service_role;
grant execute on function public.mail_bridge_apply_advanced_labels(uuid) to service_role;
grant execute on function public.mail_bridge_prepare_attachment_scans(uuid) to service_role;
grant execute on function public.mail_bridge_claim_attachment_scans(integer,text) to service_role;
grant execute on function public.mail_bridge_refresh_attachment_security(uuid) to service_role;
grant execute on function public.mail_bridge_complete_attachment_scan(uuid,text,text,text,integer,integer,integer,jsonb,jsonb,jsonb,text,boolean,integer) to service_role;
grant execute on function public.mail_bridge_release_stale_attachment_scans(integer) to service_role;

grant execute on function public.mail_bridge_trigger_attachment_scanner() to service_role;

-- Backfill labels for existing messages and queue historical attachments in bounded database work.
do $$
declare r record;
begin
  for r in select id from public.resend_inbound_emails order by received_at desc loop
    perform public.mail_bridge_apply_advanced_labels(r.id);
    if exists(select 1 from public.resend_inbound_emails e where e.id=r.id and e.has_attachments) then
      perform public.mail_bridge_prepare_attachment_scans(r.id);
    end if;
  end loop;
end $$;
