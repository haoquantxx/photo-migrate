-- Allow reports submitted from the local Mac app without requiring a web account.
alter table public.support_tickets alter column user_id drop not null;
