alter table public.recipe_import_jobs
  add column if not exists source_url text,
  add column if not exists source_platform text;

alter table public.recipe_import_jobs
  alter column storage_path drop not null,
  alter column original_filename drop not null,
  alter column mime_type drop not null,
  alter column file_size drop not null;

alter table public.recipe_import_jobs
  drop constraint if exists recipe_import_jobs_source_check,
  drop constraint if exists recipe_import_jobs_mime_check,
  drop constraint if exists recipe_import_jobs_source_platform_check,
  drop constraint if exists recipe_import_jobs_input_check;

alter table public.recipe_import_jobs
  add constraint recipe_import_jobs_source_check
    check (source_type in ('uploaded_video', 'shared_link')),
  add constraint recipe_import_jobs_mime_check
    check (
      mime_type is null or mime_type in (
        'audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/wav', 'audio/x-wav',
        'audio/webm', 'video/mp4', 'video/mpeg', 'video/webm'
      )
    ),
  add constraint recipe_import_jobs_source_platform_check
    check (source_platform is null or source_platform in ('youtube', 'instagram', 'tiktok', 'facebook', 'x')),
  add constraint recipe_import_jobs_input_check
    check (
      (
        source_type = 'uploaded_video'
        and storage_path is not null
        and original_filename is not null
        and mime_type is not null
        and file_size is not null
        and source_url is null
      )
      or
      (
        source_type = 'shared_link'
        and source_url is not null
        and source_url ~ '^https://'
        and source_platform is not null
        and storage_path is null
        and original_filename is null
        and mime_type is null
        and file_size is null
      )
    );

create index if not exists recipe_import_jobs_source_url_idx
on public.recipe_import_jobs(user_id, source_url)
where source_type = 'shared_link';
