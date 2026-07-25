-- Complete mailbox folder actions for the static mail client.
insert into public.mail_bridge_folders(key,display_name,description,icon,sort_order,system)
values
  ('archive','Archive','Messages removed from the active inbox without deletion.','archive',85,true),
  ('trash','Trash','Messages marked for deletion and later retention cleanup.','trash',95,true)
on conflict(key) do update set
  display_name=excluded.display_name,
  description=excluded.description,
  icon=excluded.icon,
  sort_order=excluded.sort_order,
  system=excluded.system,
  updated_at=now();
