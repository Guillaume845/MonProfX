# Two students, one tutoring marketplace, and real money held in escrow

MonProfX connects school and university students with tutors who study at École polytechnique. It started as our project for the mobile applications course in second year, and Ulysse Cornélie and I decided to actually launch it: it ran in production on monprofx.fr, with an Android build, card payments and a campaign on Facebook. This repository holds the complete front end and a demo that runs the real interface entirely in your browser.

![A booking in the demo: the student pays, the money is held, the tutor enters the code during the lesson](figures/demo.gif)

*PHP 8, MariaDB, OAuth2, jQuery and Mustache single page app, Stripe with manual capture, Cordova for Android.*

## The problem we actually spent time on

Listing tutors is easy. The hard part was the money. A student pays a 10 EUR matching fee to unlock a tutor's contact details and book a first lesson, and we did not want the tutor to get paid if that lesson never happened, nor the student to be able to take the lesson and then claim it did not happen.

So the payment is only authorized when the student pays, not captured. The student receives a 4 digit code, and the tutor asks for it halfway through the lesson. When the tutor types it in, the payment is captured. If nobody does anything, a cron job captures it 24 hours after the lesson. Between the start of the lesson and that release, the student can ask for a refund, which gives the money back and opens a report for us to look at.

```mermaid
stateDiagram-v2
    [*] --> pending: student opens the payment form
    pending --> held: card authorized (Stripe manual capture)
    held --> completed: tutor enters the student's code
    held --> completed: no dispute 24 h after the lesson (cron)
    held --> refunded: student reports a problem during the window
    completed --> [*]
    refunded --> [*]
```

Before any of that, the student and the tutor have to agree on a time. The student proposes up to three one hour slots, the other side accepts one or answers with its own three, and only the slots proposed by the other party can be accepted. An accepted slot that passes without a payment sends the request back to negotiation, and anything left untouched for 14 days is closed. Getting these rules right took more back and forth between us than the payment code itself.

The rest is what a small marketplace needs: sign up with an email code, tutor accounts restricted to Polytechnique students, profiles with photo and description (edits by tutors go through moderation), messaging that opens once a lesson is paid, likes and comments, reports, an admin page, push notifications, and an anonymous visit counter with UTM tags so we could tell which Facebook posts actually brought people to the site.

## Try the demo

Clone the repository and run

```
python scripts/build_site.py --serve
```

then open http://127.0.0.1:8000. Python 3.10 or later is enough, there are no dependencies.

The build copies `frontend/` unchanged and adds a few scripts in front of it. Every call the app makes to the API is answered in the browser by `demo/`, from a small database kept in your `localStorage`. The bar at the bottom lets you log in as a student, a tutor or an admin, move the clock forward by 24 hours to watch the cron release held payments, and reset everything. All the people in the demo are invented, and the card form is a fake: nothing is sent anywhere.

The interface is in French, as is most of the code commentary, because that is what the site was. The demo layer is in English.

## Why the backend is not here

The PHP API handled logins, payments and the personal data of real users. For security reasons its code is not published. Instead, [`docs/architecture.md`](docs/architecture.md) describes how it works: the endpoints, the OAuth2 flow, the database tables with their columns, and the two state machines (course requests and payments).

The demo reproduces the API's behaviour closely enough that the real front end runs on it unmodified. Writing it meant going back through all 62 endpoints the app calls, response by response, and that turned up things we had shipped without noticing. The "mark slots as read" call was never implemented on the server, so the badges for new slot proposals never went away. Editing a subject of interest always failed authentication, because the token was sent twice. The demo implements what those calls were meant to do, and the comments say where it differs from production.

## What is in the repository

```
frontend/   the web app as it was served: index.html, js/, css/, template/ (Mustache), svg/,
            plus the Cordova config used for the Android build
demo/       the in-browser API: seed data, request router, handlers, fake Stripe, demo bar
docs/       how the backend works
scripts/    build_site.py (demo site, local server), record_demo.py (the GIF above)
```

`scripts/record_demo.py` needs `playwright` and `pillow`; it builds the site, plays the booking shown above in a headless Chromium and writes `figures/demo.gif`.

## Looking back

The code shows that it was written by two people learning while shipping. `app.js` is 6 700 lines in one file, the PHP `Database` class does everything, and there are no automated tests: we tested by clicking. It worked, but every change to the payment flow was frightening. If I started again I would keep the same product and the same escrow logic, and put the payment states in one small, tested module from day one.

As for the product, it never found enough students to pay for its hosting, and there are no active users today. It was still the first time either of us dealt with real payments, legal notices, a payment provider's compliance checks and people we did not know using something we had built.

## Credits

Built by Ulysse Cornélie and Guillaume Henrotte, over about 850 commits between October 2025 and July 2026. I wrote most of the backend: payments and escrow, slot negotiation, sign up and accounts. Ulysse built much of the interface, the admin tools and ran the campaign.

Released under the MIT license.
