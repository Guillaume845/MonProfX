# How the backend works

The API is not published (see the README). This page describes it well enough to read the front end and the demo, without its code or configuration.

## Overview

```
 browser / Android app (Cordova)                 api.monprofx.fr
 ┌───────────────────────────────┐   HTTPS     ┌──────────────────────────────┐
 │ index.html + jQuery           │  form posts │ one PHP file per endpoint    │
 │ hash router (#OffresDeCours…) │ ──────────► │ OAuth2 token check           │
 │ Mustache templates            │   JSON      │ Database class (PDO)         │──► MariaDB
 │ Stripe.js (card form)         │ ◄────────── │ Stripe, mail, Firebase push  │
 └───────────────────────────────┘             └──────────────────────────────┘
                                                      ▲
                                        hourly cron: release held payments
```

The front end is a single page. `app.js` reads `location.hash`, fetches the matching template from `template/`, calls one or two endpoints and renders the result with Mustache. There is no build step.

The API is plain PHP: one file per endpoint (`offresCours.php`, `negotiateTimeSlots.php`, ...) that checks the token, reads its parameters, calls a method of a shared `Database` class and echoes JSON. The front end calls 62 of them.

## Authentication

Logins use the OAuth2 password grant (the bshaffer `oauth2-server-php` library). `token.php` takes a username or an email and a password and returns a bearer token valid for 24 hours, along with the user's role and profile fields, which the front end keeps in `localStorage`. Every other call sends the token, as a form field or an `Authorization` header, and the endpoint derives the username from it; the role (`student` or `professor`) is read from the users table on each request. Admins are listed in a separate table.

Signing up is a two step flow: the server emails a verification code valid for 10 minutes, and the account is created when the code comes back. Tutor accounts are only accepted for email addresses on a list of Polytechnique students.

## Data model

Names as in the database. Usernames are the keys between tables.

| Table | Columns that matter | Role |
|---|---|---|
| `oauth_users` | username, password hash, role, first_name, last_name, email, phone, location, image, description | every account |
| `administrateurs` | username | admin accounts |
| `courses` | name | the list of subjects |
| `prof-courses` | id, username, course, tarif-heure, forme_cours | what a tutor offers (in person or online) |
| `eleve_matieres` | username, course, description, forme_cours | what a student is looking for |
| `planning` | username, day_of_week, start_time, end_time | weekly availability, for both roles |
| `prof-courses-students` | id, prof-courses-id, username, status, negotiation_status, last_proposer, created_at, approved_at, notif_seen | a course request |
| `time_slot_proposals` | request_id, proposed_by, slot_date, slot_time, is_accepted, is_read_by_prof, is_read_by_student | the slots exchanged on a request |
| `payments` | student, professor, amount, status, stripe_payment_intent_id, course_datetime, release_at, course_validation_code, dispute_status, course_validated_at, released_at | one per paid booking |
| `payment_disputes` | payment_id, reason, description, status | refund reports |
| `conversations`, `messages` | prof, student; sender, receiver, content, sent_at, is_read | messaging, opened by a payment |
| `professor_ratings`, `professor_comments`, `professor_reports` | professor, student, rating / comment / category | feedback, only after a paid lesson |
| `admin_tasks` | actor_username, type, payload (JSON), status | tutor profile edits waiting for moderation |
| `site_visits` | visited_at, path, referrer, utm_source, utm_medium, utm_campaign | anonymous visit counter, no IP address stored |
| `firebase_tokens` | username, firebase_token | push notifications on Android |

## Course requests

```mermaid
stateDiagram-v2
    [*] --> en_attente: student sends 1 to 3 slots
    en_attente --> en_attente: either side counter-proposes
    en_attente --> approuve: one side accepts a slot proposed by the other
    approuve --> paye: student pays
    approuve --> en_attente: accepted slot passed without payment
    en_attente --> rejete: tutor rejects, or 14 days without answer
    approuve --> rejete: 14 days without payment
    en_attente --> annule: student cancels
    approuve --> annule: student cancels
```

Slots last one hour. A counter-proposal replaces the proposer's own pending slots and leaves the other side's in place, so each side always sees the latest proposal of the other. The time based transitions are not run by a cron: they are applied lazily whenever a list of requests is loaded. Rejected and cancelled requests can then be hidden by each side separately (`rejete_supprime_par_eleve`, `annule_supprime_par_prof`, ...) and the row is deleted once both have hidden it.

## Payments and escrow

1. `create_payment_intent.php` creates a Stripe PaymentIntent with `capture_method=manual` for the fixed fee (10 EUR) and returns its client secret.
2. The page confirms it with Stripe.js. The card is authorized, nothing is charged yet.
3. `stripe_confirm_payment.php` checks the PaymentIntent with Stripe and stores the payment as `held`, with the lesson time, `release_at` = lesson + 24 h, and a random 4 digit code shown only to the student. The request becomes `paye`, a conversation is opened, and the tutor's contact details become visible to the student.
4. Then one of three things happens:
   - the tutor enters the code (`validateCourseCode.php`): the PaymentIntent is captured and the payment is `completed`;
   - nobody does anything: the hourly cron captures every `held` payment whose `release_at` has passed and that has no dispute;
   - the student reports a problem between the start of the lesson and 25 hours later (`stripe_refund_payment.php`): the authorization is cancelled, the payment becomes `refunded` and a dispute row is created for the admins. Once the code has been validated, a refund is no longer possible.

The very first version used PayPal with the same idea (authorize, then capture or void). The last one only uses Stripe.

## Notifications

Most state changes on a request or a payment send an email to the other side and, on Android, a Firebase push message. The web app shows badges computed by `getRequestCounts.php` and `messagerie.php`.
