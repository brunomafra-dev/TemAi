alter table public.recipe_import_jobs
  add column if not exists shared_title text,
  add column if not exists shared_text text;

alter table public.recipe_import_jobs
  drop constraint if exists recipe_import_jobs_shared_context_check;

alter table public.recipe_import_jobs
  add constraint recipe_import_jobs_shared_context_check
    check (
      (shared_title is null or char_length(shared_title) <= 300)
      and (shared_text is null or char_length(shared_text) <= 12000)
      and (
        source_type = 'shared_link'
        or (shared_title is null and shared_text is null)
      )
    );
