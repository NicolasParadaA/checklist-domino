begin;

create table public.app_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'worker'))
);

alter table public.app_profiles enable row level security;
revoke all on table public.app_profiles from public, anon, authenticated;
grant select on table public.app_profiles to authenticated;

create policy "Read own app profile"
  on public.app_profiles for select to authenticated
  using ((select auth.uid()) = user_id);

commit;
