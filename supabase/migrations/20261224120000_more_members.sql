-- Five Chinese models join, and up to six AIs can sit at the table.
alter table public.ac_runs drop constraint ac_runs_members_check;
alter table public.ac_runs add constraint ac_runs_members_check check (
  members <@ array['chatgpt','claude','gemini','groq','qwen','deepseek','glm','kimi','minimax']
  and cardinality(members) between (case when kind = 'answer' then 2 else 1 end) and 6
);
alter table public.ac_runs drop constraint ac_runs_judge_check;
alter table public.ac_runs add constraint ac_runs_judge_check check (judge in ('chatgpt','claude','gemini','groq','qwen','deepseek','glm','kimi','minimax'));
alter table public.ac_turns drop constraint ac_turns_member_check;
alter table public.ac_turns add constraint ac_turns_member_check check (member in ('chatgpt','claude','gemini','groq','qwen','deepseek','glm','kimi','minimax'));
