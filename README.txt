D'KANDANG KUDO STABLE — RIDING SERVICES WEBSITE

CURRENT OFFERINGS (PER RIDER)
- Trial horse riding lessons: RM75 per class, one class per booking, maximum 2 per rider
- Horse riding lessons: RM450 for 5 sessions
- Horse riding lessons: RM850 for 10 sessions
- Paddock riding: RM100 per one-hour session
- Optional helmet rental: RM15 per rider for the initial visit
- Optional boots rental: RM15 per rider for the initial visit

WEB FILES
- index.html: Riding services landing page and prices
- booking.html: First-visit request and rider details form
- booking.js: Frontend package selection and total preview
- membership.html: Retired membership signup information
- styles.css: Shared styles
- script.js: Mobile navigation and footer helpers
- apps-script/Code.gs: Server-side input validation, prices, Stripe Checkout and Sheets logging; renames existing Oride booking / Outride Bookings tab to Riding Bookings in place on setup
- apps-script/README.md: Mandatory deployment, privacy and payment instructions

Bookings select one-hour slots within 7 AM–12 PM or 4 PM–7 PM (7, 8, 9, 10, 11 AM; 4, 5, 6 PM starts). Slots are requests, not guaranteed. For multi-session lesson packages, follow-up dates are arranged directly with the stable. New memberships and outrides are no longer sold. Existing membership subscription records and payment tracking remain intact; retiring new sales does not automatically cancel existing Stripe subscriptions.

IMPORTANT
The live Google Apps Script deployment is NOT automatically updated when GitHub changes. Before publishing the new booking form, deploy the new Code.gs to the matching Apps Script endpoint. Follow apps-script/README.md exactly. Redeploy the updated backend to ensure the Stripe checkout label describes one trial class. The maximum of two trial classes per rider is a stable eligibility policy; staff must check previous trial bookings before confirming a ride. Do not enable real payment during migration until the live Stripe prices and booking totals are verified.

Website domain: dkandangkudo.com
Stable phone: +60 19-258 4291

STABLE INFORMATION PANEL
The homepage includes a collapsed Photos / Reviews / Location panel. The included website photo,
dated public rating/review summary, and embedded location map work without paid API setup.
Google listing links are optional fallbacks. The map is only loaded when its tab is selected.

To enable live Google photos and reviews, create a Google Maps Platform project with billing
and enable Maps JavaScript API and Places API (New). Review Google's pricing, terms and
privacy/attribution requirements first (including publishing appropriate site terms and privacy
policy). Use a browser API key restricted by HTTP referrer to dkandangkudo.com and any approved
preview origin, and restrict it to the required APIs. Set usage quotas and budget alerts.
Set data-google-api-key on #stable-info in index.html to the restricted browser key, never a
server secret. The configured place ID is ChIJXd5JkJbpzTERJOWp8xVstZ8. Live content is fetched
only when visitors open the relevant tab and is not saved to the repository. Photos and reviews
include Google Maps and contributor attribution. No paid API key is enabled by default.
