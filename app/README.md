# Bytes2Bots

Public landing page plus Firebase-backed auth for Bytes2Bots — a two-round
college robotics challenge (quiz, then build) hosted by IEEE RAS at LNMIIT
for Plinth Fest. This is the single deployable Next.js app (Vercel root
directory: `app/`); it combines the former `landing/` page with the Firebase
backend that previously lived here alone.

## Run it

```bash
npm install
cp .env.example .env.local   # fill in Firebase values for login/admin
npm run dev     # http://localhost:3000
npm run lint
npm run build
```

> Working in WSL? Use the Linux Node/npm (`/usr/bin/node`), not the Windows
> install — the Windows binary resolves project paths incorrectly and
> installs win32 native binaries that break the Linux build.

## Where things live

| What                                                           | Where                                                                                               |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| All event copy (name, rounds, rules, contacts, categories)     | `src/content.ts`                                                                                    |
| Page composition (section order)                               | `src/app/page.tsx`                                                                                  |
| Sections                                                       | `src/sections/` — Hero, Format, Rules, RegisterCta, Contact                                         |
| Shared components                                              | `src/components/` — Header, Footer, DotGrid, PhotoPlate, Reveal, SectionHeading, CopyControl, Icons |
| Login UI                                                       | `src/components/LoginForm.tsx`, `src/app/login/page.tsx`                                            |
| Auth API routes (participant + admin OAuth)                    | `src/app/api/auth/`                                                                                 |
| Server auth/session/roles + Firebase Admin                     | `src/lib/auth/`, `src/lib/firebase/admin.ts`, `src/lib/env.ts`                                      |
| Firebase client (admin Google popup)                           | `src/lib/firebase-client.ts`                                                                        |
| Firestore rules                                                | `firestore.rules`                                                                                   |
| Design tokens (colours, easings) + motion CSS                  | `src/app/globals.css`                                                                               |
| Shared class strings (container, buttons)                      | `src/components/styles.ts`                                                                          |
| Fonts (Inter body, Roboto headings/nav, JetBrains Mono labels) | `src/app/layout.tsx`                                                                                |

Routes: `/` is the landing page and `/login` is the real participant/admin
login. The CTAs also point at `/register`, which is not implemented yet
(registration is a separate feature) and currently returns 404.

## Before launch — fill in the placeholders

Text in `[brackets]` in `src/content.ts` is placeholder. Still to supply:
event dates, team size, Round 01 mode/duration, Round 02 build-session
duration, judging criteria, category briefs/constraints/scoring, rules
details, contact email/phone. Replace the hero `PhotoPlate` contents with a
real event photo once one exists (swap the placeholder block for an `<img>`).

## Team fee and Razorpay

Fees and their precedence (early bird > all-girls > IEEE RAS > standard) live
in `src/lib/payments/pricing.ts`.

Teams register by paying. `/api/register` creates the members' Auth accounts
and a Razorpay order, and the team itself is created only when the order is
paid. If checkout is closed, submitting the form again replaces the unpaid
attempt.

Teams on the RAS rate are the exception. They're created as pending, an admin
approves them in the Teams & Users tab, and they're emailed a link to pay on
`/payment`. Set `APP_URL` so that link uses the right domain.

Super and user admins can also add teams there, either as paid offline or
waived, or with an emailed link to pay online.

To go live, fill in the `RAZORPAY_*`, `SMTP_*` and `MAIL_FROM` variables from
`.env.example`, then add a webhook in the Razorpay Dashboard:

- URL: `https://<domain>/api/payments/webhook`
- Events: `payment.captured` and `settlement.processed`

`payment.captured` marks a team as paid. The confirmation email goes out only
on `settlement.processed`, when Razorpay pays the money out to the bank account.
