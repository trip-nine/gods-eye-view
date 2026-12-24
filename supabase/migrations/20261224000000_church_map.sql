-- Church map: church records, admin allowlist and per-area totals.
--
-- The public map never reads `churches`. It loads static files and adds
-- `area_totals`, which holds counts only: no names, addresses or places.

create table public.church_admins (
  email text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

create table public.churches (
  id bigint generated always as identity primary key,
  -- Location Grid id of the area the record counts toward, set once on save.
  area_id integer not null check (area_id between 100000000 and 100999999),
  -- Churches this row stands for. Negative rows correct an overcount.
  count integer not null default 1
    check (count <> 0 and count between -100000 and 100000),
  name text check (length(name) <= 300),
  address text check (length(address) <= 500),
  denomination text check (length(denomination) <= 200),
  website text check (length(website) <= 500),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  place_id text unique,
  note text check (length(note) <= 1000),
  source text not null default 'admin',
  -- Already counted in the published areas.json, so not added again.
  in_snapshot boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  removed_at timestamptz,
  check ((lat is null) = (lng is null))
);
create index churches_area_idx on public.churches (area_id)
  where removed_at is null;
create index churches_recent_idx on public.churches (created_at desc)
  where source = 'admin';

create table public.area_totals (
  area_id integer primary key,
  added bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- Totals follow every write, one update per area per statement, so a bulk
-- import costs one pass and a quick add costs one row.
create function public.church_totals_apply() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.area_totals as t (area_id, added)
    select area_id, sum(count) from new_rows
    where removed_at is null and not in_snapshot
    group by area_id order by area_id
    on conflict (area_id) do update
      set added = t.added + excluded.added, updated_at = now();
  elsif tg_op = 'DELETE' then
    insert into public.area_totals as t (area_id, added)
    select area_id, -sum(count) from old_rows
    where removed_at is null and not in_snapshot
    group by area_id order by area_id
    on conflict (area_id) do update
      set added = t.added + excluded.added, updated_at = now();
  else
    insert into public.area_totals as t (area_id, added)
    select area_id, sum(n) from (
      select area_id, count as n from new_rows
        where removed_at is null and not in_snapshot
      union all
      select area_id, -count from old_rows
        where removed_at is null and not in_snapshot
    ) changes
    group by area_id having sum(n) <> 0 order by area_id
    on conflict (area_id) do update
      set added = t.added + excluded.added, updated_at = now();
  end if;
  return null;
end $$;

create trigger churches_totals_insert after insert on public.churches
  referencing new table as new_rows
  for each statement execute function public.church_totals_apply();
create trigger churches_totals_update after update on public.churches
  referencing old table as old_rows new table as new_rows
  for each statement execute function public.church_totals_apply();
create trigger churches_totals_delete after delete on public.churches
  referencing old table as old_rows
  for each statement execute function public.church_totals_apply();

-- An admin is a signed-in user whose confirmed email is on the allowlist.
create function public.is_church_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u
    join public.church_admins a on a.email = lower(u.email)
    where u.id = (select auth.uid()) and u.email_confirmed_at is not null
  );
$$;

alter table public.church_admins enable row level security;
alter table public.churches enable row level security;
alter table public.area_totals enable row level security;

create policy "anyone reads area totals" on public.area_totals
  for select to anon, authenticated using (true);
create policy "admins read churches" on public.churches
  for select to authenticated using ((select public.is_church_admin()));
create policy "admins add churches" on public.churches
  for insert to authenticated
  with check (
    (select public.is_church_admin())
    and created_by = (select auth.uid()) and source = 'admin'
    and not in_snapshot
  );
create policy "admins change admin rows" on public.churches
  for update to authenticated
  using ((select public.is_church_admin()) and source = 'admin')
  with check (
    (select public.is_church_admin()) and source = 'admin' and not in_snapshot
  );

revoke all on public.church_admins, public.churches, public.area_totals
  from anon, authenticated;
grant select on public.area_totals to anon, authenticated;
grant select, insert, update on public.churches to authenticated;
revoke all on function public.church_totals_apply() from public, anon, authenticated;
revoke all on function public.is_church_admin() from public, anon;
grant execute on function public.is_church_admin() to authenticated;
