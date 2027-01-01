# Salon / barbershop / spa booking + POS + CRM

- **Concept:** Scheduling, staff/chair management, point-of-sale, deposits, and automated reminders for beauty and grooming businesses, replacing pen-and-paper or plain WhatsApp booking.
- **Origin:** Global — this is one of the most proven SaaS verticals that exists.
- **Examples:** Fresha (130,000+ partner businesses, 1 billion+ appointments booked, $150M Series C, live in 120+ countries), Booksy, Squire (barbershop-specific).
- **Evidence of demand:** Fresha's scale alone shows this category supports platforms processing tens of billions of dollars in bookings; Squire has raised over $180M specifically for the barbershop niche.
- **Kenya landscape:** Searches turned up only generic freelance-built booking apps and global "WhatsApp booking" tools with no Kenya-specific traction — no dominant local player serving Kenyan salons/barbershops at scale.
- **Opportunity:** Kenya's urban beauty/grooming sector (salons, barbershops/"kinyozi", spas) is large and cash/WhatsApp-run; a lightweight, M-Pesa-native booking + POS tool is a natural fit nobody has built yet.
- **Target customers:** Independent salon, barbershop, and spa owners (1–10 chairs) in Nairobi, Mombasa, Kisumu and other urban centers.
- **Revenue model:** Monthly subscription per business, or a small transaction fee on payments processed through the platform.
- **Difficulty:** Low — mostly a booking/CRM CRUD app plus M-Pesa Daraja API integration; no regulatory barrier.
- **Scalability:** High — the same product travels to Uganda, Tanzania, Rwanda with minimal change beyond payment-rail swaps.
- **Risks:** Low willingness-to-pay among very small operators; must prove ROI (fewer no-shows, more repeat bookings) quickly; WhatsApp is a low-friction incumbent habit to displace.
- **MVP:** A booking calendar + WhatsApp reminders + M-Pesa Till payment page, piloted with 10–20 salons in one neighborhood.

## Deep dive

Customers are independent salon and barbershop owners running 1–10 chairs. Price around KSh 1,000–2,500/month per business (well below what a Kenyan SME would pay for a global tool, but real money for a solo operator, so lead with a free tier capped at a small number of monthly bookings). MVP: a booking calendar, automated WhatsApp reminders, and an M-Pesa Till payment page — buildable in a few weeks by one developer. First steps: pick one Nairobi neighborhood with a dense cluster of salons/barbershops, hand-onboard 10–15 of them for free in exchange for feedback, and measure whether no-show rates actually drop before charging anyone.

---

Source: `PROJECTS.md` (Online Business Models: Proven Abroad, Underdeveloped in Kenya).


---

## Stack & dev

Scaffolded as a Next.js 16 + Drizzle (Postgres) app, matching the stack used in `odpc-compliance-saas`. The schema in `src/db/schema.ts` is the current source of truth for the data model; UI, auth and payment integrations are not yet wired up.

```
npm install
# point .env at a Postgres instance, see .env.example
npm run db:generate   # drizzle-kit: emit SQL migrations from the schema
npm run db:migrate    # apply the checked-in migrations in drizzle/
npm run dev           # Next.js dev server on :3000
```

Migrations need Postgres 15 or newer (`ON DELETE SET NULL (column)`) and create the
`btree_gist` extension for the booking overlap constraint. `npm test` also runs the
database constraint tests in `tests/booking-constraints.test.ts` when `TEST_DATABASE_URL`
points at a disposable Postgres database (CI provides one).

### Before upgrading a database that already has bookings

Migrations `0002` and `0003` fail, and the deploy stops, if existing rows break the new
constraints. Run these against that database first; both should return no rows.

```sql
-- Bookings that reference another business's service, staff member or client
SELECT b.id, b.business_id,
       s.business_id  AS service_business_id,
       st.business_id AS staff_business_id,
       c.business_id  AS client_business_id
FROM bookings b
JOIN services s ON s.id = b.service_id
JOIN clients c ON c.id = b.client_id
LEFT JOIN staff st ON st.id = b.staff_id
WHERE s.business_id <> b.business_id
   OR c.business_id <> b.business_id
   OR st.business_id <> b.business_id;

-- Overlapping live bookings for the same staff member
SELECT a.staff_id, a.id AS booking_id, b.id AS overlapping_booking_id
FROM bookings a
JOIN bookings b ON b.staff_id = a.staff_id AND a.id < b.id
WHERE a.status IN ('pending', 'confirmed', 'completed')
  AND b.status IN ('pending', 'confirmed', 'completed')
  AND tstzrange(a.starts_at, a.ends_at, '[)') && tstzrange(b.starts_at, b.ends_at, '[)');
```

Correct any rows they return (which booking to move, cancel or reassign is a business
decision, so the migrations do not do it for you), then run `npm run db:migrate`.

What is here:
- `src/db/schema.ts` — Drizzle Postgres schema specific to this domain
- `src/db/index.ts` — pooled `pg` + Drizzle client
- `drizzle.config.ts`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`
- `src/app/globals.css`, `.gitignore`, `.env.example`
- `scripts/migrate.ts`, `scripts/seed.ts` — Drizzle migration runner and a connectivity-only seed stub

What is still a stub:
- `src/app/layout.tsx` + `src/app/page.tsx` — minimal placeholder pages; no product UI yet (see `node_modules/next/dist/docs/` for the installed Next version).
- Auth (sessions, password reset, email verify) — copy and adapt the `lib/session.ts`, `lib/password.ts`, `lib/email-verification.ts` set from `odpc-compliance-saas`.
- Payments (M-Pesa Daraja / Paystack / card) — stack-specific, add per project.

## Deploying

Railway deploys this service from `master`. `.railway/railway.ts` is the source
of truth for the environment: apply it with `railway config apply`. It builds
with Railpack, runs `npm run db:migrate` before each deploy, and checks
`/api/health` (which queries Postgres, not just the app process) before
routing traffic to the new version.

Set secrets on Railway itself, never in the repository:

```
railway variables --service salon-booking-saas --set APP_URL=https://<your-public-host>
```

`DATABASE_URL` is injected from the Postgres service declared in `railway.ts`.

To run the same shape locally: `docker compose up --wait db`, then put
`DATABASE_URL=postgres://app:app@localhost:5432/app` in `.env`, run
`npm run db:migrate` and `npm run dev`. `docker compose down` keeps the data
volume; add `-v` to remove it.

For a self-hosted container deployment, `docker build -t salon-booking-saas .` produces a
production image that applies migrations and then starts the app. Its
`HEALTHCHECK` uses the same `/api/health` endpoint.
