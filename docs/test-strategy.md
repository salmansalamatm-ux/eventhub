# EventHub — Booking Management Test Strategy (revised)

Generated: 2026-12-29
Input: `docs/test-scenarios.md` (75 scenarios, TC-001…TC-514)
Existing suite: **none** — `tests/` is empty. This is a material change from the prior pass of this strategy: there is no legacy spec file to critique or extend, so `/generate-tests` is writing the entire booking-management suite from a blank slate. The recommended file layout in §4 exists to give that a starting shape.
Sources re-read for this pass: `backend/src/services/bookingService.js`, `backend/src/middleware/authMiddleware.js`, `playwright.config.ts`, plus everything consulted previously (`bookingRepository.js`, `bookingValidator.js`, `bookingController.js`, `bookingRoutes.js`, `eventRepository.js`, `errorHandler.js`, `frontend/app/bookings/**`, `frontend/app/events/[id]/page.tsx`, `BookingCard.jsx`, `ConfirmDialog.jsx`).

---

## 1. What's different in this pass

1. **No existing tests to review.** `tests/` has no files. The useful output here isn't "anti-patterns in the current suite" (there is no current suite) — it's "anti-patterns to avoid while writing the first one," which is a forward-looking list, not a retrospective. See §6.
2. **`authMiddleware.js` has two distinct 401 paths, not one:**
   ```js
   if (!header?.startsWith('Bearer ')) return res.status(401).json({ success:false, error:'Unauthorized' });
   try { req.user = jwt.verify(...); next(); }
   catch { return res.status(401).json({ success:false, error:'Invalid or expired token' }); }
   ```
   Every TC-203/204/205/207/208-style "unauthenticated" scenario in `test-scenarios.md` only exercises the *missing-header* branch. The *malformed/expired-token* branch (`Authorization: Bearer garbage`) is a distinct code path with a distinct message and has no scenario at all. I'm folding coverage of it into the same API tests as a second assertion rather than treating it as new TC IDs — see §4's Security table.
3. **`playwright.config.ts` sets `fullyParallel: false` and tests run against one shared, stateful account** (`rahulshetty1@gmail.com`) on a real deployed backend, not a per-test sandboxed DB. That has a direct architectural consequence for the 7 new API tests that manipulate booking *counts* (the FIFO/limit family: TC-100/101/309/310/315 and friends) — if they don't each bracket themselves with their own cleanup, they will corrupt state for whichever test runs next. §5.8 (new) makes this an explicit rule, not just a layer choice.

Everything else below restates and tightens the layer decisions from the prior pass — they were architecturally sound and nothing in the re-read backend code contradicts them — but every table is rebuilt against the fresh reads rather than carried forward unchecked.

---

## 2. Target distribution — ideal pyramid (if a component-test runner existed)

| Layer | Count | % | Focus | Est. time/test | Est. total |
|---|---|---|---|---|---|
| Unit | 3 (blocked, see §7.1) | 4% | `randomRef` prefix logic, `generateUniqueRef` collision retry, `totalPrice` arithmetic | ~5ms | n/a until unblocked |
| API | 36 | 48% | Validation, FIFO pruning, seat math, ownership/403-vs-404, both 401 variants, status-code contracts | ~150–400ms | ~9s |
| Component | 9 | 12% | Refund state machine + 4s timer, skeleton/spinner, "Clearing…" transient state, pagination rendering | ~50–200ms | ~1.5s |
| E2E | 14 | 19% | Critical cross-page journeys, cross-user UI denial, discovered-bug regression guards | ~3–8s | ~1.5min |
| Deferred / dropped | 2 | — | TC-107 (not a testable behavior), TC-405 (needs the Unit-blocking refactor first) | — | — |
| Merged/duplicate | 14 | — | Folded into the IDs above as extra assertions (see §5.6) | — | — |
| **Total traced** | 75 | 100% | | | |

## 3. Pragmatic distribution — what `/generate-tests` should produce today

| Layer | Count | % | Focus |
|---|---|---|---|
| API (`request` fixture, no browser) | 36 | 61% | All validation, FIFO/seat business rules, every security/ownership contract (both 401 variants + 403 + the 404-not-403 bug), every error-code contract |
| E2E (`page` fixture, Chromium) | 23 | 39% | 14 primary journeys + 9 component-ideal items via `page.clock` / `page.route()` mocking |
| Deferred | 2 | — | TC-107, TC-405 |

Component-ideal items fold into E2E the same way as before: `page.clock.install()`/`fastForward(4000)` for the four refund-timer scenarios (no component runner needed to avoid real 4-second waits), and `page.route()` response mocking for the three scenarios real data can't produce (loading delay, 500 error, `totalPages > 1` — the 9-booking cap means the last one is physically impossible with real data under the frontend's `limit: 10`).

---

## 4. Recommended file layout for a blank `tests/` directory

Since there's nothing to extend, structure the output as two files rather than one, matching the API/E2E split exactly — this makes `fullyParallel: false` ordering predictable and keeps the fast, stateless-ish API file runnable independently of the slower browser file:

- **`tests/booking-api.spec.js`** — all 36 API-layer tests, using `request.newContext({ baseURL: BASE_URL })` and a small shared `loginAndGetToken()` helper (no `page`, no browser). Needs **two** test accounts (`rahulshetty1@gmail.com` / `...@yahoo.com`) for the cross-user tests (TC-201, 202, 206, 209, 210).
- **`tests/booking-management.spec.js`** — the 23 E2E tests, structured as before (login → action → assert, step comments, `data-testid` first).

### Security sub-table (API file) — now explicit about both 401 branches

| ID | Scenario | Assertion(s) |
|---|---|---|
| TC-203/204/205/207/208 | No `Authorization` header | 401, `error: "Unauthorized"` |
| *(new sub-case, same tests)* | `Authorization: Bearer <garbage-string>` | 401, `error: "Invalid or expired token"` — distinct message, distinct code path in `authMiddleware.js`, worth one extra assertion per endpoint rather than 5 new TC IDs |
| TC-201 | Cross-user `GET /:id` | 403, `"You are not authorized to view this booking"` |
| TC-202 ⚠️ | Cross-user `DELETE /:id` | **404**, `"Booking with id <id> not found"` — not 403; also assert the booking still exists afterward |
| TC-206 | Cross-user `GET /ref/:ref` | 403, `"You do not own this booking"` |
| TC-209 | Book another user's private dynamic event | 404, `"Event with id <id> not found"` |
| TC-210 | Spoofed `userId` in body | Booking lands on the JWT's user, not the spoofed one |

---

## 5. Full per-scenario layer assignments

### Happy Path (TC-001…009)
| ID | Final layer | Source | Note |
|---|---|---|---|
| TC-001 | **E2E** | `app/bookings/page.tsx` | Critical smoke path |
| TC-002 | **E2E** | `app/bookings/[id]/page.tsx` | Absorbs TC-505 (breadcrumb) |
| TC-003 | **E2E** | `BookingForm` in `events/[id]/page.tsx` | Absorbs TC-008 |
| TC-004 | **E2E** | `bookings/[id]/page.tsx` | Absorbs TC-503 + TC-506 (duplicate) |
| TC-005 | **E2E** | `BookingCard.jsx` | Kept separate from TC-004 deliberately — different `onSuccess`, see §5.7 |
| TC-006 | **E2E** | `BookingsContent.handleClearAll` | Absorbs TC-501 |
| TC-007 | merged → TC-002 | — | Trivial nav |
| TC-008 | merged → TC-003 | — | Natural continuation |
| TC-009 | **API** | `getBookingByRef` | — |

### Business Rules (TC-100…110)
| ID | Final layer | Source | Note |
|---|---|---|---|
| TC-100 | **API** | `createBooking` → `findOldestUserBookingExcludingEvent` | 9-booking setup via `request` loop, not 9 UI flows — see §5.8 on cleanup |
| TC-101 | **API** | `createBooking` `sameEventFallback` + `decrementSeats` | Same |
| TC-102 | **API** (ideal: Unit, blocked §7.1) | `randomRef` | Absorbs TC-408 |
| TC-103/104/105 | **E2E w/ `page.clock`** (ideal: Component) | `RefundEligibility` | TC-105 absorbs TC-508 |
| TC-106 | **API** (ideal: Unit, blocked §7.1) | inline `totalPrice` calc | — |
| TC-107 | **dropped** | `useBookings({ limit: 10 })` | Static fact, not a behavior |
| TC-108 | **API** | `cancelBooking` + computed-availability read | — |
| TC-109 | **API** | `bookingValidator.js` phone regex | Absorbs TC-409, TC-311 |
| TC-110 | **E2E** (ideal: Component) | `BookingForm` `maxQty` | — |

### Security (TC-200…210)
All API except TC-200 (frontend's 403→"Access Denied" rendering, which only a browser can verify). See §4's sub-table for the full list with the newly-discovered dual-401-message detail folded in. TC-202 remains the single highest-priority test in the plan — a real, already-shipped 404-vs-403 contract bug with no coverage anywhere today (literally zero, since `tests/` is empty).

### Negative / Error (TC-300…315)
| ID | Final layer | Note |
|---|---|---|
| TC-300 | **E2E** | UI counterpart to TC-301 |
| TC-301–307, 309–315 | **API** | Standard contract checks; TC-302 absorbs TC-411, TC-313 absorbs TC-410, TC-315 absorbs TC-406 |
| TC-308 | **E2E w/ `page.route()` mock to 500** | Don't require the real backend down |
| TC-309/310 ⚠️ | **API** | FIFO-prune-before-validation data-loss bug — P0 |
| TC-311 | merged → TC-109 | — |

### Edge Cases (TC-400…412)
| ID | Final layer | Note |
|---|---|---|
| TC-400/401 | merged → TC-100/101 | Literal duplicates |
| TC-402/403 | **API** | Quantity boundaries, data-correctness only |
| TC-404 | **E2E w/ `page.clock`** | Same family as TC-103–105 |
| TC-405 | **deferred, blocked** | Needs §7.1 refactor; forcing it via real collisions is impractically slow/flaky |
| TC-406/408/409/410/411 | merged → TC-315/102/109/313/302 | Parametrized boundary variants |
| TC-407 | **API** | Pure pagination math |
| TC-412 | **API, exploratory** | Characterize first, assert after, don't ship a brittle fixed expectation |

### UI State (TC-500…514)
| ID | Final layer | Note |
|---|---|---|
| TC-500/502/507 | **E2E w/ `page.route()` delay** (ideal: Component) | — |
| TC-501/503/505/506/508/509 | merged → TC-006/004/002/004/103-105/200 | All literal or near-literal duplicates |
| TC-504 | **E2E** | Genuinely distinct negative-confirmation path |
| TC-510 | **E2E w/ `page.route()` mock** (ideal: Component) | Can only ever run against fabricated data — §5.3 of the prior pass still applies verbatim |
| TC-511/512 ⚠️ | **E2E** | Document discovered absence/always-on behavior; TC-512's error-state leg needs a mocked 500 |
| TC-513 ⚠️ | **E2E** | Router-navigation difference, not worth mocking the router to push down |
| TC-514 | **E2E** | Reuses TC-307's real double-cancel 404 as the trigger — no mocking needed |

---

## 6. Anti-patterns to avoid while writing this suite from scratch

There's no existing suite to retrospectively critique, so this is a forward checklist for `/generate-tests`, each tied to something concretely discoverable in the backend/frontend source:

1. **Don't drive the FIFO/limit tests (TC-100/101/309/310) through the real booking UI.** Nine sequential `page.click()` round-trips per test is exactly the "pure backend rule tested at E2E" anti-pattern the skill warns about, and `createBooking`'s pruning logic doesn't care how the bookings were created — `request.post()` nine times is the same precondition in under a second.
2. **Don't skip the 401 malformed-token branch just because no TC ID names it.** `authMiddleware.js` has two distinct failure messages; testing only the missing-header case leaves half the middleware's error branches unverified for free (it's a one-line addition per API test, not a new test).
3. **Don't write TC-202 as "expect 403" because that's what the business rules doc says.** Read the actual `cancelBooking` code first — it returns 404. A test written from the documented rule instead of the real response will pass against a mock and fail (correctly) against the real API, or worse, get "fixed" to assert 403 and then silently stop catching the real bug.
4. **Don't let API tests and E2E tests share booking-count state carelessly.** Both files hit the same account. An API test that leaves the account sitting at exactly 9 bookings will make the *next* test's assumptions about "fresh event, N seats available" wrong. See §5.8.
5. **Don't invent a real scenario for TC-510 (pagination with `totalPages > 1`).** It cannot occur with real data under the current 9-booking cap and `limit: 10`; mock it explicitly and say so in the test, rather than trying to contrive 11 real bookings (which the backend would immediately prune back down to 9 anyway).

## 7. Decision rationale for contested assignments (carried forward, still valid)

### 7.1 Unit tests are blocked by code shape, not by choice
`randomRef`, `generateUniqueRef`, and the inline `totalPrice` calculation are pure logic by decision rule 1, but `bookingService.js` exports only its five service methods — re-confirmed in this pass's re-read, nothing changed. TC-102/106 fall back to API (cheap, sufficient). TC-405 (the collision-retry edge) is deferred rather than forced through a flaky real-collision setup. Unblocking requires exporting `randomRef`/`generateUniqueRef` from `bookingService.js` — a non-behavioral change, not something to do unilaterally while writing tests.

### 7.2 Refund-eligibility tests use `page.clock`, not real waits or Component infra
Pure client `setTimeout(…, 4000)` + ternary, no network call — "API" is meaningless here. Real waits would cost 4s × 4+ tests; no component runner exists. `page.clock.install()`/`fastForward(4000)` gets Component-equivalent isolation from inside the existing Playwright install.

### 7.3 Why the security contract checks are API, not two-browser E2E
None of TC-201/202/203–210 need rendered UI; they're status-code/message contracts. The "obvious" way to test cross-user access — log in as both seeded accounts in two browser contexts — is also the slowest possible way to check an `if (booking.userId !== userId)` branch. `request.post()` with a swapped bearer token does it in ~150ms.

### 7.4 Duplicates are real, not an artifact of this rewrite
TC-100/400, TC-101/401, TC-200/509, TC-004/506, and five more in the UI-State section describe the same behavior twice under different lenses in `test-scenarios.md`. Write each once; comment both TC IDs on it.

### 7.5 TC-005 stays separate from TC-004
`BookingCard.jsx` and `bookings/[id]/page.tsx` have independent `onSuccess` handlers with different navigation outcomes (one redirects, one doesn't). Merging them would erase coverage of a real, already-discovered behavioral asymmetry.

### 5.8 New: API tests that change booking *counts* must self-clean, given `fullyParallel: false` and one shared account
`playwright.config.ts` runs everything sequentially against `rahulshetty1@gmail.com` on the real deployed backend — there's no per-test database reset. Every API test in the FIFO/limit family (TC-100, 101, 309, 310, and the setup-heavy boundary tests TC-302/TC-411) must call `DELETE /api/bookings` (clear-all) in its own setup *and* teardown, not rely on the previous test having left a convenient state. This isn't a layer decision, it's a structural requirement for the API file to be safe to run as a whole rather than only in isolation.

---

## 8. Infrastructure follow-ups (optional, unblock the "ideal" column)

- **7.1-style export** of `randomRef`/`generateUniqueRef` from `bookingService.js` → unblocks true Unit coverage for TC-102/106/405.
- **Thin API-test helper** (`tests/helpers/apiClient.js`, `loginAndGetToken()`) → no new dependency, just structure, needed regardless since `tests/` is currently empty.
- **`@playwright/experimental-ct-react`** → would move the 9 Component-ideal items off E2E entirely; genuinely optional, the pragmatic §3 distribution works without it.
