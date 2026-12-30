import { test, expect } from '@playwright/test';

const BASE_URL      = 'https://eventhub.rahulshettyacademy.com';
const USER_EMAIL    = 'rahulshetty1@gmail.com';
const USER_PASSWORD = 'Magiclife1!';

// ── Helpers ────────────────────────────────────────────────────────────────────

async function login(page) {
  await page.goto(`${BASE_URL}/login`);
  await page.getByPlaceholder('you@email.com').fill(USER_EMAIL);
  await page.getByLabel('Password').fill(USER_PASSWORD);
  await page.locator('#login-btn').click();
  // Home page loads after login — "Browse Events" hero link confirms successful auth
  await expect(page.getByRole('link', { name: /Browse Events/i }).first()).toBeVisible();
}

/**
 * Books the first non-sold-out event on the events page.
 * Returns { bookingRef, eventTitle } read from the confirmation card.
 * Precondition: caller must already be logged in.
 */
async function bookFirstAvailableEvent(page) {
  await page.goto(`${BASE_URL}/events`);

  const availableCard = page.getByTestId('event-card').filter({ hasNotText: /sold out/i }).first();
  await expect(availableCard).toBeVisible();

  const eventTitle = (await availableCard.locator('h3').textContent())?.trim() ?? '';
  console.log(`Booking event: "${eventTitle}"`);

  await availableCard.getByTestId('book-now-btn').click();
  await expect(page).toHaveURL(/\/events\/\d+/);

  // Fill the booking form (quantity left at default of 1)
  await page.getByLabel('Full Name').fill('Test User');
  await page.getByTestId('customer-email').fill('testuser@example.com');
  await page.getByPlaceholder('+91 98765 43210').fill('9876543210');
  await page.locator('#confirm-booking').click();

  // Confirmation card replaces the form in place (no navigation)
  const refEl = page.locator('.booking-ref').first();
  await expect(refEl).toBeVisible();
  const bookingRef = (await refEl.textContent())?.trim() ?? '';
  console.log(`Booking confirmed. Ref: ${bookingRef}`);

  return { bookingRef, eventTitle };
}

// ── Test Suite ─────────────────────────────────────────────────────────────────

test.describe('Booking Flow — Core Happy Paths', () => {

  // TC-003 ───────────────────────────────────────────────────────────────────
  test('TC-003: creates a booking end-to-end from the event detail page', async ({ page }) => {
    // -- Step 1: Log in --
    await login(page);

    // -- Step 2: Book the first available event (navigates to /events/:id, fills form, confirms) --
    const { bookingRef, eventTitle } = await bookFirstAvailableEvent(page);

    // -- Step 3: Assert the confirmation card shows the expected booking details --
    await expect(page.getByText('Booking Confirmed!')).toBeVisible();
    await expect(page.locator('.booking-ref').first()).toHaveText(bookingRef);
    await expect(page.getByText('Test User')).toBeVisible();

    // -- Step 4: Assert booking reference format — first letter of event title, uppercase, + 6 alphanumerics --
    const expectedPrefix = eventTitle[0].toUpperCase();
    expect(bookingRef).toMatch(new RegExp(`^${expectedPrefix}-[A-Z0-9]{6}$`));

    // -- Step 5: Assert post-booking navigation links are present --
    await expect(page.getByRole('link', { name: 'View My Bookings' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Browse More Events' })).toBeVisible();
  });

  // TC-001 ───────────────────────────────────────────────────────────────────
  test('TC-001: displays the booking on the bookings list page', async ({ page }) => {
    // -- Step 1: Log in and create a booking to guarantee at least one exists --
    await login(page);
    const { bookingRef, eventTitle } = await bookFirstAvailableEvent(page);

    // -- Step 2: Navigate to /bookings --
    await page.goto(`${BASE_URL}/bookings`);

    // -- Step 3: Assert the booking card shows the expected summary data --
    const card = page.getByTestId('booking-card').filter({ hasText: bookingRef });
    await expect(card).toBeVisible();
    await expect(card).toContainText(eventTitle);
    await expect(card).toContainText('confirmed');
    await expect(card).toContainText(bookingRef);
    await expect(card).toContainText('1 ticket');
    await expect(card.getByRole('link', { name: 'View Details' })).toBeVisible();
  });

  // TC-002 ───────────────────────────────────────────────────────────────────
  test('TC-002: shows all sections on the booking detail page', async ({ page }) => {
    // -- Step 1: Log in and create a booking --
    await login(page);
    const { bookingRef, eventTitle } = await bookFirstAvailableEvent(page);

    // -- Step 2: Navigate to /bookings and open the new booking's detail page --
    await page.goto(`${BASE_URL}/bookings`);
    const card = page.getByTestId('booking-card').filter({ hasText: bookingRef });
    await card.getByRole('link', { name: 'View Details' }).click();
    await expect(page).toHaveURL(/\/bookings\/\d+/);

    // -- Step 3: Assert the breadcrumb and header both show the booking reference --
    await expect(page.getByText(bookingRef).first()).toBeVisible();

    // -- Step 4: Assert the Event Details section --
    await expect(page.getByText('Event Details')).toBeVisible();
    await expect(page.getByRole('heading', { name: eventTitle })).toBeVisible();

    // -- Step 5: Assert the Customer Details section --
    await expect(page.getByText('Customer Details')).toBeVisible();
    await expect(page.getByText('Test User')).toBeVisible();
    await expect(page.getByText('testuser@example.com')).toBeVisible();

    // -- Step 6: Assert the Payment Summary section --
    await expect(page.getByText('Payment Summary')).toBeVisible();
    await expect(page.getByText('Total Paid')).toBeVisible();

    // -- Step 7: Assert the Refund section entry point is present --
    await expect(page.getByText('Refund', { exact: true })).toBeVisible();
    await expect(page.locator('#check-refund-btn')).toBeVisible();

    // -- Step 8: Assert the Booking Information section shows the numeric id --
    await expect(page.getByText('Booking Information')).toBeVisible();
    await expect(page.getByText('Booked on')).toBeVisible();
  });

});
