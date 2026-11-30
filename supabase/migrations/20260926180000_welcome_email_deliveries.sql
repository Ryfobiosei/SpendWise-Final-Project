create table if not exists public.welcome_email_deliveries (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.welcome_email_deliveries enable row level security;
revoke all on table public.welcome_email_deliveries from anon, authenticated;
grant all on table public.welcome_email_deliveries to service_role;
