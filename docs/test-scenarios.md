# EventHub — Booking Management Test Scenarios

Generated: 2026-12-29
Scope: Booking Management (Flow 3 tail-end / Flow 4 — Create, View, Cancel, Clear All, Refund Eligibility)
Sources verified against code: `backend/src/services/bookingService.js`, `bookingRepository.js`, `bookingValidator.js`, `bookingController.js`, `bookingRoutes.js`, `eventRepository.js`, `errorHandler.js`, `frontend/app/bookings/page.tsx`, `frontend/app/bookings/[id]/page.tsx`, `frontend/app/events/[id]/page.tsx`, `frontend/components/bookings/BookingCard.jsx`, `frontend/components/ui/ConfirmDialog.jsx`, `frontend/lib/hooks/useBookings.ts`, `frontend/lib/api/bookingsApi.js`, `frontend/lib/api/client.js`.

## ⚠️ Discovered discrepancies vs. documented business rules

These were found by reading the actual implementation and contradict `eventhub-domain/business-rules.md` or prior assumptions. They are called out inline (TC-202, TC-309, TC-310, TC-511, TC-512, TC-513) but summarized here for the `/test-strategy` consumer:

1. **Cross-user booking cancellation returns 404, not 403.** `bookingService.cancelBooking` fetches with `bookingRepository.findById(id, userId)`, which already filters by `userId`. The subsequent `if (booking.userId !== userId) throw ForbiddenError` is dead code — a booking owned by another user is simply never found, so the response is `404 "Booking with id X not found"`, not `403 Forbidden`. This is the **opposite** of `GET /api/bookings/:id` and `GET /api/bookings/ref/:ref`, which correctly return 403 via ownership checks on an unfiltered lookup.
2. **FIFO booking pruning happens before the new booking is validated**, so a booking request that ultimately fails (event not found, or insufficient seats) still permanently deletes the user's oldest booking when the user is at the 9-booking limit. Only express-validator failures (bad quantity/email/phone/missing fields) are safe, since those are rejected by middleware before the service method — and therefore before pruning — ever runs.
3. **The bookings page (`/bookings`) has no sandbox/limit banner.** The only such banner in the codebase is on `/events`. `business-rules.md` §5 claims a conditional banner also appears on the bookings page; this is not implemented.
4. **"Clear all bookings" is rendered unconditionally** in the page header — it is visible even with zero bookings, while loading, and in the error state, not gated on `bookings.length > 0`.
5. **Cancelling from the bookings-list card vs. the detail page behave differently**: the detail page redirects to `/bookings` on success; the list card does not navigate anywhere (it's already on `/bookings`).

---

## Happy Path

### TC-001: View bookings list with existing bookings
**Category**: Happy Path
**Priority**: P0
**Preconditions**: User is logged in; user has at least one confirmed booking
**Steps**:
1. Navigate to `/bookings`
2. Observe the list of booking cards rendered
**Expected Results**: Each `[data-testid="booking-card"]` shows booking ref (`.booking-ref`), status badge, booking id (`#booking-id`), event title, quantity, city, dates, total price, and a "View Details" link
**Business Rule**: Flow 4 — Manage Bookings
**Suggested Layer**: E2E

---

### TC-002: View single booking detail page
**Category**: Happy Path
**Priority**: P0
**Preconditions**: User is logged in; user has at least one confirmed booking
**Steps**:
1. Navigate to `/bookings`
2. Click "View Details" on a booking card
3. Observe `/bookings/:id`
**Expected Results**: Page shows Event Details (title, category, date, venue, city), Customer Details (name, email, phone), Payment Summary (tickets, price/ticket, total paid), Refund section, Booking Information (booked-on date, `#id`); breadcrumb and header both show `bookingRef`
**Business Rule**: Booking model fields; Flow 4
**Suggested Layer**: E2E

---

### TC-003: Create a booking end-to-end from an event's detail page
**Category**: Happy Path
**Priority**: P0
**Preconditions**: User is logged in; a non-sold-out event exists
**Steps**:
1. Navigate to `/events/:id`
2. Fill Full Name, Email (`#customer-email`), Phone
3. Leave quantity at default (1) and click "Confirm Booking" (`.confirm-booking-btn`)
**Expected Results**: `POST /api/bookings` returns 201 with `message: "Booking confirmed!"`; confirmation card shows `bookingRef` (`.booking-ref`), customer name, quantity, total; "View My Bookings" and "Browse More Events" links appear
**Business Rule**: Flow 3 — Book an Event
**Suggested Layer**: E2E

---

### TC-004: Cancel a single booking from the detail page
**Category**: Happy Path
**Priority**: P0
**Preconditions**: User is logged in; user has at least one confirmed booking
**Steps**:
1. Navigate to `/bookings/:id`
2. Click "Cancel Booking"
3. Confirm via `#confirm-dialog-yes`
**Expected Results**: `DELETE /api/bookings/:id` returns 200; success toast "Booking cancelled successfully"; user is redirected to `/bookings`; booking no longer appears
**Business Rule**: `bookingService.cancelBooking` deletes the record
**Suggested Layer**: E2E

---

### TC-005: Cancel a single booking directly from the bookings list card
**Category**: Happy Path
**Priority**: P1
**Preconditions**: User is logged in; user has at least one confirmed booking
**Steps**:
1. Navigate to `/bookings`
2. Click "Cancel Booking" (`[data-testid="cancel-booking-btn"]`) on a booking card
3. Confirm via `#confirm-dialog-yes`
**Expected Results**: Success toast "Booking cancelled successfully" appears; booking card is removed from the list; **user stays on `/bookings`** (no redirect — this is a separate code path from TC-004, see `BookingCard.jsx`)
**Business Rule**: `BookingCard` component's own `useCancelBooking` call
**Suggested Layer**: E2E

---

### TC-006: Clear all bookings from the bookings list page
**Category**: Happy Path
**Priority**: P0
**Preconditions**: User is logged in; user has at least one booking
**Steps**:
1. Navigate to `/bookings`
2. Click "Clear all bookings"
3. Accept the native `confirm()` dialog
**Expected Results**: `DELETE /api/bookings` returns 200 with message `"<N> booking(s) cleared"`; all bookings removed; page shows "No bookings yet" empty state with "Browse Events" button
**Business Rule**: `clearAllBookings` → `deleteAllForUser`
**Suggested Layer**: E2E

---

### TC-007: Navigate back to bookings list from detail page
**Category**: Happy Path
**Priority**: P3
**Preconditions**: User is on a booking detail page
**Steps**:
1. Click "← Back to My Bookings"
**Expected Results**: User is navigated to `/bookings`
**Business Rule**: UI navigation
**Suggested Layer**: E2E

---

### TC-008: Navigate to bookings via "View My Bookings" after completing a booking
**Category**: Happy Path
**Priority**: P1
**Preconditions**: User just completed a booking (confirmation card shown)
**Steps**:
1. Click "View My Bookings" on the confirmation card
**Expected Results**: User lands on `/bookings`; the newly created booking appears in the list
**Business Rule**: Flow 3 → Flow 4 navigation
**Suggested Layer**: E2E

---

### TC-009: Lookup booking by reference via API
**Category**: Happy Path
**Priority**: P1
**Preconditions**: User is authenticated; user has a booking with a known `bookingRef`
**Steps**:
1. `GET /api/bookings/ref/:ref` with valid JWT, own ref
**Expected Results**: 200; full booking data including nested `event`
**Business Rule**: `GET /api/bookings/ref/:ref`
**Suggested Layer**: API

---

## Business Rules

### TC-100: FIFO pruning — 10th booking replaces oldest booking from a different event
**Category**: Business Rule
**Priority**: P0
**Preconditions**: User has exactly 9 bookings spanning ≥2 events
**Steps**:
1. Note the oldest booking's id (for a different event than the next booking)
2. `POST /api/bookings` for a different event (the 10th)
3. `GET /api/bookings`
**Expected Results**: Count stays at 9; the oldest booking is gone; the new booking is present
**Business Rule**: `findOldestUserBookingExcludingEvent` is tried first in `createBooking`
**Suggested Layer**: API

---

### TC-101: FIFO pruning — same-event fallback permanently burns a seat
**Category**: Business Rule
**Priority**: P1
**Preconditions**: User has exactly 9 bookings, all for the same dynamic event; seats remain
**Steps**:
1. `POST /api/bookings` for the same event (10th)
2. `GET /api/events/:id`
**Expected Results**: Oldest booking deleted; new booking created; `availableSeats` is permanently decremented by the new booking's `quantity` via `eventRepository.decrementSeats`
**Business Rule**: `sameEventFallback` branch in `createBooking`
**Suggested Layer**: API

---

### TC-102: Booking reference first character matches event title's first character
**Category**: Business Rule
**Priority**: P0
**Preconditions**: Event with a known title exists (e.g. "Tech Conference Bangalore")
**Steps**:
1. Book the event
2. Read `bookingRef`
**Expected Results**: `bookingRef` matches `^T-[A-Z0-9]{6}$` (uppercase first letter of the title, hyphen, 6 alphanumerics)
**Business Rule**: `randomRef`: `prefix = eventTitle[0].toUpperCase()`
**Suggested Layer**: API / E2E

---

### TC-103: Refund eligibility — single-ticket booking is eligible
**Category**: Business Rule
**Priority**: P0
**Preconditions**: Booking with `quantity = 1`
**Steps**:
1. Open booking detail, click "Check eligibility for refund?"
2. Wait for the spinner to resolve (~4s)
**Expected Results**: `#refund-result` shows "Eligible for refund. Single-ticket bookings qualify for a full refund."
**Business Rule**: Client-only logic: `quantity === 1` → eligible
**Suggested Layer**: E2E

---

### TC-104: Refund eligibility — multi-ticket booking is NOT eligible
**Category**: Business Rule
**Priority**: P0
**Preconditions**: Booking with `quantity > 1` (e.g. 3)
**Steps**:
1. Open booking detail, click "Check eligibility for refund?"
2. Wait ~4s
**Expected Results**: `#refund-result` shows "Not eligible for refund. Group bookings (3 tickets) are non-refundable." with the correct count interpolated
**Business Rule**: Client-only logic: `quantity > 1` → ineligible
**Suggested Layer**: E2E

---

### TC-105: Refund eligibility spinner displays for ~4 seconds
**Category**: Business Rule
**Priority**: P1
**Preconditions**: On a booking detail page, refund status idle
**Steps**:
1. Click "Check eligibility for refund?"
2. Observe `#refund-spinner` immediately, then `#refund-result` after a delay
**Expected Results**: Spinner visible immediately; result appears only after the `setTimeout(…, 4000)`; no backend call is made (purely client-side, no network request for this action)
**Business Rule**: `RefundEligibility` component
**Suggested Layer**: E2E / Component

---

### TC-106: Total price is calculated as price × quantity
**Category**: Business Rule
**Priority**: P0
**Preconditions**: Event with known price (e.g. $1499)
**Steps**:
1. Book 3 tickets
2. Open booking detail
**Expected Results**: "Total Paid" shows $4,497; API's `totalPrice` equals `event.price × quantity`
**Business Rule**: `totalPrice = parseFloat(event.price) * data.quantity`
**Suggested Layer**: API / E2E

---

### TC-107: Bookings list request uses limit=10, independent of the 9-booking cap
**Category**: Business Rule
**Priority**: P2
**Preconditions**: User has up to 9 bookings (the max allowed)
**Steps**:
1. Navigate to `/bookings`
2. Inspect the underlying `GET /api/bookings?...` request
**Expected Results**: Frontend requests `limit: 10` (see `useBookings({ page, limit: 10 })`); since the account-wide max is 9 bookings, all bookings always fit on page 1 and pagination controls never appear for a single user in normal use
**Business Rule**: Rule 4 (max 9 bookings) combined with frontend's fixed page size of 10
**Suggested Layer**: Component / API

---

### TC-108: Cancelling a booking restores computed seat availability for dynamic events
**Category**: Business Rule
**Priority**: P1
**Preconditions**: User owns a dynamic event with a booking on it
**Steps**:
1. Note current computed `availableSeats` (`totalSeats - sum(user's booked quantities)`)
2. Cancel the booking
3. Re-fetch the event
**Expected Results**: `availableSeats` increases by the cancelled booking's quantity — with no explicit "restore" step needed, because the field is computed live
**Business Rule**: Rule 6 — seat availability is computed, not stored, for dynamic events
**Suggested Layer**: API / E2E

---

### TC-109: Customer phone validation accepts only digits, +, -, spaces and parentheses, min length 10
**Category**: Business Rule
**Priority**: P1
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerPhone: "+91 98765 43210"` (valid)
2. `POST /api/bookings` with `customerPhone: "call-me-plz"` (letters, invalid)
**Expected Results**: First request passes phone validation; second fails with 400 "Customer phone must contain only digits and +, -, spaces, or parentheses"
**Business Rule**: `bookingValidator.js` — `matches(/^[0-9+\-\s()]+$/)`
**Suggested Layer**: API

---

### TC-110: Ticket quantity stepper is capped client-side at min(10, event.availableSeats)
**Category**: Business Rule
**Priority**: P1
**Preconditions**: An event has fewer than 10 seats available (e.g. 4)
**Steps**:
1. Open the event's detail page
2. Click "+" repeatedly past the seat count
**Expected Results**: The "+" button disables once quantity reaches `min(10, availableSeats)` (4 in this case), never exceeding either the global 10-ticket cap or the event's remaining seats
**Business Rule**: `maxQty = Math.min(10, event.availableSeats)` in `BookingForm`
**Suggested Layer**: Component / E2E

---

## Security

### TC-200: Cross-user booking detail access shows "Access Denied" (UI)
**Category**: Security
**Priority**: P0
**Preconditions**: Two accounts (`rahulshetty1@gmail.com`, `rahulshetty1@yahoo.com`); User A has a booking
**Steps**:
1. Log in as User A, book, note booking id
2. Clear localStorage, log in as User B
3. Navigate to `/bookings/:userA_booking_id`
**Expected Results**: `EmptyState` renders "Access Denied" / "You are not authorized to view this booking."
**Business Rule**: Rule 2; frontend checks `error.status === 403`
**Suggested Layer**: E2E

---

### TC-201: Cross-user `GET /api/bookings/:id` returns 403
**Category**: Security
**Priority**: P0
**Preconditions**: User A has a booking; User B has a valid JWT
**Steps**:
1. `GET /api/bookings/:userA_booking_id` with User B's JWT
**Expected Results**: HTTP 403, `"You are not authorized to view this booking"`
**Business Rule**: `getBookingById` uses an unfiltered lookup + explicit ownership check → `ForbiddenError`
**Suggested Layer**: API

---

### TC-202: Cross-user `DELETE /api/bookings/:id` returns 404, NOT 403 ⚠️
**Category**: Security
**Priority**: P0
**Preconditions**: User A has a booking; User B has a valid JWT
**Steps**:
1. `DELETE /api/bookings/:userA_booking_id` with User B's JWT
2. Inspect the status code and message
3. Confirm (as User A) that the booking still exists
**Expected Results**: HTTP **404** with `"Booking with id <id> not found"` — **not** 403. The booking is not deleted. This contradicts the documented rule "cross-user booking access returns 403" — `cancelBooking` looks the booking up with `bookingRepository.findById(id, userId)`, which already filters by `userId`, so a foreign booking is indistinguishable from a non-existent one.
**Business Rule**: Discovered code behavior in `bookingService.cancelBooking` (see discrepancy #1 above)
**Suggested Layer**: API

---

### TC-203: Unauthenticated `GET /api/bookings` returns 401
**Category**: Security
**Priority**: P0
**Preconditions**: No JWT
**Steps**:
1. `GET /api/bookings` with no Authorization header
**Expected Results**: HTTP 401 "Unauthorized"
**Business Rule**: `authMiddleware` on all `/api/bookings` routes
**Suggested Layer**: API

---

### TC-204: Unauthenticated `GET /api/bookings/:id` returns 401
**Category**: Security
**Priority**: P0
**Preconditions**: No JWT
**Steps**:
1. `GET /api/bookings/:id` with no Authorization header
**Expected Results**: HTTP 401
**Business Rule**: `authMiddleware`
**Suggested Layer**: API

---

### TC-205: Unauthenticated `DELETE /api/bookings` (clear all) returns 401
**Category**: Security
**Priority**: P0
**Preconditions**: No JWT
**Steps**:
1. `DELETE /api/bookings` with no Authorization header
**Expected Results**: HTTP 401
**Business Rule**: `authMiddleware`
**Suggested Layer**: API

---

### TC-206: Cross-user `GET /api/bookings/ref/:ref` returns 403
**Category**: Security
**Priority**: P1
**Preconditions**: User A has a booking with a known ref; User B has a valid JWT
**Steps**:
1. `GET /api/bookings/ref/:userA_ref` with User B's JWT
**Expected Results**: HTTP 403, `"You do not own this booking"`
**Business Rule**: `getBookingByRef` ownership check
**Suggested Layer**: API

---

### TC-207: Unauthenticated `POST /api/bookings` returns 401
**Category**: Security
**Priority**: P1
**Preconditions**: No JWT
**Steps**:
1. `POST /api/bookings` with a valid body, no Authorization header
**Expected Results**: HTTP 401; booking is not created
**Business Rule**: `authMiddleware`
**Suggested Layer**: API

---

### TC-208: Unauthenticated `DELETE /api/bookings/:id` returns 401
**Category**: Security
**Priority**: P1
**Preconditions**: No JWT
**Steps**:
1. `DELETE /api/bookings/:id` with no Authorization header
**Expected Results**: HTTP 401
**Business Rule**: `authMiddleware`
**Suggested Layer**: API

---

### TC-209: Booking another user's dynamic (private) event returns 404
**Category**: Security
**Priority**: P1
**Preconditions**: User A owns a non-static event; User B has a valid JWT
**Steps**:
1. As User B, `POST /api/bookings` with `eventId` of User A's private dynamic event
**Expected Results**: HTTP 404 `"Event with id <id> not found"` — `eventRepository.findById` only matches `isStatic: true OR userId: <requester>`, so User B cannot even discover the event exists
**Business Rule**: Per-user event sandbox isolation applied to the booking creation path
**Suggested Layer**: API

---

### TC-210: `userId` in the request body is ignored — booking is always attributed to the JWT's user
**Category**: Security
**Priority**: P2
**Preconditions**: User B has a valid JWT
**Steps**:
1. As User B, `POST /api/bookings` with a body that includes `"userId": <userA_id>` alongside valid booking fields
**Expected Results**: Booking is created under User B (`req.user.userId` from the JWT), not the spoofed `userId` field; `createBooking(data, userId)` only ever uses the controller-supplied `userId`
**Business Rule**: Controller passes `req.user.userId`, independent of request body
**Suggested Layer**: API

---

## Negative / Error

### TC-300: Navigating to a non-existent booking id shows "Booking not found"
**Category**: Negative
**Priority**: P1
**Preconditions**: User is logged in
**Steps**:
1. Navigate to `/bookings/99999999`
**Expected Results**: `EmptyState` "Booking not found" / "This booking doesn't exist or may have been cancelled." with "View My Bookings" button
**Business Rule**: `getBookingById` → `NotFoundError` → 404; frontend's non-403 branch
**Suggested Layer**: E2E

---

### TC-301: `GET /api/bookings/:id` with a non-existent id returns 404
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated
**Steps**:
1. `GET /api/bookings/99999999`
**Expected Results**: HTTP 404, `"Booking with id 99999999 not found"`
**Business Rule**: `getBookingById` — `NotFoundError`
**Suggested Layer**: API

---

### TC-302: Creating a booking with insufficient personal seats returns 400
**Category**: Negative
**Priority**: P0
**Preconditions**: User's computed personal availability for an event is less than the requested quantity
**Steps**:
1. `POST /api/bookings` requesting more tickets than `personalAvailable`
**Expected Results**: HTTP 400, `"Only <N> seat(s) available, but <M> requested"`; no booking row is created
**Business Rule**: `InsufficientSeatsError` when `personalAvailable < quantity`
**Suggested Layer**: API

---

### TC-303: Creating a booking for a non-existent event returns 404
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated; user has fewer than 9 existing bookings
**Steps**:
1. `POST /api/bookings` with `eventId: 99999999`
**Expected Results**: HTTP 404, `"Event with id 99999999 not found"`; no booking created
**Business Rule**: Event lookup fails → `NotFoundError`
**Suggested Layer**: API

---

### TC-304: Creating a booking with missing required fields returns 400
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` omitting `customerName`, `customerEmail`, or `customerPhone` in turn
**Expected Results**: HTTP 400 `"Validation failed"` with a `details` array naming the missing field(s); no booking created
**Business Rule**: `validateCreateBooking` express-validator chain
**Suggested Layer**: API

---

### TC-305: Creating a booking with quantity 0 or negative returns 400
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `quantity: 0`
2. `POST /api/bookings` with `quantity: -1`
**Expected Results**: Both HTTP 400, "Quantity must be an integer between 1 and 10"
**Business Rule**: `isInt({ min: 1, max: 10 })`
**Suggested Layer**: API

---

### TC-306: Creating a booking with quantity > 10 returns 400
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `quantity: 11`
**Expected Results**: HTTP 400, same validation message as TC-305
**Business Rule**: `isInt({ min: 1, max: 10 })`
**Suggested Layer**: API

---

### TC-307: Cancelling an already-cancelled booking a second time returns 404
**Category**: Negative
**Priority**: P1
**Preconditions**: User is authenticated; owns a booking
**Steps**:
1. `DELETE /api/bookings/:id` (succeeds)
2. `DELETE /api/bookings/:id` again
**Expected Results**: First call 200; second call 404 `"Booking with id <id> not found"`
**Business Rule**: `cancelBooking` — booking no longer found via `findById`
**Suggested Layer**: API

---

### TC-308: Bookings page shows an error state when the server is unreachable
**Category**: Negative
**Priority**: P2
**Preconditions**: Backend down or returning 500
**Steps**:
1. Navigate to `/bookings`
**Expected Results**: "Couldn't load bookings" / "Failed to connect to the server. Please try again." with a "Retry" button
**Business Rule**: `isError` branch in `BookingsContent`
**Suggested Layer**: Component / E2E

---

### TC-309: Booking creation failing with "event not found", at the 9-booking limit, still permanently deletes the oldest booking ⚠️
**Category**: Negative
**Priority**: P0
**Preconditions**: User has exactly 9 bookings (at the FIFO limit)
**Steps**:
1. Note the oldest booking's id
2. `POST /api/bookings` with a non-existent `eventId` (passes all express-validator checks, since it only validates shape, not existence)
3. Observe the 404 response
4. `GET /api/bookings` and check whether the previously-noted oldest booking still exists
**Expected Results**: Response is 404 `"Event with id <id> not found"` as expected — **but** the user's oldest booking has already been deleted by the FIFO-pruning step, which runs *before* the event-existence check in `createBooking`. Net effect: the user ends this flow with only 8 bookings and no new one — silent data loss on a failed request.
**Business Rule**: Discovered code-ordering bug in `bookingService.createBooking` (see discrepancy #2 above)
**Suggested Layer**: API

---

### TC-310: Booking creation failing with "insufficient seats", at the 9-booking limit, still permanently deletes the oldest booking ⚠️
**Category**: Negative
**Priority**: P0
**Preconditions**: User has exactly 9 bookings (at the FIFO limit); target event has fewer personally-available seats than requested
**Steps**:
1. Note the oldest booking's id
2. `POST /api/bookings` for a valid, existing event, requesting more tickets than `personalAvailable`
3. Observe the 400 response
4. `GET /api/bookings` and check whether the previously-noted oldest booking still exists
**Expected Results**: Response is 400 `InsufficientSeatsError` as expected — **but** the oldest booking was already deleted during FIFO pruning, which runs before the seat-availability check. User loses a booking and gains nothing.
**Business Rule**: Same root cause as TC-309 — pruning occurs before both the event-existence and seat-availability checks
**Suggested Layer**: API

---

### TC-311: Customer phone containing only letters fails validation
**Category**: Negative
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerPhone: "abcdefghij"` (10 characters, no digits)
**Expected Results**: HTTP 400, "Customer phone must contain only digits and +, -, spaces, or parentheses"
**Business Rule**: `matches(/^[0-9+\-\s()]+$/)`
**Suggested Layer**: API

---

### TC-312: Invalid customer email format returns 400
**Category**: Negative
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerEmail: "not-an-email"`
**Expected Results**: HTTP 400, "Customer email must be a valid email address"
**Business Rule**: `isEmail()` validator
**Suggested Layer**: API

---

### TC-313: Customer name shorter than 2 characters returns 400
**Category**: Negative
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerName: "A"`
**Expected Results**: HTTP 400, "Customer name must be at least 2 characters"
**Business Rule**: `isLength({ min: 2 })`
**Suggested Layer**: API

---

### TC-314: Non-integer `eventId` (string or decimal) returns 400
**Category**: Negative
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `eventId: "abc"`
2. `POST /api/bookings` with `eventId: 1.5`
**Expected Results**: Both HTTP 400, "Event ID must be a positive integer"
**Business Rule**: `isInt({ min: 1 })` on `eventId`
**Suggested Layer**: API

---

### TC-315: Clearing all bookings when the user already has zero bookings is a safe no-op
**Category**: Negative
**Priority**: P2
**Preconditions**: User has zero bookings
**Steps**:
1. `DELETE /api/bookings`
**Expected Results**: HTTP 200, `"0 booking(s) cleared"`; no error
**Business Rule**: `deleteAllForUser` with an empty set returns `{ count: 0 }`
**Suggested Layer**: API

---

## Edge Cases

### TC-400: Exactly 9 bookings — adding a 10th prunes the oldest from a different event (preferred)
**Category**: Edge Case
**Priority**: P0
**Preconditions**: User has exactly 9 bookings across multiple events
**Steps**:
1. Note the oldest booking id for an event different from the one about to be booked
2. Create a 10th booking for Event X
**Expected Results**: Count stays at 9; oldest different-event booking is gone; new booking present
**Business Rule**: `findOldestUserBookingExcludingEvent` preference
**Suggested Layer**: API

---

### TC-401: Exactly 9 bookings all for the same event — 10th triggers the same-event fallback and burns a seat
**Category**: Edge Case
**Priority**: P1
**Preconditions**: User has 9 bookings, all for Event X
**Steps**:
1. Create a 10th booking for Event X
2. Re-fetch Event X
**Expected Results**: Oldest booking removed; new booking created; `availableSeats` permanently decremented by the new quantity
**Business Rule**: `sameEventFallback = true` path
**Suggested Layer**: API

---

### TC-402: Booking with quantity = 1 (global minimum)
**Category**: Edge Case
**Priority**: P1
**Preconditions**: Event has ≥1 available seat
**Steps**:
1. Leave quantity at 1, submit booking
**Expected Results**: Booking created with `quantity: 1`; "−" button disabled at 1
**Business Rule**: Quantity lower bound
**Suggested Layer**: E2E

---

### TC-403: Booking with quantity = 10 (global maximum)
**Category**: Edge Case
**Priority**: P1
**Preconditions**: Event has ≥10 available seats
**Steps**:
1. Click "+" until quantity reaches 10, submit
**Expected Results**: Booking created with `quantity: 10`; "+" button disabled at 10
**Business Rule**: Quantity upper bound
**Suggested Layer**: E2E

---

### TC-404: Refund eligibility boundary — quantity = 2 is the first ineligible value
**Category**: Edge Case
**Priority**: P1
**Preconditions**: Booking with `quantity = 2`
**Steps**:
1. Check refund eligibility
**Expected Results**: "Not eligible for refund. Group bookings (2 tickets) are non-refundable."
**Business Rule**: Threshold is strictly `quantity === 1`
**Suggested Layer**: E2E

---

### TC-405: Booking reference uniqueness — collision retry and timestamp fallback
**Category**: Edge Case
**Priority**: P3
**Preconditions**: Many bookings share the same event-title prefix (stress scenario)
**Steps**:
1. Generate many bookings for events starting with the same letter
2. Verify all `bookingRef` values are unique
**Expected Results**: No duplicate refs; after 10 failed random attempts, `generateUniqueRef` falls back to a `Date.now().toString(36)`-based suffix
**Business Rule**: `generateUniqueRef` retry loop
**Suggested Layer**: Unit

---

### TC-406: Clear all bookings when exactly one booking exists
**Category**: Edge Case
**Priority**: P2
**Preconditions**: User has exactly 1 booking
**Steps**:
1. Clear all bookings
**Expected Results**: Booking deleted; empty state shown; API message "1 booking(s) cleared"
**Business Rule**: `deleteAllForUser` count
**Suggested Layer**: API / E2E

---

### TC-407: API pagination — page 2 with partial results
**Category**: Edge Case
**Priority**: P3
**Preconditions**: More bookings exist than fit on one page (possible via a small `limit` query param even with ≤9 total bookings)
**Steps**:
1. `GET /api/bookings?page=2&limit=5` with 9 bookings total
**Expected Results**: `pagination.page = 2`; `data` contains the remaining 4 bookings
**Business Rule**: `bookingService.getBookings` pagination math
**Suggested Layer**: API

---

### TC-408: Event title starting with a digit — booking ref prefix is that digit
**Category**: Edge Case
**Priority**: P3
**Preconditions**: An event titled e.g. "100 Days Festival" exists
**Steps**:
1. Book the event
**Expected Results**: `bookingRef` matches `^1-[A-Z0-9]{6}$` — `.toUpperCase()` on a digit is a no-op
**Business Rule**: `randomRef` prefix derivation
**Suggested Layer**: API / Unit

---

### TC-409: Customer phone exactly 10 characters (boundary) is accepted
**Category**: Edge Case
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerPhone: "9876543210"` (exactly 10 digits)
**Expected Results**: Passes validation (≥10 required); booking created if other fields valid
**Business Rule**: `isLength({ min: 10 })`
**Suggested Layer**: API

---

### TC-410: Customer name exactly 2 characters (boundary) is accepted
**Category**: Edge Case
**Priority**: P2
**Preconditions**: User is authenticated
**Steps**:
1. `POST /api/bookings` with `customerName: "Jo"`
**Expected Results**: Passes validation
**Business Rule**: `isLength({ min: 2 })`
**Suggested Layer**: API

---

### TC-411: Booking exactly the last available seat succeeds; one more fails
**Category**: Edge Case
**Priority**: P1
**Preconditions**: Event's `personalAvailable` computed count is exactly 1
**Steps**:
1. `POST /api/bookings` with `quantity: 1` → expect success
2. Immediately `POST /api/bookings` again with `quantity: 1` for the same event
**Expected Results**: First booking succeeds (seats now 0 for this user); second booking fails with 400 "Only 0 seat(s) available, but 1 requested"
**Business Rule**: `personalAvailable < quantity` boundary in `createBooking`
**Suggested Layer**: API

---

### TC-412: Repeated same-event FIFO fallback does not drive `availableSeats` negative (exploratory)
**Category**: Edge Case
**Priority**: P2
**Preconditions**: User is at the 9-booking limit, all for the same dynamic event, repeatedly re-triggering the same-event fallback
**Steps**:
1. Repeatedly create new bookings for the same event while staying at the 9-booking cap, each one triggering `sameEventFallback` and a permanent `decrementSeats` call
2. After several iterations, check the event's raw `availableSeats` DB value
**Expected Results**: Document actual behavior — `decrementSeats` uses an unguarded Prisma `decrement` with no floor check, so repeated fallbacks could in principle drive the stored `availableSeats` below 0. Flag any negative value as a bug to report, since `totalSeats - availableSeats` would then misrepresent true consumption.
**Business Rule**: `eventRepository.decrementSeats` has no lower-bound guard
**Suggested Layer**: API

---

## UI State

### TC-500: Bookings list shows skeleton loading state while fetching
**Category**: UI State
**Priority**: P1
**Preconditions**: Navigating to `/bookings` on a slow network
**Steps**:
1. Throttle network, navigate to `/bookings`
**Expected Results**: 5 `BookingCardSkeleton` placeholders shown while `isLoading`
**Business Rule**: `isLoading` branch in `BookingsContent`
**Suggested Layer**: Component / E2E

---

### TC-501: Bookings list shows empty state when the user has no bookings
**Category**: UI State
**Priority**: P1
**Preconditions**: Zero bookings
**Steps**:
1. Navigate to `/bookings`
**Expected Results**: "No bookings yet" / "You haven't booked any events yet..." with "Browse Events" → `/events`
**Business Rule**: `bookings.length === 0` branch
**Suggested Layer**: E2E / Component

---

### TC-502: Booking detail page shows a loading spinner while fetching
**Category**: UI State
**Priority**: P3
**Preconditions**: Slow network
**Steps**:
1. Navigate to `/bookings/:id` with throttled network
**Expected Results**: Full-page `Spinner size="lg"` while `isLoading`
**Business Rule**: `isLoading` branch in `BookingDetailPage`
**Suggested Layer**: Component

---

### TC-503: Cancel confirmation dialog appears before deletion
**Category**: UI State
**Priority**: P0
**Preconditions**: On a booking detail page
**Steps**:
1. Click "Cancel Booking"
**Expected Results**: `ConfirmDialog` appears, title "Cancel this booking?", description naming the booking ref and seat count, "Yes, cancel it" and "Cancel" buttons; no API call made yet
**Business Rule**: Two-step confirmation
**Suggested Layer**: Component / E2E

---

### TC-504: Dismissing the cancel dialog without confirming does not cancel
**Category**: UI State
**Priority**: P1
**Preconditions**: Cancel dialog is open
**Steps**:
1. Click the dialog's "Cancel" button (not "Yes, cancel it")
**Expected Results**: Dialog closes; booking remains; no `DELETE` request is sent
**Business Rule**: `onClose` sets `confirm = false`; `onConfirm`/`handleCancel` only fires on explicit confirm
**Suggested Layer**: E2E

---

### TC-505: Booking detail breadcrumb displays the booking reference
**Category**: UI State
**Priority**: P3
**Preconditions**: Valid booking detail page
**Steps**:
1. Observe breadcrumb
**Expected Results**: "My Bookings / {bookingRef}" with the ref in monospace
**Business Rule**: Breadcrumb binds to `booking.bookingRef`
**Suggested Layer**: E2E

---

### TC-506: Cancel from the detail page — success toast and redirect to `/bookings`
**Category**: UI State
**Priority**: P0
**Preconditions**: On a booking detail page, confirming cancellation
**Steps**:
1. Confirm cancellation
**Expected Results**: Success toast "Booking cancelled successfully"; `router.push('/bookings')` fires
**Business Rule**: `onSuccess` callback in `BookingDetailPage.handleCancel`
**Suggested Layer**: E2E

---

### TC-507: "Clear all bookings" shows "Clearing…" and disables while the request is in flight
**Category**: UI State
**Priority**: P2
**Preconditions**: User has bookings; slow network
**Steps**:
1. Click "Clear all bookings", accept the native confirm dialog
2. Observe the button while the request is pending
**Expected Results**: Button text becomes "Clearing…", `disabled`, at 50% opacity
**Business Rule**: `clearing` state in `BookingsContent`
**Suggested Layer**: Component / E2E

---

### TC-508: Refund "Check eligibility" entry point disappears once a result is shown
**Category**: UI State
**Priority**: P2
**Preconditions**: Refund status idle
**Steps**:
1. Click "Check eligibility for refund?"
2. Wait for the result
**Expected Results**: Status machine `idle → checking → eligible|ineligible`; the original button, then the spinner, are each replaced in turn — never shown simultaneously
**Business Rule**: `RefundEligibility` state machine
**Suggested Layer**: Component / E2E

---

### TC-509: Booking detail shows "Access Denied" (not "Booking not found") specifically for 403 responses
**Category**: UI State
**Priority**: P0
**Preconditions**: Another user's booking id is known
**Steps**:
1. As a different user, navigate to `/bookings/:otherUsersBookingId`
**Expected Results**: `EmptyState` title is "Access Denied" with "You are not authorized to view this booking." — distinct from the generic "Booking not found" state used for 404s
**Business Rule**: Frontend differentiates on `error.status === 403`
**Suggested Layer**: E2E

---

### TC-510: Bookings list pagination controls render only when `totalPages > 1`
**Category**: UI State
**Priority**: P3
**Preconditions**: API response has `pagination.totalPages > 1` (requires a crafted/low `limit`, since the 9-booking cap rarely exceeds the default page size)
**Steps**:
1. Navigate to `/bookings` with a response where `totalPages > 1`
2. Click to the next page
**Expected Results**: `Pagination` renders with correct `currentPage`/`totalPages`; clicking advances the URL to `?page=2` and loads the next page
**Business Rule**: Pagination driven by API response
**Suggested Layer**: Component / E2E

---

### TC-511: No sandbox/limit banner is present on `/bookings` ⚠️
**Category**: UI State
**Priority**: P2
**Preconditions**: User has several bookings (e.g. 7–9, near or at the limit)
**Steps**:
1. Navigate to `/bookings` with 7, 8, and 9 bookings respectively
2. Search the page for any sandbox/limit warning text
**Expected Results**: No such banner exists anywhere on `/bookings` at any booking count — this contradicts `business-rules.md` §5, which claims a "conditional banner" on the bookings page. Only `/events` has a sandbox banner (`getByText(/sandbox holds up to/i)`). This test documents the actual (lack of) behavior so the discrepancy isn't silently "fixed" by a future unrelated change, or silently re-introduced as a flaky assumption in other tests.
**Business Rule**: Discovered absence vs. documented rule (see discrepancy #3 above)
**Suggested Layer**: E2E

---

### TC-512: "Clear all bookings" is rendered even with zero bookings or during loading/error states
**Category**: UI State
**Priority**: P2
**Preconditions**: User has zero bookings, or the page is mid-load/erroring
**Steps**:
1. Navigate to `/bookings` with zero bookings
2. Observe whether "Clear all bookings" is visible in the header
**Expected Results**: The link/button is visible regardless of loading, error, or empty state, because it lives in the always-rendered header `div`, not inside any conditional branch; clicking it with zero bookings is a safe no-op (see TC-315)
**Business Rule**: Discovered: not gated on `bookings.length > 0` (see discrepancy #4 above)
**Suggested Layer**: Component / E2E

---

### TC-513: Card-level cancel (list page) does not redirect; detail-page cancel does
**Category**: UI State
**Priority**: P2
**Preconditions**: User has a booking visible on `/bookings`
**Steps**:
1. Cancel a booking directly from its card on `/bookings` (not via the detail page)
2. Observe the URL after the success toast
**Expected Results**: Success toast appears; URL remains `/bookings` (`BookingCard.handleCancel`'s `onSuccess` only closes the dialog and toasts — it never calls `router.push`); contrast with TC-506 where the detail page explicitly redirects
**Business Rule**: Discovered behavior difference between `BookingCard.jsx` and `bookings/[id]/page.tsx` cancel handlers (see discrepancy #5 above)
**Suggested Layer**: E2E

---

### TC-514: Cancel error on the detail page shows an error toast and keeps the user on the page
**Category**: UI State
**Priority**: P2
**Preconditions**: A booking that will fail to cancel (e.g. already deleted in another tab, or a 500 is simulated)
**Steps**:
1. Trigger a cancel that the backend rejects
2. Observe toast and resulting page
**Expected Results**: Error toast shows `err.message` from the API; `ConfirmDialog` closes (`setConfirm(false)`); user remains on `/bookings/:id` — no redirect on error, unlike the success path
**Business Rule**: `onError` callback in both `BookingCard` and `BookingDetailPage` cancel handlers
**Suggested Layer**: E2E
