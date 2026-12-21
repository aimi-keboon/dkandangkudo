# D'Kandang Kudo — Riding lessons

## Single coach

Use **Coach login** in the website navigation or go to https://dkandangkudo.com/coach.html. The Apps Script fallback at `?view=coach` has separate browser storage. The only coach is the holder of the mailbox configured in `DKK_ADMIN_EMAIL`. Use an individual mailbox and protect it with two-step verification. Do not use a group address. The coach does not need a paid package, a Google Sheet login or a shared PIN. Each 10-character email code is single use with five attempts in ten minutes. Sign out after use. Coach sessions last up to 30 days in the same browser on the same site. A shared device should be signed out after use. Private browsing, clearing site data and blocked storage can prevent persistence. The code step remembers the email in tab storage for up to ten minutes. Browser storage never receives the email code for persistence.

The dashboard sends requests as POST bodies to the current web app. The coach token stays in local storage on that browser. Apps Script stores only its digest, the associated admin email and expiry in DKK_COACH_SESSIONS_V1. Up to five browser sessions can coexist. To revoke all devices, remove DKK_COACH_SESSIONS_V1 in Script Properties. Never share coach tokens or codes. DKK_COACH_PIN_V1 stores the temporary verification challenge. Both properties are managed by the script.

Deploy the updated Code.gs as a new version of the existing deployment to enable coach-v2. If the dashboard fails after successful verification, retry from the signed-in screen. Check Riding Sessions, the configured spreadsheet and Calendar permissions if the problem persists. Run node apps-script/coach-login.test.cjs for simulated client tests.

- The top agenda lists today and tomorrow in Malaysia time. Choose a date for a full one-hour timetable. Closed Mondays cannot accept bookings, moves or approvals. Existing Monday entries remain visible for correction. A place is counted when a rider requests a session. A paid order alone has no assigned hour.
- Earlier paid riding bookings appear read-only when the saved event ID and order reference match a Calendar hold. Other appointments affect availability without exposing titles. Riding Sessions accepts native dates and year-month-day plus 24-hour local time, such as 2027-01-05 08:00.
- Review bookings by month or day. Search student records by name, email or booking reference. Payment totals cover the entire order. Membership status is from the most recent sync.
- Approve a request or move it to an available hour. Moving confirms the booking and keeps the same credit. Cancel to release the hold and return one credit. Those actions email the rider. A failed email requires manual follow-up. If a calendar edit fails, check both Calendar and Riding Sessions before retrying.
- Mark attendance once the start time has passed. Attended and No-show both consume the original credit. To offer a replacement for a no-show, move the lesson or cancel it to let the rider choose another time. Attendance changes alone do not send emails.
- Block a free hour or a free riding day on the stable calendar. Move overlapping appointments first. Only blocks created by this dashboard can be removed here. Other events still block overlapping slots.
- Update the existing deployment in place. Test coach email delivery, Calendar permissions and the public URL with the stable account before relying on the dashboard.

## Paid student calendar

Use the existing web app and payment trigger owner. Keep the same deployment URL. The portal is part of Code.gs. Deploy it before publishing the new website. The deployment steps below include the required private properties.

- Set DKK_ADMIN_EMAIL and optionally DKK_ADMIN_CALENDAR_ID (defaults to the admin email) in Script Properties. The owner needs calendar write access. Use a dedicated stable calendar. Unrelated events block the entire overlapping hour.
- Run setupPaidRides as owner. Approve Sheets, Calendar, email and trigger access. Set the spreadsheet and script to Asia/Kuala_Lumpur for consistent display. Confirm one syncDkkPayments trigger runs every five minutes. Deploy as owner with web access for anyone so students can use their email codes. Keep the sheet private.
- A verified new student-package order provides one login per unique rider email. The payer receives the order receipt, and riders with other addresses receive separate invitations. A rider with the payer email uses the receipt link. Codes expire after ten minutes and five guesses. Sessions expire in an hour or earlier if Google evicts the cache.
- Credits per rider are 1 for a single class, 5 or 10 for lessons. All purchases under the same rider email appear in one account. Historical orders are excluded to avoid restoring spent credits. Reconcile any existing balances separately before transferring them. Refresh old forms before purchase. Previously paid legacy packages keep their original credit rules.
- Riding Bookings Z–AB tracks delivery. Outride Riders I–J holds login email and invitation delivery. Riding Sessions records each request, its Calendar event ID and email delivery. Each hour has three places. Each rider can reserve one place per hour, even with multiple packages. Pending requests consume a session immediately. A script lock protects simultaneous reservations. Calendar and email failures retry on payment sync. Review Executions and pending fields for repeated failures. An interruption between sending and recording delivery can repeat an email.
- For refunds, handle Stripe separately, cancel future sessions in Coach login and mark the order Refunded. Refunds are not polled. Restrict editing of emails and rider numbers to trusted staff.
- Run node apps-script/paid-rides.test.cjs for offline checks. Only Code.gs goes into Apps Script.

## Current services (MYR, per rider)
- Non-member single class RM150. Club members use packages only.
- 5 classes RM675 or RM550 for club members.
- 10 classes RM1,250 or RM1,000 for club members.
- Unused coaching credits never expire.
- Optional first-visit helmet RM15 per rider. Bring your own boots.


Checkout checks each rider email against Active and Paid records in Membership Registrations and verifies the active Stripe subscription, paid latest invoice and configured membership price. Members and non-members check out separately. New club members enroll individually at checkout. Retain legacy sheet columns for historical records.

Students select one of eight fixed one-hour slots: morning 7–8, 8–9, 9–10, 10–11, or 11–12; evening 4–5, 5–6, or 6–7. Out-of-hours starts are rejected by the backend. All sessions are selected after payment. Arrange later equipment rentals with the stable. Groups up to 10 riders can be booked. Staff confirm suitability and assign horses.

## What changed
- Outrides are no longer offered and the legacy "public-outride-booking" source is not accepted.
- Membership is optional. Existing members leave the enrollment box unchecked.
- Existing records and Stripe payment sync are retained. The former `Outride Bookings` or `Oride booking` tab is renamed **in place** to `Riding Bookings` when `setupDkkCheckout()` runs; no historical rows are discarded. The `Outride Riders` and `Membership Registrations` tabs retain existing records. New riding orders are stored in the renamed bookings sheet with extra **Riding Option**, **Paddock Hours**, and **Preferred Time** columns.
- The webpage does not set the final Stripe price. Apps Script independently validates the service and calculates: riders × selected coaching rate + RM15 per selected helmet + RM60 only for an explicit new subscription.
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

## Annual club billing

- The unchecked Join option appears only on club packs. New members use one rider per checkout with the same receipt and rider email. Initial card payment is RM610 or RM1,060 plus RM15 if a helmet is selected. Stripe Checkout receives one inline recurring MYR price of 6000 sen per year. All other items are one-time. No annual Price ID or recurring Apps Script charge trigger is needed.
- DKK-ANN orders share a reference and Checkout Session across Riding Bookings and Membership Registrations. The booking total includes the initial membership fee. Do not add it twice in reports. For compatibility the existing Monthly Fee (RM) column holds the fee per billing interval. Use the Billing column to distinguish Annual from Monthly. The signup version is recorded as annual-rm60-v1.
- The existing sync checks the original payment and subscription, then rotates through up to 40 membership records per run. Membership renewals do not issue more credits. Failed payments suspend the club rate without deleting purchased sessions. A pending signup blocks another for the same email until the first Checkout Session expires (about 35 minutes) or is resolved. Check for untracked subscriptions before rollout.
- To honor a cancellation request, find the subscription in Stripe using the saved ID and schedule cancellation at period end before renewal. The website lists the stable phone number. Previously sold RM50 monthly plans are neither migrated nor cancelled.
- Deploy the new Apps Script version at the existing URL before accepting new memberships. Check that Stripe Billing and card payments are enabled. The existing project uses a live key. For end-to-end tests use an isolated copy with separate sandbox credentials, adapted key validation and test sheets. Do not test by charging a live card.

**Privacy:** Each rider's phone number, weight, and experience are stored in a private sheet; restrict its access. The existing Stripe-sync trigger checks payment status using Stripe's API instead of relying on the browser redirect.

## Booking tab migration

The new backend reads/writes `Riding Bookings`. `setupDkkCheckout()` recognizes old tabs named `Outride Bookings`, `Outride Booking`, `Oride booking`, or `Oride bookings` (case-insensitively) and renames the single match while keeping its sheet ID, records and formatting. It does **not** rename or erase the `Outride Riders` historical details tab. When old and new booking tabs both exist, setup refuses to guess which is authoritative; reconcile them first.

After deployment, verify a new checkout appends to `Riding Bookings` and that the existing Stripe payment-sync trigger still updates historical transactions.

