-- Many providers. Adds columns and relaxes checks; deletes nothing.
alter table public.ac_connections drop constraint ac_connections_service_check;
alter table public.ac_connections add constraint ac_connections_service_check check (service ~ '^[a-z][a-z0-9-]{1,30}$');
alter table public.ac_connections add column models jsonb not null default '[]';
alter table public.ac_connections add column checked_at timestamptz;
alter table public.ac_connections add column expires_at timestamptz;
alter table public.ac_connections add column problem text;
alter table public.ac_oauth add column service text not null default 'openrouter';
alter table public.ac_usage add column remaining integer;

alter table public.ac_runs drop constraint ac_runs_members_check;
alter table public.ac_runs add constraint ac_runs_members_check check (
  cardinality(members) <= 6 and array_to_string(members, ' ') ~ '^[A-Za-z0-9:._/@+ -]*$' and char_length(array_to_string(members, ' ')) <= 800
  and cardinality(members) >= case when mode = 'auto' then 0 when kind = 'answer' then 2 else 1 end);
alter table public.ac_runs drop constraint ac_runs_judge_check;
alter table public.ac_runs add constraint ac_runs_judge_check check (judge ~ '^[a-z0-9][A-Za-z0-9:._/@+-]{1,130}$');
alter table public.ac_turns drop constraint ac_turns_member_check;
alter table public.ac_turns add constraint ac_turns_member_check check (member ~ '^[a-z0-9][A-Za-z0-9:._/@+-]{1,130}$');

create function public.ac_connect_service(p_user uuid, p_service text, p_how text, p_secret text, p_models jsonb, p_expires timestamptz) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.ac_connect(p_user, p_service, p_how, p_secret);
  update public.ac_connections set models = p_models, expires_at = p_expires, checked_at = now(), problem = null where user_id = p_user and service = p_service;
end $$;

create function public.ac_oauth_claim(p_user uuid, p_state text) returns json
language plpgsql security definer set search_path = ''
as $$
declare r public.ac_oauth;
begin
  delete from public.ac_oauth where state = p_state and user_id = p_user and expires_at > now() returning * into r;
  delete from public.ac_oauth where expires_at < now();
  return case when r.state is null then null else json_build_object('verifier', r.verifier, 'service', r.service) end;
end $$;

create or replace function public.ac_context(p_user uuid) returns json
language sql stable security definer set search_path = ''
as $$ select json_build_object(
  'keys', (select coalesce(json_object_agg(c.service, s.decrypted_secret), '{}'::json)
           from public.ac_connections c join vault.decrypted_secrets s on s.id = c.secret_id where c.user_id = p_user),
  'links', (select coalesce(json_agg(json_build_object('service', c.service, 'how', c.how, 'models', c.models, 'checked_at', c.checked_at, 'expires_at', c.expires_at, 'problem', c.problem)), '[]'::json)
            from public.ac_connections c where c.user_id = p_user),
  'spend', coalesce((select s.data ->> 'spend' = 'true' from public.ac_settings s where s.user_id = p_user), false),
  'recent', (select count(*) from public.ac_usage u where u.user_id = p_user and u.created_at > now() - interval '1 minute'),
  'health', (select coalesce(json_agg(h), '[]'::json) from (
     select u.member,
       (array_agg(u.retry_at order by u.id desc) filter (where u.user_id = p_user))[1] as retry_at,
       (array_agg(u.code order by u.id desc) filter (where u.user_id = p_user))[1] as code,
       (array_agg(u.remaining order by u.id desc) filter (where u.user_id = p_user and u.ok))[1] as remaining,
       (avg(u.ms) filter (where u.ok))::int as ms,
       (count(*) filter (where not u.ok and u.created_at > now() - interval '10 minutes' and (u.user_id = p_user or u.code in ('down','slow','busy','empty'))))::int as fails,
       (count(*) filter (where u.ok))::int as good,
       (count(*) filter (where u.code in ('down','slow','busy','empty')))::int as bad,
       (count(*) filter (where u.ok and u.user_id = p_user and u.created_at >= date_trunc('day', now())))::int as today
     from public.ac_usage u where u.created_at > now() - interval '2 days' group by u.member) h)) $$;

revoke all on function public.ac_connect_service(uuid, text, text, text, jsonb, timestamptz), public.ac_oauth_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.ac_connect_service(uuid, text, text, text, jsonb, timestamptz), public.ac_oauth_claim(uuid, text) to service_role;
