# D'Kandang Kudo — Riding lessons

## Paid student calendar

Use the existing web app and payment trigger owner. Keep the same deployment URL. The portal is part of Code.gs. Deploy it before publishing the new website. The deployment steps below include the required private properties.

- Set DKK_ADMIN_EMAIL and optionally DKK_ADMIN_CALENDAR_ID (defaults to the admin email) in Script Properties. The owner needs calendar write access. Use a dedicated stable calendar. Unrelated events block the entire overlapping hour.
- Run setupPaidRides as owner. Approve Sheets, Calendar, email and trigger access. Set the spreadsheet and script to Asia/Kuala_Lumpur for consistent display. Confirm one syncDkkPayments trigger runs every five minutes. Deploy as owner with web access for anyone so students can use their email codes. Keep the sheet private.
- A verified new student-package order provides one login per unique rider email. The payer receives the order receipt, and riders with other addresses receive separate invitations. A rider with the payer email uses the receipt link. Codes expire after ten minutes and five guesses. Sessions expire in an hour or earlier if Google evicts the cache.
- Credits per rider are 1 for a single class, 5 or 10 for lessons. All purchases under the same rider email appear in one account. Historical orders are excluded to avoid restoring spent credits. Reconcile any existing balances separately before transferring them. Refresh old forms before purchase. Previously paid legacy packages keep their original credit rules.
- Riding Bookings Z–AB tracks delivery. Outride Riders I–J holds login email and invitation delivery. Riding Sessions records each request, its Calendar event ID and email delivery. Each hour has three places. Each rider can reserve one place per hour, even with multiple packages. Pending requests consume a session immediately. A script lock protects simultaneous reservations. Calendar and email failures retry on payment sync. Review Executions and pending fields for repeated failures. An interruption between sending and recording delivery can repeat an email.
- To approve, set the session status to Confirmed and tell the rider. To release a booking, set status to Cancelled and remove its Calendar hold. Both steps are necessary. Never move a hold alone. For a refund, handle Stripe separately, mark Payment Status Refunded and clear any future holds and sessions as above. Refunds are not polled. Restrict editing of emails and rider numbers to trusted staff.
- Run node apps-script/paid-rides.test.cjs for offline checks. Only Code.gs goes into Apps Script.

## Current services (MYR, per rider)
- Non-member single class RM135. Club members use packages only.
- 5 classes RM600 or RM475 for club members. Valid for two months.
- 10 classes RM1,100 or RM850 for club members. Valid for four months.
- Optional first-visit helmet RM15 per rider. Bring your own boots.


The first non-cancelled lesson date starts each rider’s package. The matching date two or four calendar months later is included, capped at the last day of the month. Cancelling the first lesson recalculates the window. Earlier reservations cannot invalidate existing dates.

Checkout checks each rider email against Active and Paid records in Membership Registrations and verifies the active Stripe subscription, paid latest invoice and configured membership price. Members and non-members check out separately. No new memberships are sold. Retain legacy sheet columns for historical records.

Students select one of eight fixed one-hour slots: morning 7–8, 8–9, 9–10, 10–11, or 11–12; evening 4–5, 5–6, or 6–7. Out-of-hours starts are rejected by the backend. All sessions are selected after payment. Arrange later equipment rentals with the stable. Groups up to 10 riders can be booked. Staff confirm suitability and assign horses.

## What changed
- Outrides are no longer offered and the legacy "public-outride-booking" source is not accepted.
- New membership sales are disabled. The former membership page links back to riding options.
- Existing records and Stripe payment sync are retained. The former `Outride Bookings` or `Oride booking` tab is renamed **in place** to `Riding Bookings` when `setupDkkCheckout()` runs; no historical rows are discarded. The `Outride Riders` and `Membership Registrations` tabs retain existing records. New riding orders are stored in the renamed bookings sheet with extra **Riding Option**, **Paddock Hours**, and **Preferred Time** columns.
- The webpage does not set the final Stripe price. Apps Script independently validates the service and calculates: riders × selected coaching rate + RM15 per selected helmet.
- A Stripe Checkout Session's total, currency, mode and booking ID are checked before the checkout URL is returned.

## Important: Deploy backend before accepting payments
**Editing GitHub does NOT deploy Google Apps Script.** Current form endpoint:
https://script.google.com/macros/s/AKfycbzDm56EjwkL8YZOpj6QiUJW3RRKGD9P7KAPIwXt4L7vbrRtP_bkitQiiew4XDn3WBAL/exec

1. Back up your current Apps Script and spreadsheet.
2. Update that project's `Code.gs` with `apps-script/Code.gs` from this branch.
3. Confirm `DKK_SPREADSHEET_ID`, `DKK_STRIPE_SECRET_KEY` and `DKK_CHECKOUT_ENABLED` in private Script Properties. Never commit any Stripe secrets.
4. With checkout temporarily disabled, run `setupPaidRides()` to rename the existing `Oride booking`/`Outride Bookings` tab to `Riding Bookings` **in place**, preserve all rows, add columns if needed, and retain payment-sync triggers. If there are multiple matching tabs or another `Riding Bookings` tab already exists, the migration stops instead of mixing records. Run `testDkkBookingValidation()` to check pricing without charging money.
5. **Do not manually rename the tab before updating the deployed backend.** The former deployed version still looks for the old tab; take a spreadsheet backup and coordinate the migration. In Apps Script: **Deploy → Manage deployments → Edit → New version → Deploy**; saving alone does not update the public web app. Verify the /exec URL is unchanged.
6. Check the website against the **actual deployed** backend before enabling real payments. Stop/disable checkout while migrating or use a separate new deployment URL; redeploy the updated backend so the Stripe checkout label matches the website's coaching prices.
7. Only enable live charges after testing all service totals, rental choices, student login and slot selection, approval/refund handling and Stripe confirmations. Paid bookings still require a stable confirmation and may need manual refunds if declined.

**Existing memberships:** The repository disables only *new registration*; it does not cancel existing Stripe subscriptions. Those must be managed explicitly in Stripe. Historical records stay in the existing spreadsheet.

**Privacy:** Each rider's phone number, weight, and experience are stored in a private sheet; restrict its access. The existing Stripe-sync trigger checks payment status using Stripe's API instead of relying on the browser redirect.

## Booking tab migration

The new backend reads/writes `Riding Bookings`. `setupDkkCheckout()` recognizes old tabs named `Outride Bookings`, `Outride Booking`, `Oride booking`, or `Oride bookings` (case-insensitively) and renames the single match while keeping its sheet ID, records and formatting. It does **not** rename or erase the `Outride Riders` historical details tab. When old and new booking tabs both exist, setup refuses to guess which is authoritative; reconcile them first.

After deployment, verify a new checkout appends to `Riding Bookings` and that the existing Stripe payment-sync trigger still updates historical transactions.

