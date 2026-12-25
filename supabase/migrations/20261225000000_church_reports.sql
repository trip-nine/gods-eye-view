-- "Report a church" on the public map. A visitor can only hand a report in,
-- through the function below; reading and deciding stay with admins. A report
-- changes no count until an admin adds it.
create table public.church_reports (
  id bigint generated always as identity primary key,
  area_id integer not null check (area_id between 100000000 and 100999999),
  count integer not null default 1 check (count between 1 and 1000),
  name text check (length(name) <= 200),
  note text check (length(note) <= 500),
  status text not null default 'new'
    check (status in ('new', 'added', 'dismissed')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
create index church_reports_created_idx on public.church_reports (created_at desc);

alter table public.church_reports enable row level security;
revoke all on public.church_reports from anon, authenticated;
grant select, update (status, reviewed_at) on public.church_reports
  to authenticated;
create policy "Admins read reports" on public.church_reports
  for select to authenticated using ((select public.is_church_admin()));
create policy "Admins decide reports" on public.church_reports
  for update to authenticated using ((select public.is_church_admin()))
  with check ((select public.is_church_admin()));

-- The only way in. It answers nothing back, and stops taking reports when far
-- more arrive than people would send, so a script cannot fill the database.
create function public.report_church(
  p_area_id integer, p_count integer, p_name text, p_note text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.church_reports
      where created_at > now() - interval '1 minute') >= 20
    or (select count(*) from public.church_reports
        where created_at > now() - interval '1 day') >= 1000
  then
    raise exception 'Too many reports right now. Please try again later.';
  end if;
  insert into public.church_reports (area_id, count, name, note)
  values (p_area_id, p_count, nullif(trim(p_name), ''), nullif(trim(p_note), ''));
end $$;
revoke all on function public.report_church(integer, integer, text, text)
  from public;
grant execute on function public.report_church(integer, integer, text, text)
  to anon, authenticated;
