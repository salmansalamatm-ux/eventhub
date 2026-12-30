# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview
EventHub is a full-stack event ticket booking platform built for QA training. Users browse events, book tickets, manage bookings, and create events. Each user operates in an isolated sandbox.

- **Frontend** (`frontend/`, port 3000): Next.js 14 App Router, React 18, Tailwind CSS, React Query v5
- **Backend** (`backend/`, port 3001): Express.js, Prisma ORM, MySQL 8+, JWT auth; Swagger UI at `/api/docs`
- **Tests** (`tests/`): Playwright E2E, Chromium only. There are no unit or API tests.

## Commands
Run from the repo root. Root, `backend/` and `frontend/` each have their own `package.json` and lockfile.

```bash
npm install && npm run setup   # Root deps (Playwright), then backend + frontend deps
npm run db:push                # Push Prisma schema to the DB (non-interactive)
npm run migrate                # Create a migration (prisma migrate dev, interactive)
npm run seed                   # Upsert 2 test users and 3 static events
npm run dev                    # Start frontend + backend concurrently
npm run build                  # Production build of the frontend

npm run test                   # Run all Playwright tests
npm run test:ui                # Playwright UI mode
npx playwright test tests/<file>.spec.js --reporter=line  # Single file
npx playwright test -g "TC-001" --reporter=line           # Single test by title
```

- First-time setup needs a MySQL database plus `backend/.env` and `frontend/.env.local` (copy the `.example` files next to them).
- `npm run seed` also deletes **every** user's created events and the bookings on them.
- `npm run lint` runs `next lint`, but no ESLint config is committed, so it prompts for setup instead of linting. CI does not lint.
- PR checks (`.github/workflows/ci.yml`): in `frontend/`, `npx tsc --noEmit` and `npm run build`; in `backend/`, `node --check` on the entry points, `npx prisma validate`, and `npx prisma format` (fails if it changes the schema).

## Tests run against the deployed site
`baseURL` in `playwright.config.ts` and the `BASE_URL` constant in `tests/booking-management.spec.js` both point to `https://eventhub.rahulshettyacademy.com`, not localhost. Local code changes are not exercised by the tests unless both are changed. Tests also modify real data: the existing suite clears all bookings of the shared test account.

## Deployment
Pushing to `main` deploys to production (`deploy.yml`). The deploy does not run migrations. CI compares the production DB with the schema and fails on any difference, so schema changes must be applied on the server with `npx prisma migrate deploy` before merging.

## Backend Architecture
Routes → Controllers → Services → Repositories → Prisma

- Business rules live in services. Controllers only pass errors to `next(err)`; services throw the classes in `utils/errors.js`, which `middleware/errorHandler.js` maps to HTTP statuses. A new error class must be added to both.
- Responses are `{ success, data, pagination?, message? }` or `{ success: false, error, details? }`. Auth endpoints instead return `token` / `user` at the top level.
- All event and booking routes require a JWT, and `req.user.userId` is passed down through every layer for sandbox isolation. Event queries return static events plus the user's own.
- Swagger docs are generated from the JSDoc in `src/routes/*.js` and `app.js`; update it when changing endpoints.

### Seat availability is computed, not stored
Booking and cancelling normally do not touch `Event.availableSeats`. Services subtract the current user's booked quantity from the stored value on each read, so one user's bookings never affect another's count, and deleting a booking restores seats automatically. Do not add increments or decrements.

The one exception is in `bookingService.createBooking`: at the booking limit, if the pruned booking is for the same event being booked, the stored count is permanently decremented so the user still sees it drop.

The README's statement that bookings atomically decrement and restore seats is outdated.

## Frontend Architecture
- Data flow: page/component → `lib/hooks/use*.ts` (React Query) → `lib/api/*Api.js` → `lib/api/client.js` (axios).
- The axios client attaches the JWT from `localStorage` (`eventhub_token`), unwraps `response.data`, and redirects to `/login` on 401. `AuthGuard` protects every page except `/login` and `/register`.
- **Duplicate API layer**: `lib/api` has both `client.js` (axios, with auth) and `client.ts` (fetch, no auth). For `./client`, webpack picks the `.js` file while TypeScript type-checks against the `.ts` one, so keep their exports compatible and do not delete `client.js`. Prefer the `*Api.js` modules. `bookings.ts` is used only for `clearAll`, and its `cancel` calls a PATCH route that does not exist.

## Key Business Rules
- Max 6 user-created events and 9 bookings per user; the oldest is deleted on overflow. Booking pruning prefers a booking for a different event.
- Booking ref is `<first letter of event title, uppercase>-<6 alphanumerics>`
- 1–10 tickets per booking
- Refund eligibility is client-side only: 1 ticket = eligible, more than 1 = not eligible
- Cross-user booking access returns 403, shown as "Access Denied"
- Static (seeded) events cannot be edited or deleted

## Testing Conventions
- Test files go in `tests/` as `<feature-name>.spec.js`
- Locator priority: data-testid > role > label/placeholder > ID > CSS class
- No `page.waitForTimeout()` — use `expect().toBeVisible()`
- Tests must be self-contained (login → action → assert), with step comments
- Test account: `rahulshetty1@gmail.com` / `Magiclife1!` (second user for cross-user tests: `rahulshetty1@yahoo.com`, same password)
- Check selectors against the frontend source. The README's `data-testid` table lists some that do not exist, including `customer-name`, `customer-phone`, `quantity-input`, `confirm-booking-btn` and `booking-ref`.

## Skills (`.claude/skills/`)
Reference skills:
- `playwright-best-practices` — testing standards to follow when writing tests
- `eventhub-domain` — business rules, API reference, user flows, UI selectors

User-invoked workflow, where each step feeds the next:
1. `/create-scenarios <area>` writes `docs/test-scenarios.md`
2. `/test-strategy <feature>` assigns pyramid layers in `docs/test-strategy.md`
3. `/generate-tests <feature>` writes and runs Playwright tests
4. `/review-tests <file>` reviews test quality

## Code Style
- Backend: CommonJS JavaScript with JSDoc
- Frontend: TypeScript for pages and hooks (some components are `.jsx`), Tailwind utility classes
- Tests: JavaScript
