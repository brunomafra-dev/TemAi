create or replace function public.search_recipes_br_v2(
  p_query text default '',
  p_category text default '',
  p_page int default 1,
  p_page_size int default 12,
  p_seed text default 'default-seed',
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
  total_count bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with safe_params as (
    select
      nullif(trim(coalesce(p_query, '')), '') as query,
      lower(nullif(trim(coalesce(p_category, '')), '')) as category,
      greatest(1, coalesce(p_page, 1)) as page,
      greatest(6, least(24, coalesce(p_page_size, 12))) as page_size,
      coalesce(nullif(trim(p_seed), ''), 'default-seed') as seed
  ),
  search_query as (
    select public.temai_prefix_tsquery(query) as tsq from safe_params
  ),
  matched as (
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
      case
        when search_query.tsq is null then 0::real
        else ts_rank_cd(recipe.search_vector, search_query.tsq)
      end as search_rank,
      hashtextextended((select seed from safe_params) || ':' || recipe.slug, 0) as stable_rank
    from public.recipes_br recipe
    cross join safe_params
    cross join search_query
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
      and (
        safe_params.category is null
        or safe_params.category = 'todas'
        or recipe.category = safe_params.category
      )
      and (search_query.tsq is null or recipe.search_vector @@ search_query.tsq)
      and (
        safe_params.category is distinct from 'veggie'
        or public.temai_unaccent(
          lower(
            recipe.title || ' ' || recipe.description || ' ' || array_to_string(recipe.ingredients, ' ')
          )
        ) !~ '\m(carne bovina|carne suina|frango|peixe|camarao|atum|salmao|bacalhau|linguica|presunto|bacon|chicken|beef|pork|fish|shrimp|tuna|salmon|ham|sausage|meat|seafood)\M'
      )
  ),
  ranked as (
    select matched.*, count(*) over() as total_count
    from matched
    order by search_rank desc, stable_rank asc, slug asc
    limit (select page_size from safe_params)
    offset ((select page - 1 from safe_params) * (select page_size from safe_params))
  )
  select
    ranked.id,
    ranked.slug,
    ranked.title,
    ranked.description,
    ranked.category,
    ranked.ingredients,
    ranked.steps,
    ranked.prep_minutes,
    ranked.servings,
    ranked.image_url,
    ranked.source_name,
    ranked.source_url,
    ranked.attribution,
    ranked.image_kind,
    ranked.image_label,
    ranked.created_at,
    ranked.total_count
  from ranked;
$$;

revoke all on function public.search_recipes_br_v2(text, text, int, int, text, boolean)
from public;
grant execute on function public.search_recipes_br_v2(text, text, int, int, text, boolean)
to anon, authenticated, service_role;
