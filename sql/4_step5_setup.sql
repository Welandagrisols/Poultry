begin;
create table public.poultry_photos (mortality_id text not null references public.poultry_mortality(id), image text not null check (length(image) < 500000));
create table public.poultry_feed_raw_ingredients (name text not null, stock_kg numeric not null default 0, cost_per_kg numeric, crude_protein_pct numeric, calcium_pct numeric);
create table public.poultry_feed_recipes (name text not null, feed_type text not null, target_cp_pct numeric, target_calcium_pct numeric, mix jsonb not null default '{}');
create table public.poultry_feed_mill_batches (recipe_id text, batch_date date not null, input_kg numeric not null, bagged_output_kg numeric not null, cost_kes numeric);
do $$ declare r record; boss text := $q$'admin','owner','manager'$q$; begin
  for r in select * from (values ('photos', $q$,'attendant'$q$), ('feed_raw_ingredients',''), ('feed_recipes',''), ('feed_mill_batches','')) as v(t,w) loop
    execute format($f$
      alter table public.poultry_%1$s add column id text primary key default gen_random_uuid()::text,
        add column farm_id text not null references public.farms(id), add column logged_by uuid, add column logged_at timestamptz,
        add column device_id text, add column device_time timestamptz;
      create trigger stamp before insert or update on public.poultry_%1$s for each row execute function public.poultry_stamp();
      create trigger audit after update on public.poultry_%1$s for each row execute function public.poultry_audit();
      alter table public.poultry_%1$s enable row level security;
      create policy read on public.poultry_%1$s for select to authenticated using (get_farm_role(farm_id) in (%2$s));
      create policy add on public.poultry_%1$s for insert to authenticated with check (get_farm_role(farm_id) in (%2$s %3$s));
      create policy edit on public.poultry_%1$s for update to authenticated using (get_farm_role(farm_id) in (%2$s)) with check (get_farm_role(farm_id) in (%2$s));
    $f$, r.t, boss, r.w);
  end loop;
end $$;

create function public.poultry_set_staff(p_farm text, p_email text, p_role text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  if coalesce(get_farm_role(p_farm),'none') not in ('admin','owner') then raise exception 'Only the owner can manage staff'; end if;
  select id into u from auth.users where lower(email) = lower(trim(p_email));
  if u is null then raise exception 'No login with that email. Create it in Supabase first.'; end if;
  if p_role = 'remove' then delete from farm_memberships where farm_id = p_farm and user_id = u; return; end if;
  if p_role not in ('manager','seller','storekeeper','cashier','attendant') then raise exception 'Unknown role'; end if;
  insert into farm_memberships (id, farm_id, user_id, role, created_at) values (gen_random_uuid()::text, p_farm, u, p_role, now())
  on conflict (farm_id, user_id) do update set role = excluded.role;
end $$;
create function public.poultry_staff(p_farm text) returns table(email text, role text)
language sql security definer set search_path = public as $$
  select u.email::text, m.role from farm_memberships m join auth.users u on u.id = m.user_id
  where m.farm_id = p_farm and get_farm_role(p_farm) in ('admin','owner') order by 1 $$;
revoke all on function public.poultry_set_staff(text,text,text), public.poultry_staff(text) from public, anon;
grant execute on function public.poultry_set_staff(text,text,text), public.poultry_staff(text) to authenticated;
commit;
