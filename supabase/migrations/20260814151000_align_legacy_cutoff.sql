update public.recipes_br
set legacy_expires_at = least(
  legacy_expires_at,
  date_trunc('day', now() + interval '30 days') + interval '5 hours'
)
where rights_status = 'legacy_transition';
