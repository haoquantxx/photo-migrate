-- Run once in Supabase SQL Editor for a new project.
create extension if not exists pgcrypto;

create table if not exists public.transfers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 2 and 100),
  status text not null default 'recorded' check (status in ('recorded','complete','needs_review')),
  created_at timestamptz not null default now()
);
create index if not exists transfers_user_created_idx on public.transfers(user_id, created_at desc);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade,
  kind text not null check (kind in ('bug','chat')),
  message text not null check (char_length(message) between 2 and 5000),
  contact text,
  reply text,
  status text not null default 'open' check (status in ('open','in_progress','resolved')),
  created_at timestamptz not null default now()
);
create index if not exists support_tickets_user_created_idx on public.support_tickets(user_id, created_at desc);

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text,
  stripe_subscription_id text,
  status text not null default 'inactive',
  updated_at timestamptz not null default now()
);

alter table public.transfers enable row level security;
alter table public.support_tickets enable row level security;
alter table public.subscriptions enable row level security;
alter table public.transfers force row level security;
alter table public.support_tickets force row level security;
alter table public.subscriptions force row level security;
drop policy if exists "Users can view their transfers" on public.transfers;
create policy "Users can view their transfers" on public.transfers for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their transfers" on public.transfers;
create policy "Users can add their transfers" on public.transfers for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can view their support tickets" on public.support_tickets;
create policy "Users can view their support tickets" on public.support_tickets for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their support tickets" on public.support_tickets;
create policy "Users can add their support tickets" on public.support_tickets for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "Users can view their subscription" on public.subscriptions;
create policy "Users can view their subscription" on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);

grant select, insert on public.transfers to authenticated;
grant select, insert on public.support_tickets to authenticated;
grant select on public.subscriptions to authenticated;
grant all on public.transfers, public.support_tickets, public.subscriptions to service_role;


create table if not exists public.photo_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 2 and 120),
  status text not null default 'queued' check (status in ('queued','running','completed','failed')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.photo_jobs enable row level security;
alter table public.photo_jobs force row level security;
drop policy if exists "Users can view their photo jobs" on public.photo_jobs;
create policy "Users can view their photo jobs" on public.photo_jobs for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "Users can add their photo jobs" on public.photo_jobs;
create policy "Users can add their photo jobs" on public.photo_jobs for insert to authenticated with check ((select auth.uid()) = user_id);
grant select, insert on public.photo_jobs to authenticated;
grant all on public.photo_jobs to service_role;
