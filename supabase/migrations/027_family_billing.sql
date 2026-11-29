-- Monthly subscription billing per family, paid through Stripe.
--
-- A platform admin sets each family's monthly amount (before tax). The family's
-- owner subscribes through Stripe Checkout, and Stripe webhooks keep the
-- subscription columns current. Only the service role writes this table: the
-- admin page and the webhook both use it, so members can read but never change
-- their own price or status.
create table public.family_billing (
  family_id uuid primary key references public.families (id) on delete cascade,
  -- Amount the admin set, in the smallest currency unit (cents). Null = no plan yet.
  monthly_amount_cents integer check (monthly_amount_cents is null or monthly_amount_cents > 0),
  currency text not null default 'usd' check (currency ~ '^[a-z]{3}$'),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  -- Mirrors Stripe's subscription status (active, past_due, canceled, ...).
  subscription_status text,
  -- What the live subscription actually charges, from Stripe, before tax.
  subscribed_amount_cents integer,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.family_billing enable row level security;

-- Parents (owners) see their family's plan; readers such as grandparents do not.
create policy "owners read own family billing" on public.family_billing
  for select using (
    exists (
      select 1 from public.family_members m
      where m.family_id = family_billing.family_id
        and m.user_id = auth.uid()
        and m.role = 'owner'
    )
  );

grant select on public.family_billing to authenticated;
