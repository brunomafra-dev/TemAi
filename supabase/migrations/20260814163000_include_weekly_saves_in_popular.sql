create index if not exists saved_recipes_weekly_library_idx
on public.saved_recipes(saved_at desc, recipe_slug)
where source = 'library';

create or replace function public.get_popular_recipes_br_v2(
  p_limit int default 8,
  p_include_legacy boolean default true
)
returns table (
  id uuid,
  slug text,
  title text,
  description text,
  category text,
  ingredients text[],
  steps text[],
  prep_minutes int,
  servings int,
  image_url text,
  source_name text,
  source_url text,
  attribution text,
  image_kind text,
  image_label text,
  created_at timestamptz,
  rating_average numeric,
  rating_count bigint,
  view_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with weekly_ratings as (
    select
      rating.recipe_id,
      round((avg(rating.rating) * 2)::numeric, 1) as rating_average,
      count(*)::bigint as rating_count
    from public.recipe_ratings rating
    where rating.updated_at >= now() - interval '7 days'
    group by rating.recipe_id
  ),
  weekly_views as (
    select
      view_event.recipe_id,
      count(*)::bigint as view_count
    from public.recipe_view_events view_event
    where view_event.created_at >= now() - interval '7 days'
    group by view_event.recipe_id
  ),
  weekly_saves as (
    select
      saved.recipe_slug,
      count(*)::bigint as save_count
    from public.saved_recipes saved
    where saved.source = 'library'
      and saved.recipe_slug is not null
      and saved.saved_at >= now() - interval '7 days'
    group by saved.recipe_slug
  )
  select
    recipe.id,
    recipe.slug,
    recipe.title,
    recipe.description,
    recipe.category,
    recipe.ingredients,
    recipe.steps,
    recipe.prep_minutes,
    recipe.servings,
    recipe.image_url,
    recipe.source_name,
    recipe.source_url,
    recipe.attribution,
    recipe.image_kind,
    recipe.image_label,
    recipe.created_at,
    coalesce(rating.rating_average, 0)::numeric,
    coalesce(rating.rating_count, 0)::bigint,
    coalesce(view_event.view_count, 0)::bigint
  from public.recipes_br recipe
  left join weekly_ratings rating on rating.recipe_id = recipe.id
  left join weekly_views view_event on view_event.recipe_id = recipe.id
  left join weekly_saves save_event on save_event.recipe_slug = recipe.slug
  where recipe.is_published = true
    and recipe.moderation_status = 'approved'
    and (
      recipe.rights_status = 'cleared'
      or (
        p_include_legacy
        and recipe.rights_status = 'legacy_transition'
        and recipe.legacy_expires_at > now()
      )
    )
  order by
    (
      coalesce(view_event.view_count, 0)
      + (coalesce(save_event.save_count, 0) * 5)
      + (coalesce(rating.rating_count, 0) * 4)
    ) desc,
    coalesce(view_event.view_count, 0) desc,
    coalesce(save_event.save_count, 0) desc,
    coalesce(rating.rating_count, 0) desc,
    coalesce(rating.rating_average, 0) desc,
    recipe.created_at desc,
    recipe.slug asc
  limit greatest(4, least(20, coalesce(p_limit, 8)));
$$;

revoke all on function public.get_popular_recipes_br_v2(int, boolean)
from public;
grant execute on function public.get_popular_recipes_br_v2(int, boolean)
to anon, authenticated, service_role;
