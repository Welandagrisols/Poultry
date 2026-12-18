begin;
create table public.poultry_egg_counts (
  id text primary key default gen_random_uuid()::text,
  farm_id text not null references public.farms(id),
  count_date date not null, trays int not null check (trays >= 0),
  logged_by uuid, logged_at timestamptz, device_id text, device_time timestamptz);
create trigger stamp before insert or update on public.poultry_egg_counts for each row execute function public.poultry_stamp();
create trigger audit after update on public.poultry_egg_counts for each row execute function public.poultry_audit();
alter table public.poultry_egg_counts enable row level security;
create policy read on public.poultry_egg_counts for select to authenticated
  using (get_farm_role(farm_id) in ('admin','owner','manager') or (logged_by = auth.uid() and get_farm_role(farm_id) <> 'none'));
create policy add on public.poultry_egg_counts for insert to authenticated
  with check (get_farm_role(farm_id) in ('admin','owner','manager','storekeeper'));
commit;
