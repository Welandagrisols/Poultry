begin;
create table public.poultry_credit_payments (
  buyer_name text not null, paid_date date not null, amount_kes numeric not null check (amount_kes > 0),
  payment_method text not null check (payment_method in ('cash','mpesa')), payment_reference text);
create table public.poultry_bird_sales (
  sale_date date not null, birds int not null check (birds > 0), amount_kes numeric not null check (amount_kes >= 0), buyer_name text);
do $$ declare r record; boss text := $q$'admin','owner','manager'$q$; begin
  for r in select * from (values
    ('credit_payments', $q$,'seller','cashier','storekeeper'$q$, $q$,'cashier'$q$),
    ('bird_sales', '', '')) as v(t, w, rd) loop
    execute format($f$
      alter table public.poultry_%1$s
        add column id text primary key default gen_random_uuid()::text,
        add column farm_id text not null references public.farms(id),
        add column logged_by uuid, add column logged_at timestamptz,
        add column device_id text, add column device_time timestamptz;
      create trigger stamp before insert or update on public.poultry_%1$s for each row execute function public.poultry_stamp();
      create trigger audit after update on public.poultry_%1$s for each row execute function public.poultry_audit();
      alter table public.poultry_%1$s enable row level security;
      create policy read on public.poultry_%1$s for select to authenticated using (
        get_farm_role(farm_id) in (%2$s %4$s) or (logged_by = auth.uid() and get_farm_role(farm_id) <> 'none'));
      create policy add on public.poultry_%1$s for insert to authenticated with check (get_farm_role(farm_id) in (%2$s %3$s));
      create policy edit on public.poultry_%1$s for update to authenticated
        using (get_farm_role(farm_id) in (%2$s)) with check (get_farm_role(farm_id) in (%2$s));
    $f$, r.t, boss, r.w, r.rd);
  end loop;
end $$;
commit;
