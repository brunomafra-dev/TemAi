create table if not exists public.recipe_catalog_waves (
  wave integer primary key check (wave in (25, 100, 250)),
  recipe_ids uuid[] not null,
  retired_recipe_ids uuid[] not null default '{}',
  activated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

alter table public.recipe_catalog_waves enable row level security;

drop policy if exists "recipe catalog waves service role access"
on public.recipe_catalog_waves;
create policy "recipe catalog waves service role access"
on public.recipe_catalog_waves for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');

create or replace function public.activate_curated_catalog_wave(
  p_wave integer,
  p_recipe_ids uuid[]
)
returns table (published_count integer, retired_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected integer;
  v_invalid integer;
  v_published integer := 0;
  v_retired integer := 0;
  v_retired_ids uuid[] := '{}';
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required';
  end if;

  if p_wave not in (25, 100, 250) then
    raise exception 'invalid catalog wave';
  end if;

  select count(distinct id)::integer
  into v_expected
  from unnest(coalesce(p_recipe_ids, '{}'::uuid[])) id;

  if v_expected <> p_wave or cardinality(coalesce(p_recipe_ids, '{}'::uuid[])) <> p_wave then
    raise exception 'catalog wave % requires % distinct recipe ids', p_wave, p_wave;
  end if;

  select count(*)::integer
  into v_invalid
  from public.recipes_br r
  where r.id = any(p_recipe_ids)
    and (
      length(trim(coalesce(r.title, ''))) < 3
      or length(trim(coalesce(r.description, ''))) < 10
      or cardinality(coalesce(r.ingredients, '{}'::text[])) < 3
      or cardinality(coalesce(r.steps, '{}'::text[])) < 2
      or coalesce(r.prep_minutes, 0) < 1
      or coalesce(r.servings, 0) < 1
      or r.moderation_status <> 'approved'
      or r.rights_basis <> 'temai_original'
      or r.rights_status <> 'cleared'
      or r.image_kind <> 'ai_generated'
      or r.image_mime <> 'image/webp'
      or coalesce(r.image_bytes, 0) < 1
      or r.image_checked_at is null
      or r.image_storage_path not like 'originals/wave-' || p_wave::text || '/%'
      or r.image_url not like '%/storage/v1/object/public/recipe-images/%'
      or r.source_url not like 'temai://original/%'
    );

  if v_invalid > 0 then
    raise exception 'catalog wave contains % invalid recipe(s)', v_invalid;
  end if;

  select count(*)::integer
  into v_expected
  from public.recipes_br r
  where r.id = any(p_recipe_ids);

  if v_expected <> p_wave then
    raise exception 'catalog wave contains missing recipe ids';
  end if;

  select coalesce(array_agg(r.id order by r.id), '{}'::uuid[])
  into v_retired_ids
  from public.recipes_br r
  where r.is_published = true
    and not (r.id = any(p_recipe_ids));

  update public.recipes_br r
  set is_published = false,
      rights_status = 'blocked',
      legacy_expires_at = null,
      updated_at = now()
  where r.is_published = true
    and not (r.id = any(p_recipe_ids));
  get diagnostics v_retired = row_count;

  update public.recipes_br r
  set is_published = true,
      rights_status = 'cleared',
      legacy_expires_at = null,
      updated_at = now()
  where r.id = any(p_recipe_ids);
  get diagnostics v_published = row_count;

  if v_published <> p_wave then
    raise exception 'published % recipes, expected %', v_published, p_wave;
  end if;

  insert into public.recipe_catalog_waves (
    wave,
    recipe_ids,
    retired_recipe_ids,
    activated_at
  )
  values (
    p_wave,
    p_recipe_ids,
    v_retired_ids,
    now()
  )
  on conflict (wave) do update
  set recipe_ids = excluded.recipe_ids,
      retired_recipe_ids = excluded.retired_recipe_ids,
      activated_at = excluded.activated_at;

  return query select v_published, v_retired;
end;
$$;

revoke all on function public.activate_curated_catalog_wave(integer, uuid[])
from public, anon, authenticated;
grant execute on function public.activate_curated_catalog_wave(integer, uuid[])
to service_role;
