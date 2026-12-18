-- Agrisols Layer Manager: poultry add-on for the Farm Diary database.
-- Adds poultry_ tables. The only change to an existing object is one new staff role.
begin;

do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid='public.farm_memberships'::regclass
    and contype='c' and pg_get_constraintdef(oid) like '%role%' loop
    execute format('alter table public.farm_memberships drop constraint %I', c);
  end loop;
end $$;
alter table public.farm_memberships add constraint farm_memberships_role_check
  check (role in ('manager','seller','storekeeper','cashier','attendant'));

create table public.poultry_houses (
  name text not null, breed text, supplier_name text,
  placement_date date not null, placement_age_days int not null check (placement_age_days >= 0),
  birds_paid int not null check (birds_paid >= 0), bonus_birds int not null default 0 check (bonus_birds >= 0),
  is_active boolean not null default true);

create table public.poultry_egg_logs (
  house_id text not null, log_date date not null,
  full_trays int not null check (full_trays >= 0),
  loose_eggs int not null default 0 check (loose_eggs between 0 and 29),
  cracked_eggs int not null default 0 check (cracked_eggs >= 0));

create table public.poultry_store_receipts (
  house_id text not null, log_date date not null,
  trays_received int not null check (trays_received >= 0));

create table public.poultry_sales (
  receipt_no text not null, sale_date date not null, buyer_name text,
  trays int not null check (trays > 0), unit_price_kes numeric not null check (unit_price_kes >= 0),
  total_kes numeric generated always as (trays * unit_price_kes) stored,
  payment_method text not null check (payment_method in ('cash','mpesa','credit')),
  payment_reference text, status text not null default 'valid' check (status in ('valid','void')));

create table public.poultry_feed_ledger (
  entry_date date not null, feed_type text not null check (feed_type in ('chick_mash','growers_mash','layers_mash')),
  entry_type text not null check (entry_type in ('opening','purchase','count')),
  bags numeric not null check (bags >= 0), cost_kes numeric check (cost_kes >= 0),
  feed_source_type text not null default 'purchased_commercial'
    check (feed_source_type in ('purchased_commercial','farm_formulated')),
  formulation_batch_id text);

create table public.poultry_feed_issues (
  house_id text not null, log_date date not null,
  feed_type text not null check (feed_type in ('chick_mash','growers_mash','layers_mash')),
  bags numeric not null check (bags > 0));

create table public.poultry_mortality (
  house_id text not null, log_date date not null,
  deaths int not null default 0 check (deaths >= 0), culls int not null default 0 check (culls >= 0),
  cause text not null check (cause in ('chill_heat','prolapse','disease','predator','cull','other')),
  photo_path text);

create table public.poultry_vaccinations (
  house_id text not null, vaccine text not null, due_date date not null,
  done_on date, lot_number text, route text, withdrawal_days int);

create table public.poultry_daily_checks (
  house_id text not null, log_date date not null, all_normal boolean not null default true,
  lighting_hours numeric check (lighting_hours between 0 and 24), notes text);

create table public.poultry_weights (
  house_id text not null, log_date date not null, sample_size int not null check (sample_size > 0),
  average_weight_g numeric not null, uniformity_pct numeric, target_weight_g numeric);

create table public.poultry_expenses (
  house_id text, expense_date date not null,
  category text not null check (category in ('vaccines_meds','litter','heating_power','labour','repairs_misc')),
  amount_kes numeric not null check (amount_kes >= 0), notes text);

create table public.poultry_audit_log (
  id bigint generated always as identity primary key, farm_id text not null, table_name text not null,
  row_id text not null, old_row jsonb, new_row jsonb, changed_by uuid, changed_at timestamptz not null default now());

create function public.poultry_stamp() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.logged_by := auth.uid(); new.logged_at := now();
  else new.id := old.id; new.farm_id := old.farm_id;
       new.logged_by := old.logged_by; new.logged_at := old.logged_at;
  end if;
  return new;
end $$;

create function public.poultry_audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into poultry_audit_log (farm_id, table_name, row_id, old_row, new_row, changed_by)
  values (old.farm_id, tg_table_name, old.id, to_jsonb(old), to_jsonb(new), auth.uid());
  return new;
end $$;

-- shared columns, triggers and access rules
do $$
declare r record; boss text := $q$'admin','owner','manager'$q$;
begin
  for r in select * from (values
    -- table, extra roles that may add, extra roles that may read all
    ('houses',         '', $q$,'attendant','storekeeper','seller','cashier'$q$),
    ('egg_logs',       $q$,'attendant'$q$, ''),
    ('store_receipts', $q$,'storekeeper'$q$, $q$,'storekeeper'$q$),
    ('sales',          $q$,'seller','cashier','storekeeper'$q$, $q$,'cashier'$q$),
    ('feed_ledger',    $q$,'storekeeper'$q$, $q$,'storekeeper'$q$),
    ('feed_issues',    $q$,'storekeeper'$q$, $q$,'storekeeper','attendant'$q$),
    ('mortality',      $q$,'attendant'$q$, $q$,'attendant'$q$),
    ('vaccinations',   '', $q$,'attendant'$q$),
    ('daily_checks',   $q$,'attendant'$q$, $q$,'attendant'$q$),
    ('weights',        $q$,'attendant'$q$, $q$,'attendant'$q$),
    ('expenses',       '', '')
  ) as v(t, w, rd) loop
    execute format($f$
      alter table public.poultry_%1$s
        add column id text primary key default gen_random_uuid()::text,
        add column farm_id text not null references public.farms(id),
        add column logged_by uuid, add column logged_at timestamptz,
        add column device_id text, add column device_time timestamptz;
      create trigger stamp before insert or update on public.poultry_%1$s
        for each row execute function public.poultry_stamp();
      create trigger audit after update on public.poultry_%1$s
        for each row execute function public.poultry_audit();
      alter table public.poultry_%1$s enable row level security;
      create policy read on public.poultry_%1$s for select to authenticated using (
        get_farm_role(farm_id) in (%2$s %4$s)
        or (logged_by = auth.uid() and get_farm_role(farm_id) <> 'none'));
      create policy add on public.poultry_%1$s for insert to authenticated
        with check (get_farm_role(farm_id) in (%2$s %3$s));
      create policy edit on public.poultry_%1$s for update to authenticated
        using (get_farm_role(farm_id) in (%2$s)) with check (get_farm_role(farm_id) in (%2$s));
    $f$, r.t, boss, r.w, r.rd);
  end loop;
end $$;

-- a house must belong to the same farm as the record
alter table public.poultry_houses add unique (farm_id, id);
do $$ declare t text; begin
  foreach t in array array['egg_logs','store_receipts','feed_issues','mortality','vaccinations','daily_checks','weights','expenses'] loop
    execute format('alter table public.poultry_%s add foreign key (farm_id, house_id) references public.poultry_houses(farm_id, id)', t);
  end loop;
end $$;
alter table public.poultry_sales add unique (farm_id, receipt_no);

-- attendants may tick a pending vaccine as done, once
create policy mark_done on public.poultry_vaccinations for update to authenticated
  using (get_farm_role(farm_id) = 'attendant' and done_on is null)
  with check (get_farm_role(farm_id) = 'attendant' and done_on is not null);

alter table public.poultry_audit_log enable row level security;
create policy read on public.poultry_audit_log for select to authenticated
  using (get_farm_role(farm_id) in ('admin','owner'));

-- live birds are calculated, so nobody can type over them
create view public.poultry_house_status as
select h.id, h.farm_id, h.name,
  h.placement_age_days + (current_date - h.placement_date) as age_days,
  h.birds_paid + h.bonus_birds - coalesce((select sum(m.deaths + m.culls)
    from public.poultry_mortality m where m.house_id = h.id), 0) as live_birds
from public.poultry_houses h
where public.get_farm_role(h.farm_id) <> 'none';
revoke all on public.poultry_house_status from anon, authenticated;
grant select on public.poultry_house_status to authenticated;

commit;
