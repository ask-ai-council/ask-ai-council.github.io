-- "Works" on the dashboard means: this AI really answered this person lately. Only adds one field to the existing function.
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
       max(u.created_at) filter (where u.user_id = p_user and u.ok) as ok_at,
       (array_agg(u.remaining order by u.id desc) filter (where u.user_id = p_user and u.ok))[1] as remaining,
       (avg(u.ms) filter (where u.ok))::int as ms,
       (count(*) filter (where not u.ok and u.created_at > now() - interval '10 minutes' and (u.user_id = p_user or u.code in ('down','slow','busy','empty'))))::int as fails,
       (count(*) filter (where u.ok))::int as good,
       (count(*) filter (where u.code in ('down','slow','busy','empty')))::int as bad,
       (count(*) filter (where u.ok and u.user_id = p_user and u.created_at >= date_trunc('day', now())))::int as today
     from public.ac_usage u where u.created_at > now() - interval '2 days' group by u.member) h)) $$;
revoke all on function public.ac_context(uuid) from public, anon, authenticated;
grant execute on function public.ac_context(uuid) to service_role;
