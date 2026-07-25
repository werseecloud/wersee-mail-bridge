-- Backward-compatible metadata used by the static TypeScript app API.
alter table public.mail_bridge_folders
  add column if not exists color text,
  add column if not exists enabled boolean not null default true;

alter table public.mail_bridge_labels
  add column if not exists sort_order integer;

update public.mail_bridge_labels
set sort_order = coalesce(sort_order, severity::integer * 10 + minimum_score::integer)
where sort_order is null;

create index if not exists mail_bridge_folders_enabled_sort_idx
  on public.mail_bridge_folders(enabled,sort_order);
create index if not exists mail_bridge_labels_enabled_sort_idx
  on public.mail_bridge_labels(enabled,sort_order);
