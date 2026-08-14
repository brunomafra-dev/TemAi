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
  v_retired_ids uuid[];
begin
  if auth.role() <> 'service_role' then
    raise exception 'service role required';
  end if;

  if p_wave not in (25, 100, 250) then
    raise exception 'invalid catalog wave';
  end if;

  select count(distinct candidate.id)::integer
  into v_expected
  from unnest(coalesce(p_recipe_ids, '{}'::uuid[])) as candidate(id);

  if v_expected <> p_wave or cardinality(coalesce(p_recipe_ids, '{}'::uuid[])) <> p_wave then
    raise exception 'catalog wave % requires % distinct recipe ids', p_wave, p_wave;
  end if;

  select count(*)::integer
  into v_invalid
  from public.recipes_br recipe
  where recipe.id = any(p_recipe_ids)
    and (
      length(trim(coalesce(recipe.title, ''))) < 3
      or length(trim(coalesce(recipe.description, ''))) < 10
      or cardinality(coalesce(recipe.ingredients, '{}'::text[])) < 3
      or cardinality(coalesce(recipe.steps, '{}'::text[])) < 2
      or coalesce(recipe.prep_minutes, 0) < 1
      or coalesce(recipe.servings, 0) < 1
      or recipe.moderation_status <> 'approved'
      or recipe.rights_basis <> 'temai_original'
      or recipe.rights_status <> 'cleared'
      or recipe.image_kind <> 'ai_generated'
      or recipe.image_mime <> 'image/webp'
      or coalesce(recipe.image_bytes, 0) < 1
      or recipe.image_checked_at is null
      or recipe.image_storage_path !~ '^originals/wave-(25|100|250)/'
      or (
        p_wave = 25
        and recipe.image_storage_path not like 'originals/wave-25/%'
      )
      or (
        p_wave = 100
        and recipe.image_storage_path not like 'originals/wave-25/%'
        and recipe.image_storage_path not like 'originals/wave-100/%'
      )
      or recipe.image_url not like '%/storage/v1/object/public/recipe-images/%'
      or recipe.source_url not like 'temai://original/%'
    );

  if v_invalid > 0 then
    raise exception 'catalog wave contains % invalid recipe(s)', v_invalid;
  end if;

  select count(*)::integer
  into v_expected
  from public.recipes_br recipe
  where recipe.id = any(p_recipe_ids);

  if v_expected <> p_wave then
    raise exception 'catalog wave contains missing recipe ids';
  end if;

  select coalesce(array_agg(recipe.id order by recipe.id), '{}'::uuid[])
  into v_retired_ids
  from public.recipes_br recipe
  where not (recipe.id = any(p_recipe_ids));
  v_retired := cardinality(v_retired_ids);

  update public.recipes_br recipe
  set is_published = false,
      rights_status = 'blocked',
      legacy_expires_at = null,
      updated_at = now()
  where not (recipe.id = any(p_recipe_ids))
    and (
      recipe.is_published = true
      or recipe.rights_status <> 'blocked'
      or recipe.legacy_expires_at is not null
    );

  update public.recipes_br recipe
  set is_published = true,
      rights_status = 'cleared',
      legacy_expires_at = null,
      updated_at = now()
  where recipe.id = any(p_recipe_ids);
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
