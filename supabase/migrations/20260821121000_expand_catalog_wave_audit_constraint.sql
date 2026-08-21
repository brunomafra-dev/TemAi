alter table public.recipe_catalog_waves
  drop constraint if exists recipe_catalog_waves_wave_check;

alter table public.recipe_catalog_waves
  add constraint recipe_catalog_waves_wave_check
  check (wave in (25, 100, 125, 150, 175, 200, 225, 250));
