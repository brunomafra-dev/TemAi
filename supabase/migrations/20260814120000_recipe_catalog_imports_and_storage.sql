create extension if not exists pgcrypto;

create table if not exists public.recipe_sources (
  id uuid primary key default gen_random_uuid(),
  hostname text unique not null check (hostname = lower(hostname) and hostname !~ '[/\\]'),
  display_name text not null,
  is_active boolean not null default false,
  license_kind text not null default 'unknown',
  license_url text,
  text_permission boolean not null default false,
  image_permission boolean not null default false,
  attribution text,
  verified_at timestamptz,
  verified_by uuid references auth.users(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipe_sources_license_kind_check check (
    license_kind in ('written_license', 'open_license', 'user_grant', 'unknown')
  )
);

insert into public.recipe_sources (
  hostname, display_name, is_active, license_kind, license_url,
  text_permission, image_permission, notes
)
values
  (
    'www.tudogostoso.com.br', 'TudoGostoso', false, 'unknown',
    'https://www.tudogostoso.com.br/termos-de-uso', false, false,
    'Importacao bloqueada ate existir autorizacao escrita verificavel.'
  ),
  (
    'tudogostoso.com.br', 'TudoGostoso', false, 'unknown',
    'https://www.tudogostoso.com.br/termos-de-uso', false, false,
    'Alias sem www; importacao bloqueada.'
  ),
  (
    'www.receiteria.com.br', 'Receiteria', false, 'unknown',
    'https://www.receiteria.com.br/politica-editorial/', false, false,
    'Importacao bloqueada ate existir licenca escrita verificavel.'
  ),
  (
    'receiteria.com.br', 'Receiteria', false, 'unknown',
    'https://www.receiteria.com.br/politica-editorial/', false, false,
    'Alias sem www; importacao bloqueada.'
  )
on conflict (hostname) do update
set is_active = false,
    text_permission = false,
    image_permission = false,
    license_kind = 'unknown',
    license_url = excluded.license_url,
    notes = excluded.notes,
    updated_at = now();

alter table public.recipe_sources enable row level security;

drop policy if exists "recipe_sources public active read" on public.recipe_sources;
create policy "recipe_sources public active read"
on public.recipe_sources for select
using (is_active = true and text_permission = true);

drop policy if exists "recipe_sources service role access" on public.recipe_sources;
create policy "recipe_sources service role access"
on public.recipe_sources for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');

alter table public.recipes_br
  add column if not exists source_id uuid references public.recipe_sources(id) on delete set null,
  add column if not exists rights_basis text not null default 'unknown',
  add column if not exists rights_status text not null default 'review',
  add column if not exists attribution text,
  add column if not exists rights_verified_at timestamptz,
  add column if not exists legacy_expires_at timestamptz,
  add column if not exists image_kind text not null default 'placeholder',
  add column if not exists image_label text not null default 'Imagem ilustrativa',
  add column if not exists image_storage_path text,
  add column if not exists image_mime text,
  add column if not exists image_bytes bigint,
  add column if not exists image_checked_at timestamptz,
  add column if not exists parent_recipe_id uuid references public.recipes_br(id) on delete set null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'recipes_br_rights_basis_check'
      and conrelid = 'public.recipes_br'::regclass
  ) then
    alter table public.recipes_br add constraint recipes_br_rights_basis_check
      check (rights_basis in ('temai_original', 'written_license', 'open_license', 'user_grant', 'unknown'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'recipes_br_rights_status_check'
      and conrelid = 'public.recipes_br'::regclass
  ) then
    alter table public.recipes_br add constraint recipes_br_rights_status_check
      check (rights_status in ('cleared', 'review', 'legacy_transition', 'blocked'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'recipes_br_image_kind_check'
      and conrelid = 'public.recipes_br'::regclass
  ) then
    alter table public.recipes_br add constraint recipes_br_image_kind_check
      check (image_kind in ('owned', 'licensed', 'ai_generated', 'placeholder'));
  end if;
end $$;

update public.recipes_br
set rights_basis = 'unknown',
    rights_status = 'legacy_transition',
    legacy_expires_at = least(
      coalesce(legacy_expires_at, now() + interval '30 days'),
      now() + interval '30 days'
    ),
    image_kind = 'licensed',
    image_label = 'Imagem externa em transicao',
    source_id = (
      select s.id from public.recipe_sources s
      where s.hostname = case
        when lower(source_name) like '%tudogostoso%' then 'www.tudogostoso.com.br'
        else 'www.receiteria.com.br'
      end
      limit 1
    )
where lower(source_name) like '%tudogostoso%'
   or lower(source_name) like '%receiteria%';

update public.recipes_br
set image_url = '/icon.png',
    image_kind = 'placeholder',
    image_label = 'Imagem ilustrativa',
    image_checked_at = now()
where slug = 'manual-avocado-toast-61s8wm'
   or image_url is null
   or trim(image_url) = '';

update public.recipes_br
set image_url = '/icon.png',
    image_kind = 'placeholder',
    image_label = 'Imagem ilustrativa',
    image_checked_at = now()
where slug in (
  'ext-cb487c0ec080-muffin-de-batata-doce',
  'ext-d63da92e503f-bolo-de-ninho-com-nutella'
);

update public.recipes_br
set rights_basis = 'user_grant',
    rights_status = 'cleared',
    attribution = source_name,
    rights_verified_at = coalesce(rights_verified_at, now())
where source_url like 'temai://community/%';

create index if not exists recipes_br_rights_public_idx
on public.recipes_br(rights_status, is_published, legacy_expires_at, created_at desc);

create unique index if not exists recipes_br_cleared_normalized_title_unique
on public.recipes_br (
  lower(regexp_replace(public.temai_unaccent(title), '[^[:alnum:]]+', '', 'g'))
)
where is_published = true and rights_status = 'cleared' and parent_recipe_id is null;

create or replace function public.recipe_is_catalog_visible(
  p_is_published boolean,
  p_moderation_status text,
  p_rights_status text,
  p_legacy_expires_at timestamptz
)
returns boolean
language sql
stable
parallel safe
set search_path = public
as $$
  select coalesce(p_is_published, false)
    and p_moderation_status = 'approved'
    and (
      p_rights_status = 'cleared'
      or (p_rights_status = 'legacy_transition' and p_legacy_expires_at > now())
    );
$$;

drop policy if exists "public can read recipes_br" on public.recipes_br;
create policy "public can read cleared recipes_br"
on public.recipes_br for select
using (public.recipe_is_catalog_visible(is_published, moderation_status, rights_status, legacy_expires_at));

create or replace function public.enforce_recipe_publication_requirements()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.is_published then
    if length(trim(coalesce(new.title, ''))) < 3
      or length(trim(coalesce(new.description, ''))) < 10
      or cardinality(coalesce(new.ingredients, '{}'::text[])) = 0
      or cardinality(coalesce(new.steps, '{}'::text[])) = 0
      or coalesce(new.prep_minutes, 0) < 1
      or coalesce(new.servings, 0) < 1
      or new.moderation_status <> 'approved'
      or new.rights_status not in ('cleared', 'legacy_transition')
      or (new.rights_status = 'legacy_transition' and new.legacy_expires_at is null)
      or nullif(trim(coalesce(new.image_url, '')), '') is null then
      raise exception 'recipe does not meet publication requirements';
    end if;

    if new.rights_status = 'cleared' and new.parent_recipe_id is null and exists (
      with new_tokens as (
        select distinct token
        from unnest(new.ingredients) ingredient,
          regexp_split_to_table(lower(public.temai_unaccent(ingredient)), '[^[:alnum:]]+') token
        where length(token) >= 3
      ),
      existing_tokens as (
        select r.id, token
        from public.recipes_br r,
          unnest(r.ingredients) ingredient,
          regexp_split_to_table(lower(public.temai_unaccent(ingredient)), '[^[:alnum:]]+') token
        where r.id <> new.id
          and r.is_published = true
          and r.rights_status = 'cleared'
          and r.parent_recipe_id is null
          and length(token) >= 3
        group by r.id, token
      ),
      scores as (
        select
          e.id,
          count(*) filter (where n.token is not null)::numeric /
            nullif((select count(*) from new_tokens) + count(*) - count(*) filter (where n.token is not null), 0)
            as similarity
        from existing_tokens e
        left join new_tokens n on n.token = e.token
        group by e.id
      )
      select 1 from scores where similarity >= 0.85
    ) then
      raise exception 'recipe ingredients are too similar to an existing cleared recipe; link a parent variant';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists recipes_br_publication_guard on public.recipes_br;
create trigger recipes_br_publication_guard
before insert or update on public.recipes_br
for each row execute function public.enforce_recipe_publication_requirements();

create table if not exists public.recipe_replacements (
  legacy_recipe_id uuid primary key references public.recipes_br(id) on delete cascade,
  replacement_recipe_id uuid not null references public.recipes_br(id) on delete restrict,
  reason text not null default 'catalog_transition',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint recipe_replacements_not_self check (legacy_recipe_id <> replacement_recipe_id)
);

alter table public.recipe_replacements enable row level security;

drop policy if exists "recipe_replacements public read" on public.recipe_replacements;
create policy "recipe_replacements public read"
on public.recipe_replacements for select using (true);

drop policy if exists "recipe_replacements service role access" on public.recipe_replacements;
create policy "recipe_replacements service role access"
on public.recipe_replacements for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');

create table if not exists public.recipe_import_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'uploading',
  source_type text not null default 'uploaded_video',
  storage_path text not null,
  original_filename text not null,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 26214400),
  rights_confirmed_at timestamptz not null,
  transcript text,
  draft jsonb,
  estimated_fields text[] not null default '{}',
  confidence numeric(4,3),
  review_confirmed_at timestamptz,
  saved_recipe_id uuid references public.user_recipes(id) on delete set null,
  usage_event_id uuid references public.ai_usage_events(id) on delete set null,
  error_message text,
  retry_until timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint recipe_import_jobs_status_check check (
    status in ('uploading', 'uploaded', 'processing', 'review', 'saved', 'failed', 'deleted')
  ),
  constraint recipe_import_jobs_source_check check (source_type = 'uploaded_video'),
  constraint recipe_import_jobs_mime_check check (
    mime_type in (
      'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav',
      'audio/webm', 'video/mp4', 'video/mpeg', 'video/webm'
    )
  )
);

create index if not exists recipe_import_jobs_user_created_idx
on public.recipe_import_jobs(user_id, created_at desc);

create index if not exists recipe_import_jobs_cleanup_idx
on public.recipe_import_jobs(status, retry_until, expires_at);

drop trigger if exists recipe_import_jobs_set_updated_at on public.recipe_import_jobs;
create trigger recipe_import_jobs_set_updated_at
before update on public.recipe_import_jobs
for each row execute function public.set_updated_at();

alter table public.recipe_import_jobs enable row level security;

drop policy if exists "recipe_import_jobs own read" on public.recipe_import_jobs;
create policy "recipe_import_jobs own read"
on public.recipe_import_jobs for select using (auth.uid() = user_id);

drop policy if exists "recipe_import_jobs service role access" on public.recipe_import_jobs;
create policy "recipe_import_jobs service role access"
on public.recipe_import_jobs for all
using (auth.role() = 'service_role')
with check (auth.role() = 'service_role');

alter table public.user_recipes
  add column if not exists category text,
  add column if not exists image_kind text not null default 'placeholder',
  add column if not exists image_label text not null default 'Imagem ilustrativa',
  add column if not exists rights_confirmed_at timestamptz,
  add column if not exists import_job_id uuid references public.recipe_import_jobs(id) on delete set null;

alter table public.user_recipes drop constraint if exists user_recipes_source_type_check;
alter table public.user_recipes add constraint user_recipes_source_type_check
check (source_type in ('manual', 'ai', 'video_import'));

alter table public.ai_usage_events drop constraint if exists ai_usage_events_bucket_check;
alter table public.ai_usage_events add constraint ai_usage_events_bucket_check
check (bucket in ('recipe_ai', 'support_ai', 'social_import'));

alter table public.ai_usage_events drop constraint if exists ai_usage_events_feature_check;
alter table public.ai_usage_events add constraint ai_usage_events_feature_check
check (feature in ('suggestions', 'recipe', 'author_recipe', 'support_agent', 'social_import'));

create or replace function public.consume_ai_usage_event(
  p_user_id uuid,
  p_bucket text,
  p_feature text,
  p_input_mode text,
  p_limit integer,
  p_window_start timestamptz
)
returns table (allowed boolean, used integer, remaining integer, event_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
  v_event_id uuid;
begin
  if p_user_id is null then raise exception 'user id is required'; end if;
  if p_bucket not in ('recipe_ai', 'support_ai', 'social_import') then raise exception 'invalid ai usage bucket'; end if;
  if p_feature not in ('suggestions', 'recipe', 'author_recipe', 'support_agent', 'social_import') then raise exception 'invalid ai usage feature'; end if;
  if p_input_mode not in ('text', 'audio', 'photo', 'none') then raise exception 'invalid ai usage input mode'; end if;
  if p_limit < -1 then raise exception 'invalid ai usage limit'; end if;

  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text || ':' || p_bucket, 0));
  select count(*)::integer into v_used
  from public.ai_usage_events
  where user_id = p_user_id and bucket = p_bucket and created_at >= p_window_start;

  if p_limit >= 0 and v_used >= p_limit then
    return query select false, v_used, 0, null::uuid;
    return;
  end if;

  insert into public.ai_usage_events (user_id, bucket, feature, input_mode)
  values (p_user_id, p_bucket, p_feature, p_input_mode)
  returning id into v_event_id;

  return query select true, v_used + 1,
    case when p_limit < 0 then -1 else greatest(p_limit - v_used - 1, 0) end,
    v_event_id;
end;
$$;

revoke all on function public.consume_ai_usage_event(uuid, text, text, text, integer, timestamptz)
from public, anon, authenticated;
grant execute on function public.consume_ai_usage_event(uuid, text, text, text, integer, timestamptz)
to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('recipe-images', 'recipe-images', true, 5242880, array['image/webp', 'image/png', 'image/jpeg']),
  (
    'recipe-imports', 'recipe-imports', false, 26214400,
    array[
      'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav',
      'audio/webm', 'video/mp4', 'video/mpeg', 'video/webm'
    ]
  )
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "recipe images public read" on storage.objects;
create policy "recipe images public read"
on storage.objects for select
using (bucket_id = 'recipe-images');

drop policy if exists "recipe images backend write" on storage.objects;
create policy "recipe images backend write"
on storage.objects for all
using (bucket_id = 'recipe-images' and auth.role() = 'service_role')
with check (bucket_id = 'recipe-images' and auth.role() = 'service_role');

drop policy if exists "recipe imports own read" on storage.objects;
create policy "recipe imports own read"
on storage.objects for select
using (
  bucket_id = 'recipe-imports'
  and auth.uid()::text = (storage.foldername(name))[1]
);

drop policy if exists "recipe imports own upload" on storage.objects;
create policy "recipe imports own upload"
on storage.objects for insert
with check (
  bucket_id = 'recipe-imports'
  and auth.uid()::text = (storage.foldername(name))[1]
);

drop policy if exists "recipe imports backend access" on storage.objects;
create policy "recipe imports backend access"
on storage.objects for all
using (bucket_id = 'recipe-imports' and auth.role() = 'service_role')
with check (bucket_id = 'recipe-imports' and auth.role() = 'service_role');

create or replace function public.expire_legacy_recipes_and_imports()
returns table (recipes_blocked integer, jobs_expired integer)
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_recipes integer := 0;
  v_jobs integer := 0;
begin
  update public.recipes_br
  set is_published = false, rights_status = 'blocked'
  where rights_status = 'legacy_transition' and legacy_expires_at <= now();
  get diagnostics v_recipes = row_count;

  update public.recipe_import_jobs
  set status = 'deleted', transcript = null, draft = null, error_message = null
  where status <> 'saved'
    and (expires_at <= now() or (status = 'failed' and retry_until <= now()));
  get diagnostics v_jobs = row_count;

  return query select v_recipes, v_jobs;
end;
$$;

revoke all on function public.expire_legacy_recipes_and_imports() from public, anon, authenticated;
grant execute on function public.expire_legacy_recipes_and_imports() to service_role;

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
      r.id, r.slug, r.title, r.description, r.category, r.ingredients, r.steps,
      r.prep_minutes, r.servings, r.image_url, r.source_name, r.source_url,
      r.attribution, r.image_kind, r.image_label, r.created_at,
      case when sq.tsq is null then 0::real else ts_rank_cd(r.search_vector, sq.tsq) end as search_rank,
      hashtextextended((select seed from safe_params) || ':' || r.slug, 0) as stable_rank
    from public.recipes_br r
    cross join safe_params sp
    cross join search_query sq
    where r.is_published = true
      and r.moderation_status = 'approved'
      and (
        r.rights_status = 'cleared'
        or (p_include_legacy and r.rights_status = 'legacy_transition' and r.legacy_expires_at > now())
      )
      and (sp.category is null or sp.category = 'todas' or r.category = sp.category)
      and (sq.tsq is null or r.search_vector @@ sq.tsq)
      and (
        sp.category is distinct from 'veggie'
        or public.temai_unaccent(lower(r.title || ' ' || r.description || ' ' || array_to_string(r.ingredients, ' ')))
          !~ '(carne bovina|carne suina|frango|peixe|camarao|atum|salmao|bacalhau|linguica|presunto|bacon|chicken|beef|pork|fish|shrimp|tuna|salmon|ham|sausage|meat|seafood)'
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
    ranked.id, ranked.slug, ranked.title, ranked.description, ranked.category,
    ranked.ingredients, ranked.steps, ranked.prep_minutes, ranked.servings,
    ranked.image_url, ranked.source_name, ranked.source_url, ranked.attribution,
    ranked.image_kind, ranked.image_label, ranked.created_at, ranked.total_count
  from ranked;
$$;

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
  select
    r.id, r.slug, r.title, r.description, r.category, r.ingredients, r.steps,
    r.prep_minutes, r.servings, r.image_url, r.source_name, r.source_url,
    r.attribution, r.image_kind, r.image_label, r.created_at,
    coalesce(m.rating_average, 0)::numeric,
    coalesce(m.rating_count, 0)::bigint,
    coalesce(m.view_count, 0)::bigint
  from public.recipes_br r
  left join public.recipe_popularity_metrics m on m.recipe_id = r.id
  where r.is_published = true
    and r.moderation_status = 'approved'
    and (
      r.rights_status = 'cleared'
      or (p_include_legacy and r.rights_status = 'legacy_transition' and r.legacy_expires_at > now())
    )
  order by
    coalesce(m.view_count, 0) desc,
    coalesce(m.rating_average, 0) desc,
    coalesce(m.rating_count, 0) desc,
    r.created_at desc
  limit greatest(4, least(20, coalesce(p_limit, 8)));
$$;

revoke all on function public.search_recipes_br_v2(text, text, int, int, text, boolean) from public;
revoke all on function public.get_popular_recipes_br_v2(int, boolean) from public;
grant execute on function public.search_recipes_br_v2(text, text, int, int, text, boolean)
to anon, authenticated, service_role;
grant execute on function public.get_popular_recipes_br_v2(int, boolean)
to anon, authenticated, service_role;
