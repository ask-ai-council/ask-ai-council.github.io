-- Every person uses their own AI accounts: admins, invitations, personal connections and a usage log.
-- API keys live encrypted in Supabase Vault and only the server role can read them.

create table public.ac_admins (user_id uuid primary key references auth.users(id) on delete cascade);
insert into public.ac_admins
  select id from auth.users where email_confirmed_at is not null order by created_at, id limit 1;
create table public.ac_invites (
  email text primary key check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 254),
  created_at timestamptz not null default now()
);
alter table public.ac_admins enable row level security;
alter table public.ac_invites enable row level security;

create or replace function public.ac_is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.ac_admins a where a.user_id = auth.uid()) $$;

create function public.ac_allowed() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.ac_admins a where a.user_id = auth.uid())
  or exists (select 1 from auth.users u join public.ac_invites i on i.email = lower(u.email)
             where u.id = auth.uid() and u.email_confirmed_at is not null) $$;

create function public.ac_me() returns json
language sql stable security definer set search_path = ''
as $$ select json_build_object('id', auth.uid(), 'admin', public.ac_is_owner(), 'allowed', public.ac_allowed()) $$;

create policy "admins manage invitations" on public.ac_invites for all to authenticated
  using ((select public.ac_is_owner())) with check ((select public.ac_is_owner()));

create policy "invited people only" on public.ac_conversations as restrictive for insert to authenticated with check ((select public.ac_allowed()));
create policy "invited people only" on public.ac_settings as restrictive for insert to authenticated with check ((select public.ac_allowed()));
create policy "invited people only" on storage.objects as restrictive for insert to authenticated with check (bucket_id <> 'council' or (select public.ac_allowed()));

create table public.ac_connections (
  user_id uuid not null references auth.users(id) on delete cascade,
  service text not null check (service in ('openrouter','gemini','groq','nvidia','openai','anthropic')),
  how text not null check (how in ('oauth','key')),
  secret_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, service)
);
alter table public.ac_connections enable row level security;
create policy "own connections" on public.ac_connections for select to authenticated using (user_id = (select auth.uid()));

create table public.ac_oauth (
  state text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  verifier text not null,
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index ac_oauth_user on public.ac_oauth (user_id);
alter table public.ac_oauth enable row level security;

create table public.ac_usage (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  member text not null,
  model text not null,
  own boolean not null,
  ok boolean not null,
  code text,
  ms integer not null,
  tokens integer,
  retry_at timestamptz,
  created_at timestamptz not null default now()
);
create index ac_usage_user on public.ac_usage (user_id, created_at desc);
create index ac_usage_time on public.ac_usage (created_at desc);
alter table public.ac_usage enable row level security;
create policy "own usage" on public.ac_usage for select to authenticated using (user_id = (select auth.uid()));

create function public.ac_context(p_user uuid) returns json
language sql stable security definer set search_path = ''
as $$ select json_build_object(
  'keys', (select coalesce(json_object_agg(c.service, s.decrypted_secret), '{}'::json)
           from public.ac_connections c join vault.decrypted_secrets s on s.id = c.secret_id where c.user_id = p_user),
  'recent', (select count(*) from public.ac_usage u where u.user_id = p_user and u.created_at > now() - interval '1 minute'),
  'health', (select coalesce(json_agg(h), '[]'::json) from (
     select u.member,
       (array_agg(u.retry_at order by u.id desc) filter (where u.user_id = p_user))[1] as retry_at,
       (avg(u.ms) filter (where u.ok))::int as ms,
       (count(*) filter (where not u.ok and u.created_at > now() - interval '10 minutes' and (u.user_id = p_user or u.code in ('down','slow','busy'))))::int as fails
     from public.ac_usage u where u.created_at > now() - interval '2 days' group by u.member) h)) $$;

create function public.ac_connect(p_user uuid, p_service text, p_how text, p_secret text) returns void
language plpgsql security definer set search_path = ''
as $$
declare old uuid;
begin
  select secret_id into old from public.ac_connections where user_id = p_user and service = p_service;
  insert into public.ac_connections (user_id, service, how, secret_id)
    values (p_user, p_service, p_how, vault.create_secret(p_secret, 'ac:' || p_user || ':' || p_service || ':' || gen_random_uuid()))
    on conflict (user_id, service) do update set how = excluded.how, secret_id = excluded.secret_id, created_at = now();
  if old is not null then delete from vault.secrets where id = old; end if;
  update public.ac_usage set retry_at = null where user_id = p_user and retry_at > now();
end $$;

create function public.ac_disconnect(p_user uuid, p_service text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.ac_connections where user_id = p_user and service = p_service; -- the trigger below erases the key
end $$;

create function public.ac_oauth_take(p_user uuid, p_state text) returns text
language plpgsql security definer set search_path = ''
as $$
declare v text;
begin
  delete from public.ac_oauth where state = p_state and user_id = p_user and expires_at > now() returning verifier into v;
  delete from public.ac_oauth where expires_at < now();
  return v;
end $$;

create function public.ac_forget_secret() returns trigger
language plpgsql security definer set search_path = ''
as $$ begin delete from vault.secrets where id = old.secret_id; return old; end $$;
create trigger ac_connections_forget after delete on public.ac_connections for each row execute function public.ac_forget_secret();

revoke all on public.ac_admins, public.ac_invites, public.ac_connections, public.ac_oauth, public.ac_usage from anon, authenticated;
grant select, insert, delete on public.ac_invites to authenticated;
grant select on public.ac_connections, public.ac_usage to authenticated;
grant select, insert, update, delete on public.ac_oauth, public.ac_usage, public.ac_connections, public.ac_invites, public.ac_admins to service_role;
revoke truncate, references, trigger on public.ac_conversations, public.ac_runs, public.ac_turns, public.ac_settings from authenticated;

revoke all on function public.ac_allowed(), public.ac_me(), public.ac_context(uuid), public.ac_connect(uuid, text, text, text), public.ac_disconnect(uuid, text), public.ac_oauth_take(uuid, text), public.ac_forget_secret() from public, anon, authenticated;
grant execute on function public.ac_allowed(), public.ac_me() to authenticated;
grant execute on function public.ac_context(uuid), public.ac_connect(uuid, text, text, text), public.ac_disconnect(uuid, text), public.ac_oauth_take(uuid, text) to service_role;

alter table public.ac_runs drop constraint ac_runs_mode_check;
alter table public.ac_runs add constraint ac_runs_mode_check check (mode in ('auto','team','debate','teamwork'));
alter table public.ac_runs alter column members set default '{}';
alter table public.ac_runs alter column judge drop not null;
alter table public.ac_runs drop constraint ac_runs_members_check;
alter table public.ac_runs add constraint ac_runs_members_check check (
  cardinality(members) <= 6 and array_to_string(members, ' ') ~ '^[a-z0-9:._/ -]*$'
  and cardinality(members) >= case when mode = 'auto' then 0 when kind = 'answer' then 2 else 1 end);
alter table public.ac_runs drop constraint ac_runs_judge_check;
alter table public.ac_runs add constraint ac_runs_judge_check check (judge ~ '^[a-z0-9][a-z0-9:._/-]{1,110}$');
alter table public.ac_turns drop constraint ac_turns_member_check;
alter table public.ac_turns add constraint ac_turns_member_check check (member ~ '^[a-z0-9][a-z0-9:._/-]{1,110}$');
alter table public.ac_turns drop constraint ac_turns_phase_check;
alter table public.ac_turns add constraint ac_turns_phase_check check (phase in ('answer','challenge','reply','work','exchange'));
