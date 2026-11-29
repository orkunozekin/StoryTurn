# StoryTurn

Know whose night it is for bedtime reading. StoryTurn helps parents (and grandparents or other caregivers) rotate reading nights, keep a shared family book library, log what you read, and send calendar invites for each session.

## Features (v1)

- Email/password-style auth UI with Google + password-reset hooks for Supabase Auth
- Create a family or join with an invite code (parents, grandparents, other readers)
- Add kids; shared family book library via Open Library search
- Alternating reader schedule for nights with both kids together
- Home page shows **your** next upcoming reading session
- Edit future sessions, cancel sessions, correct past sessions with audit trail
- ICS calendar invites via Plunk
- Dashboard: books read recently / all-time, filter by reader or whole family
- QStash-ready cron endpoint to generate upcoming sessions
- Vitest unit suite + GitHub Actions CI (`lint`, `test`, `build`)

Shelf scanning supports ISBN barcodes and typed ISBNs, exact edition lookup, immediate saving with session-only Undo, and confirmed bulk removal. Migrations `011_book_editions.sql` and `012_scan_session_safety.sql` are required before deploying this feature (applied to StoryTurn on 2026-10-07). It preserves the already-deployed wishlist operations while replacing work-only uniqueness with edition identity. Legacy records retain their references and are labeled as unverified editions; no automatic identity backfill or merge is performed. Set `OPEN_LIBRARY_CONTACT` to a real contact address if available.

Camera verification still requires physical iPhone Safari and Android Chrome testing over HTTPS. Reload and tab-close warnings are browser-controlled and may be skipped on mobile; confirmed books remain saved. Scan state is not restored after navigation or reload.

Product plan: [`docs/features/bedtime-readers-feature-plan.md`](docs/features/bedtime-readers-feature-plan.md)

## Stack

- Next.js (App Router) + TypeScript + Tailwind CSS + shadcn/ui
- Supabase (Postgres + Auth) when configured
- Plunk (email + ICS)
- Upstash QStash (cron)
- Open Library (book search)
- Vitest + GitHub Actions
- Vercel hosting

## Billing

Families pay a monthly subscription through Stripe. A StoryTurn admin sets each family's amount (before tax); the family's parent subscribes, updates their card, and downloads invoices.

- **Admin:** `/admin/billing` (also linked from the Family tab) lists every family. Enter a monthly amount such as `80` and save. A subscribed family moves to a new amount from its next invoice, with no proration. Admins are the confirmed emails in `PLATFORM_ADMIN_EMAILS`; everyone else gets a 404.
- **Parents:** Family → **Billing & invoices** (`/family/billing`). **Subscribe** opens Stripe Checkout for `$amount / month + tax`. **Update payment method** and **Manage billing** open the Stripe Customer Portal. Invoices are listed with PDF downloads. Readers (grandparents, caregivers) do not see billing.
- **Data:** `family_billing` (migration `027_family_billing.sql`). Parents can read their own row; only the service role writes it, so nobody can change their own price.

Each family is billed under one Stripe Product with its own inline monthly Price (`tax_behavior: exclusive`). Stripe Tax adds tax at checkout and on every renewal.

### Stripe setup

1. Use a [sandbox](https://docs.stripe.com/sandboxes) for development and previews, and live keys only in production.
2. Create a Product (for example "StoryTurn family plan") and give it a [product tax code](https://docs.stripe.com/tax/tax-codes) that matches what you sell. Set `STRIPE_PRODUCT_ID` to its `prod_...` id.
3. Stripe Tax: under Dashboard → Tax → Settings, set your head office address, then add a registration for each place you must collect tax. **Stripe collects no tax, and shows no error, in places where you have no active registration.** Checkout fails until the head office address is set.
4. Customer Portal (Dashboard → Settings → Billing → Customer portal): turn on payment method updates and invoice history. Choose whether customers may cancel. Leave plan switching off, because amounts are set by the admin.
5. Webhook: add an endpoint at `https://www.storyturn.app/api/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.paused`, `customer.subscription.resumed`, `invoice.paid`, `invoice.payment_failed`. Set `STRIPE_WEBHOOK_SECRET` to its signing secret. Locally: `stripe listen --forward-to localhost:3456/api/stripe/webhook`.
6. Key: create a [restricted key](https://docs.stripe.com/keys#create-restricted-api-secret-key) with write access to Customers, Checkout Sessions, Subscriptions, and Customer portal, and read access to Invoices and Prices. Set it as `STRIPE_SECRET_KEY`.
7. Set `PLATFORM_ADMIN_EMAILS` and `SUPABASE_SERVICE_ROLE_KEY` in Vercel.

## Database migrations

Schema changes go in `supabase/migrations/NNN_name.sql` (next three-digit number). They deploy to production automatically when merged to `main`, via GitHub Actions and `supabase db push`, and the Vercel production deploy waits for them. See [`docs/database-migrations.md`](docs/database-migrations.md) for how deploys work, adding a migration, re-running, recovery, and one-time setup.

## Demo mode

If Supabase env vars are missing, or `FORCE_DEMO_MODE=1`, the app runs against an in-memory demo family:

| Email                | Role                 |
| -------------------- | -------------------- |
| `alex@example.com`   | Parent / owner       |
| `jordan@example.com` | Parent / reader      |
| `nana@example.com`   | Grandparent / reader |

Invite code in the seed data: `RIVERA24`

## Local development

```bash
npm install
cp .env.example .env.local
npm run dev -- --port 3456
```

Open [http://localhost:3456](http://localhost:3456).

```bash
npm test
npm run lint
npm run build
```

## Environment

See [`.env.example`](.env.example).

1. Create a Supabase project; enable Email + Google providers and password recovery.
2. Apply all files in `supabase/migrations/` in numeric order. Existing deployments must apply migrations 003–012 before using parent invitations or schedule management.
3. Set the Supabase, Plunk, and QStash keys in `.env.local`, then set `FORCE_DEMO_MODE=0` to use the live database.
4. Configure QStash to `POST /api/cron/generate-sessions` daily (or call with `x-cron-secret: $CRON_SECRET` locally).
5. Deploy on Vercel. Production uses `https://www.storyturn.app` (`storyturn.app` redirects to `www`). Set `NEXT_PUBLIC_APP_URL` to that URL and `FORCE_DEMO_MODE=0`. Auth callbacks use `${NEXT_PUBLIC_APP_URL}/auth/callback`, which must be allowed in the Supabase redirect list.
6. Preview deployments: `appUrl()` uses the preview's own branch URL when `VERCEL_ENV` is `preview`, so sign-in returns to the preview. Allow `https://*-orkun-ozekins-projects-44d25be5.vercel.app/**` in Supabase (Authentication → URL Configuration → Redirect URLs), and give Vercel's Preview environment the Supabase keys with `FORCE_DEMO_MODE=0`. Leave the keys out (or set `FORCE_DEMO_MODE=1`) to run previews in demo mode instead.

## CI / merge requirements

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs lint, unit tests, and production build on every pull request and on `main`.

After you create the GitHub repo, enable branch protection on `main` and **require the `lint-test-build` check to pass** before merge.
