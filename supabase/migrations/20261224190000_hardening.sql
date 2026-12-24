-- Security review of 24 December 2026. Nothing is deleted or changed in existing rows.

-- Someone whose invitation was removed can still read what is theirs, but cannot add to it.
create policy "invited people only" on public.ac_runs as restrictive for insert to authenticated with check ((select public.ac_allowed()));
create policy "invited people only" on public.ac_turns as restrictive for insert to authenticated with check ((select public.ac_allowed()));

-- One account cannot fill the database.
alter table public.ac_settings add constraint ac_settings_size check (octet_length(data::text) <= 100000);
alter table public.ac_runs add constraint ac_runs_size check (octet_length(coalesce(output, '{}')::text) <= 2000000 and octet_length(coalesce(verdict, '{}')::text) <= 2000000 and octet_length(coalesce(plan, '{}')::text) <= 200000 and octet_length(models::text) <= 20000);
alter table public.ac_turns add constraint ac_turns_size check (octet_length(content::text) <= 2000000);

-- The tables of the first version: kept, but only for invited people, and without rights that pass by the row rules.
do $$
declare t text;
begin
  foreach t in array array['council_conversations', 'council_messages'] loop
    if to_regclass('public.' || t) is not null then
      execute format('revoke truncate, references, trigger on public.%I from authenticated', t);
      execute format('create policy "invited people only" on public.%I as restrictive for insert to authenticated with check ((select public.ac_allowed()))', t);
    end if;
  end loop;
end $$;
