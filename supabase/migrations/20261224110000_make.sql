-- Pictures, videos and 3D parts: what a run makes, and private storage for its files.
alter table public.ac_runs add column kind text not null default 'answer' check (kind in ('answer','image','video','part'));
alter table public.ac_runs add column output jsonb;
alter table public.ac_runs drop constraint ac_runs_members_check;
alter table public.ac_runs add constraint ac_runs_members_check check (
  members <@ array['chatgpt','claude','gemini','groq'] and cardinality(members) between (case when kind = 'answer' then 2 else 1 end) and 4
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('council', 'council', false, 52428800, array['image/jpeg','image/png','image/webp','video/mp4']);

create policy "own council files" on storage.objects for all to authenticated
  using (bucket_id = 'council' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'council' and (storage.foldername(name))[1] = (select auth.uid())::text);
