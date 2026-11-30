-- Feedback personalises the order of coaching suggestions. It deliberately
-- stores a rating, not an assertion that following a suggestion changed money.

create table if not exists public.financial_insight_feedback (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  insight_key text not null,
  feedback_kind text not null,
  verdict text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, insight_key),
  constraint financial_insight_feedback_key_length check (char_length(insight_key) between 1 and 180),
  constraint financial_insight_feedback_kind_valid check (feedback_kind in ('pattern', 'coaching')),
  constraint financial_insight_feedback_verdict_valid check (verdict in ('expected', 'helpful', 'not_useful')),
  constraint financial_insight_feedback_pair_valid check (
    (feedback_kind = 'pattern' and verdict = 'expected')
    or (feedback_kind = 'coaching' and verdict in ('helpful', 'not_useful'))
  )
);

drop trigger if exists financial_insight_feedback_set_updated_at on public.financial_insight_feedback;
create trigger financial_insight_feedback_set_updated_at
before update on public.financial_insight_feedback
for each row execute function spendwise_private.set_updated_at();

alter table public.financial_insight_feedback enable row level security;
revoke all on public.financial_insight_feedback from anon;
grant select, insert, update, delete on public.financial_insight_feedback to authenticated;

drop policy if exists financial_insight_feedback_select_own on public.financial_insight_feedback;
create policy financial_insight_feedback_select_own on public.financial_insight_feedback
  for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists financial_insight_feedback_insert_own on public.financial_insight_feedback;
create policy financial_insight_feedback_insert_own on public.financial_insight_feedback
  for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists financial_insight_feedback_update_own on public.financial_insight_feedback;
create policy financial_insight_feedback_update_own on public.financial_insight_feedback
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
drop policy if exists financial_insight_feedback_delete_own on public.financial_insight_feedback;
create policy financial_insight_feedback_delete_own on public.financial_insight_feedback
  for delete to authenticated using ((select auth.uid()) = user_id);
