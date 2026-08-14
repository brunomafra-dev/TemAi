update public.recipes_br
set is_published = false
where rights_status in ('review', 'blocked')
  and is_published = true;

create index if not exists recipes_br_archived_rights_audit_idx
on public.recipes_br(rights_status, updated_at desc)
where is_published = false;
