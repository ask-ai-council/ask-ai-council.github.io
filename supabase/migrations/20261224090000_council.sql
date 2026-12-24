-- AI COUNCIL: conversations, runs (one question each), turns (everything the AIs say), settings.
create table public.ac_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ac_conversations_user on public.ac_conversations (user_id, updated_at desc);

create table public.ac_runs (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ac_conversations(id) on delete cascade,
  question text not null check (char_length(question) between 1 and 12000),
  mode text not null check (mode in ('debate','teamwork')),
  members text[] not null check (cardinality(members) between 2 and 4 and members <@ array['chatgpt','claude','gemini','groq']),
  judge text not null check (judge in ('chatgpt','claude','gemini','groq')),
  models jsonb not null default '{}'::jsonb,
  plan jsonb,
  verdict jsonb,
  created_at timestamptz not null default now()
);
create index ac_runs_conversation on public.ac_runs (conversation_id, created_at);

create table public.ac_turns (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.ac_runs(id) on delete cascade,
  member text not null check (member in ('chatgpt','claude','gemini','groq')),
  phase text not null check (phase in ('answer','challenge','reply')),
  content jsonb not null,
  model text not null,
  created_at timestamptz not null default now(),
  unique (run_id, member, phase)
);

create table public.ac_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb
);

alter table public.ac_conversations enable row level security;
alter table public.ac_runs enable row level security;
alter table public.ac_turns enable row level security;
alter table public.ac_settings enable row level security;

create policy "own conversations" on public.ac_conversations for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own runs" on public.ac_runs for all to authenticated
  using (exists (select 1 from public.ac_conversations c where c.id = conversation_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.ac_conversations c where c.id = conversation_id and c.user_id = (select auth.uid())));
create policy "own turns" on public.ac_turns for all to authenticated
  using (exists (select 1 from public.ac_runs r join public.ac_conversations c on c.id = r.conversation_id where r.id = run_id and c.user_id = (select auth.uid())))
  with check (exists (select 1 from public.ac_runs r join public.ac_conversations c on c.id = r.conversation_id where r.id = run_id and c.user_id = (select auth.uid())));
create policy "own settings" on public.ac_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.ac_conversations, public.ac_runs, public.ac_turns, public.ac_settings from anon;
grant select, insert, update, delete on public.ac_conversations, public.ac_runs, public.ac_turns, public.ac_settings to authenticated;

-- Only the owner (the first confirmed account) may spend the AI quota.
create function public.ac_is_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce((select u.id from auth.users u where u.email_confirmed_at is not null order by u.created_at, u.id limit 1) = auth.uid(), false) $$;
revoke all on function public.ac_is_owner() from public, anon;
grant execute on function public.ac_is_owner() to authenticated;
