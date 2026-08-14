create or replace function public.search_recipes_br_v1(
  p_query text default '',
  p_category text default '',
  p_page int default 1,
  p_page_size int default 12,
  p_seed text default 'default-seed'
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
  created_at timestamptz,
  total_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    visible.id,
    visible.slug,
    visible.title,
    visible.description,
    visible.category,
    visible.ingredients,
    visible.steps,
    visible.prep_minutes,
    visible.servings,
    visible.image_url,
    visible.source_name,
    visible.created_at,
    visible.total_count
  from public.search_recipes_br_v2(
    p_query,
    p_category,
    p_page,
    p_page_size,
    p_seed,
    true
  ) visible;
$$;

create or replace function public.get_popular_recipes_br(p_limit int default 8)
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
  select
    visible.id,
    visible.slug,
    visible.title,
    visible.description,
    visible.category,
    visible.ingredients,
    visible.steps,
    visible.prep_minutes,
    visible.servings,
    visible.image_url,
    visible.source_name,
    visible.created_at,
    visible.rating_average,
    visible.rating_count,
    visible.view_count
  from public.get_popular_recipes_br_v2(p_limit, true) visible;
$$;

revoke all on function public.search_recipes_br_v1(text, text, int, int, text) from public;
revoke all on function public.get_popular_recipes_br(int) from public;
grant execute on function public.search_recipes_br_v1(text, text, int, int, text)
to anon, authenticated, service_role;
grant execute on function public.get_popular_recipes_br(int)
to anon, authenticated, service_role;

create extension if not exists pg_cron with schema pg_catalog;

do $$
begin
  if not exists (
    select 1 from cron.job where jobname = 'temai-expire-legacy-recipes-and-imports'
  ) then
    perform cron.schedule(
      'temai-expire-legacy-recipes-and-imports',
      '17 5 * * *',
      'select public.expire_legacy_recipes_and_imports();'
    );
  end if;
end $$;
