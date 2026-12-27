# BookOps — Multi-Tenant Booking & Payments Platform

**BookOps** is a full-stack SaaS platform that lets small businesses publish a booking page, manage services and working hours, accept email-verified bookings, and take payments through Stripe Checkout (used here in test mode).

**[Open the live demo](https://book-ops-dusky.vercel.app)** and click **Try the demo**. No sign-up is needed. The first visit can take about a minute, because the free backend goes to sleep when nobody is using it.

The main focus is correctness: no double bookings, no lost payments, and no money withdrawn twice, even when many requests arrive at the same moment.

![Node.js](https://img.shields.io/badge/Node.js-22.x-339933?style=flat-square&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose-47A248?style=flat-square&logo=mongodb&logoColor=white)
![Stripe](https://img.shields.io/badge/Stripe-Checkout-635BFF?style=flat-square&logo=stripe&logoColor=white)

![Dashboard with booking totals, a daily bookings chart and bookings by status](docs/screenshots/dashboard.png)

---

## What It Does

Each provider signs up, gets a unique public URL (`/book/your-slug`), and can:

- Define **services** with their own duration, price, and description
- Set **weekly availability** windows per day
- Accept **bookings** from customers, who do not need an account
- Require **email verification by code** for registration and booking
- Collect **Stripe payments**, with a 90/10 platform fee split recorded in a ledger
- **Cancel** a paid booking and refund the customer in full
- Track **earnings** in a wallet and request withdrawals, which an admin approves
- Sync bookings to **Google Calendar** (optional)

Each demo visitor gets a private sample business for 2 hours, with pretend payments.

### Screenshots

| Customer booking page | Owner's bookings |
|---|---|
| ![Booking page with services, the next 7 days and free times](docs/screenshots/booking-page.png) | ![Bookings page with Upcoming, Past and Cancelled tabs](docs/screenshots/bookings.png) |

---

## What Was Fixed, With Measurements

These problems were found by attacking the app, then fixed and covered by tests.

| Problem | Before | After |
|---|---|---|
| Two customers pay for the same slot | Both confirmed, 15 out of 15 tries | One booking, one refund |
| 10 withdrawals of the full balance at once | All 10 accepted | 1 accepted |
| A service with duration 0 | Crashed the server for everyone | Rejected |
| 60 parallel guesses of an email code | 28 were checked | 5 are checked |
| Customer pays, then closes the tab | Payment taken, no booking | Confirmed by webhook |

---

## System Architecture

```mermaid
flowchart TD
    subgraph Clients["Client Layer"]
        Provider["Service Provider"]
        Customer["Customer"]
        Admin["Platform Admin"]
    end

    subgraph Frontend["Frontend — React 19 + Vite + Tailwind CSS"]
        Dashboard["Provider Dashboard\n/services · /availability · /bookings · /payments · /profile"]
        PublicPage["Public Booking Wizard\n/book/:slug"]
        AdminPanel["Admin Panel\n/admin/dashboard"]
    end

    subgraph Backend["Backend — Node.js + Express 5 — Port 5000"]
        direction TB
        AuthAPI["/api/auth\nJWT · OTP · bcrypt"]
        PublicAPI["/api/public/:slug\nSlot engine · Booking creation"]
        Hook["/api/payments/webhook\nSigned Stripe events"]
        Worker["Background worker\nEmails · Refunds · Expired holds"]
        BookAPI["/api/bookings\nLifecycle · Reschedule · Cancel"]
        ServAPI["/api/services\nCRUD"]
        AvailAPI["/api/availability\nWeekly schedule"]
        PayAPI["/api/payments\nWallet · Withdrawals"]
        DemoAPI["/api/demo\nPrivate demo business"]
        IntAPI["/api/integrations\nGoogle OAuth2"]
        AdminAPI["/api/admin\nDashboard · Withdrawal approval"]
    end

    subgraph MongoDB["MongoDB — Data Layer"]
        direction LR
        UserC[("User")]
        ServiceC[("Service")]
        AvailC[("Availability")]
        BookingC[("Booking")]
        WalletC[("WalletTransaction")]
        WithdrawC[("Withdrawal")]
        OtpC[("EmailOtp")]
        LockC[("SlotLock")]
        OutC[("OutboxEvent")]
    end

    subgraph External["External Services"]
        Stripe["Stripe\nCheckout Sessions"]
        Brevo["Brevo\nTransactional Email"]
        GCal["Google Calendar\nOAuth2 + Events API"]
    end

    Provider --> Dashboard
    Customer --> PublicPage
    Admin --> AdminPanel

    Dashboard -->|"REST — Bearer JWT"| AuthAPI
    Dashboard -->|"REST — Bearer JWT"| ServAPI
    Dashboard -->|"REST — Bearer JWT"| AvailAPI
    Dashboard -->|"REST — Bearer JWT"| BookAPI
    Dashboard -->|"REST — Bearer JWT"| PayAPI
    Dashboard -->|"REST — Bearer JWT"| IntAPI
    PublicPage -->|"REST — No auth"| PublicAPI
    AdminPanel -->|"REST — Admin JWT"| AdminAPI

    AuthAPI --> UserC
    AuthAPI --> OtpC
    AuthAPI --> Brevo
    ServAPI --> ServiceC
    AvailAPI --> AvailC
    BookAPI --> BookingC
    BookAPI --> LockC
    BookAPI --> OutC
    PayAPI --> WalletC
    PayAPI --> WithdrawC
    PublicAPI --> BookingC
    PublicAPI --> AvailC
    PublicAPI --> ServiceC
    PublicAPI --> OtpC
    PublicAPI --> Stripe
    PublicAPI --> LockC
    PublicAPI --> OutC
    PublicAPI --> Brevo
    PublicPage --> DemoAPI
    DemoAPI --> UserC
    Stripe --> Hook
    Hook --> BookingC
    Hook --> OutC
    Worker --> OutC
    Worker --> Brevo
    Worker --> Stripe
    Worker --> GCal
    IntAPI --> GCal
    AdminAPI --> UserC
    AdminAPI --> BookingC
    AdminAPI --> WalletC
    AdminAPI --> WithdrawC
```

---

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, Tailwind CSS v4, React Router v7 |
| Backend | Node.js, Express 5, Mongoose 9 |
| Database | MongoDB |
| Auth | JWT (jsonwebtoken), bcryptjs |
| Payments | Stripe Checkout, signed webhooks, refunds |
| Email & OTP | Brevo (Sendinblue) Transactional API |
| Calendar | Google Calendar API (googleapis) |
| Hosting | Vercel (frontend), Render (backend), MongoDB Atlas |
| Security | helmet, express-rate-limit, AES-256-GCM for stored Google tokens |
| Tests | Node test runner, 71 tests against a real MongoDB |

---

## Key Engineering Details

### 1. Public Booking Flow

The end-to-end flow from a customer visiting a provider's page to a confirmed booking:

```mermaid
sequenceDiagram
    actor Customer
    participant FE as Frontend
    participant BE as Backend
    participant DB as MongoDB
    participant Brevo as Brevo Email
    participant Stripe as Stripe
    participant GCal as Google Calendar

    Customer->>FE: Visit /book/:slug
    FE->>BE: GET /api/public/:slug
    BE->>DB: Find user by slug + active services
    DB-->>BE: Business info + services
    BE-->>FE: Business profile + service list

    Customer->>FE: Select service + date
    FE->>BE: GET /api/public/:slug/slots?date=&serviceId=
    BE->>DB: Load availability windows + existing bookings
    Note over BE: Walk windows in service.duration increments
    Note over BE: Skip slots overlapping confirmed or held bookings
    BE-->>FE: Available time slots

    Customer->>FE: Enter email, request OTP
    FE->>BE: POST /api/public/:slug/request-otp
    BE->>DB: Create EmailOtp record
    BE->>Brevo: Send OTP email
    Brevo-->>Customer: OTP code in inbox

    Customer->>FE: Submit OTP + booking details
    FE->>BE: POST /api/public/:slug/book
    Note over BE: Look up the slot in the timetable. End time and price come from the database
    BE->>BE: Check the code

    rect rgb(240, 240, 255)
        Note over BE,DB: One transaction
        BE->>DB: Lock this business and day
        BE->>DB: Check for an overlapping booking
        BE->>DB: Save booking, use up the code, queue emails
    end

    alt Free service (price = 0)
        BE-->>FE: Booking confirmed
    else Paid service
        BE->>Stripe: Create Checkout Session (open 31 min, slot held 35 min)
        BE-->>FE: Stripe checkout URL
        Customer->>Stripe: Complete payment
        Stripe->>BE: Signed webhook: paid
        BE->>DB: Lock again, re-check, confirm, record payout
        FE->>BE: GET /api/public/booking/status?session_id=
        BE-->>FE: Booking confirmed
    end

    Note over BE: The worker sends queued emails and calendar entries, with retries
    BE->>Brevo: Confirmation email
    BE->>GCal: Calendar event
```

---

### 2. Booking Lifecycle State Machine

Every status change goes through one file, `utils/bookingLifecycle.js`. Any change that can occupy a slot takes the slot lock and checks for a conflict again:

```mermaid
stateDiagram-v2
    direction LR
    [*] --> pending_payment : Paid service booked
    [*] --> confirmed : Free service booked

    pending_payment --> confirmed : Stripe payment verified
    pending_payment --> payment_failed : Hold expired or customer cancelled
    payment_failed --> confirmed : Paid late, slot still free

    confirmed --> cancelled : Provider cancels
    confirmed --> confirmed : Provider reschedules

    cancelled --> [*]
    confirmed --> [*] : Appointment completed
```

---

When money arrives there are only two outcomes: the booking is confirmed, or a refund is queued.

**Why a lock row and not a unique index?** 9:00-9:30 and 9:15-9:45 overlap but have different start times, so a unique index would accept both. Instead, every booking for one business and day first updates the same small row inside a transaction, so MongoDB lets them through one at a time.

---

### 3. Wallet & Payment Pipeline

The balance is never stored. It is added up from ledger rows that are never edited. The platform takes 10% and the provider keeps 90%:

```mermaid
flowchart LR
    A(["Customer pays\nvia Stripe"]) --> B["Booking\nconfirmed"]
    B --> C["calculatePlatformSplit\namount × 0.10"]
    C --> D["Platform Fee\n10%"]
    C --> E["Provider Payout\n90%"]
    E --> F["WalletTransaction\ntype: booking_payout\nstatus: available"]
    F --> G{"Provider requests\nwithdrawal"}
    G --> H["WalletTransaction\ntype: withdrawal_hold\nstatus: pending"]
    G --> I["Withdrawal record\ncreated"]
    B -->|"Provider cancels"| R["WalletTransaction\ntype: booking_reversal\nCustomer refunded"]
    I --> J{"Admin reviews"}
    J -->|"Approved"| K(["Withdrawal: paid\nAdmin pays by hand"])
    J -->|"Rejected"| L["WalletTransaction\ntype: withdrawal_reversal\nFunds returned to wallet"]

    style D fill:#f87171,color:#fff
    style E fill:#34d399,color:#fff
    style K fill:#34d399,color:#fff
    style L fill:#f87171,color:#fff
    style R fill:#f87171,color:#fff
```

Webhooks, the success page and a background check can all report the same payment. A unique index on the ledger makes sure the provider is paid once.

---

### 4. Slot Generation Algorithm

How available time slots are computed for a given provider, service, and date:

```mermaid
flowchart LR
    A(["Date and\nservice"]) --> B["Load working hours\nand bookings"]
    B --> C["Start at\nopening time"]
    C --> D{"Fits before\nclosing?"}
    D -->|"Yes"| E{"Overlaps\na booking?"}
    E -->|"No"| F["Add slot"]
    E -->|"Yes"| G["Skip slot"]
    F --> H["Move forward by\none duration"]
    G --> H
    H --> D
    D -->|"No"| I(["Return\nfree slots"])

    style F fill:#34d399,color:#fff
    style G fill:#f87171,color:#fff
```

- **Bookings that count:** confirmed ones, and unpaid ones whose hold has not expired.
- **Several windows in a day** (such as 10:00-13:00 and 14:00-19:00) each go through the same loop.
- **Today:** times that have already passed in the business's own timezone are left out.

---

## Getting Started

### Prerequisites

- Node.js 22+
- MongoDB Atlas, or a local MongoDB replica set (transactions need one)
- npm

### 1. Clone the repo

```bash
git clone https://github.com/akphp7/BookOps.git
cd BookOps
```

### 2. Setup the backend

```bash
cd backend
npm install
cp .env.example .env   # Fill in your values
npm start
```

Backend runs at `http://localhost:5000`

### 3. Setup the frontend

```bash
cd frontend
npm install
npm run dev
```

Frontend runs at `http://localhost:5173`

### 4. Optional: sample data

```bash
cd backend
node scripts/seed.js           # 5 sample businesses with bookings and payouts
node scripts/seed.js --clear   # removes them again
```

### 5. Tests

```bash
cd backend
npm test
```

Tests that need a database are skipped unless `TEST_MONGO_URI` is set in the terminal. Point it at a throwaway MongoDB replica set, never at real data.

---

## Environment Variables

Create `backend/.env` using the table below:

| Variable | Required | Description |
|---|---|---|
| `JWT_SECRET` | ✅ | Secret key for signing JWTs |
| `MONGO_URI` | ✅ | MongoDB connection string |
| `ADMIN_EMAIL` | ✅ | Admin portal login email |
| `ADMIN_PASSWORD` | ✅ | Admin portal login password |
| `STRIPE_SECRET_KEY` | Optional | Enables paid bookings via Stripe |
| `STRIPE_WEBHOOK_SECRET` | Optional | Checks that webhooks really come from Stripe |
| `BREVO_API_KEY` | Optional | Enables OTP and booking emails |
| `BREVO_SENDER_EMAIL` | Optional | From address for emails |
| `BREVO_SENDER_NAME` | Optional | From name for emails |
| `GOOGLE_CLIENT_ID` | Optional | Enables Google Calendar sync |
| `GOOGLE_CLIENT_SECRET` | Optional | Google OAuth secret |
| `GOOGLE_REDIRECT_URI` | Optional | Google OAuth callback URL |
| `CLIENT_URL` | When hosted | Frontend URL, for CORS and Stripe redirects (default: `http://localhost:5173`) |
| `TRUST_PROXY` | When hosted | Number of proxies in front of the app, for correct rate limits |
| `TOKEN_ENCRYPTION_KEY` | Optional | Encrypts stored Google tokens (default: `JWT_SECRET`) |

The frontend reads one variable, `VITE_API_URL` (default: `http://localhost:5000/api`).

> Without Brevo, new accounts and real bookings cannot receive their email code. The demo still works without Brevo, Stripe or Google.

---

## API Overview

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register/request-otp` | — | Send registration OTP |
| POST | `/api/auth/register` | — | Create provider account |
| POST | `/api/auth/login` | — | Login, returns JWT |
| POST | `/api/auth/password/reset` | — | Set a new password with an email code |
| GET | `/api/auth/me` | JWT | Get current user |
| GET/POST/PATCH/DELETE | `/api/services` | JWT | Service CRUD |
| GET/PUT | `/api/availability` | JWT | Weekly schedule |
| GET | `/api/bookings?view=upcoming&page=1` | JWT | One page of upcoming, past or cancelled bookings |
| PATCH | `/api/bookings/:id` | JWT | Cancel, with a refund if it was paid |
| PATCH | `/api/bookings/:id/reschedule` | JWT | Move to another time |
| GET/POST/PUT | `/api/payments` | JWT | Wallet, withdrawals, payout details |
| POST | `/api/payments/webhook` | Stripe signature | Payment events |
| GET | `/api/public/:slug` | — | Public business + services |
| GET | `/api/public/:slug/days` | — | Free times on each of the next 7 days |
| GET | `/api/public/:slug/slots` | — | Available slots for date + service |
| POST | `/api/public/:slug/book` | — | Create a booking |
| POST | `/api/demo` | — | Open a private demo business |
| GET | `/api/admin/dashboard` | Admin | Platform stats + withdrawals |
| PATCH | `/api/admin/withdrawals/:id` | Admin | Approve or reject a withdrawal |
| GET | `/health` | — | Is the app and its database working |

---

## Project Structure

```
BookOps/
├── backend/
│   ├── controllers/        # Request handlers
│   ├── models/             # Mongoose schemas
│   ├── routes/             # Express routers
│   ├── middleware/         # Auth, rate limits, input guard, error handler
│   ├── utils/              # Slot engine, booking lifecycle, wallet, outbox, worker
│   ├── scripts/            # Sample data, double-booking demonstration
│   ├── tests/              # Unit and integration tests
│   ├── config/             # DB connection
│   ├── app.js              # Builds the Express app
│   └── server.js           # Starts it
│
├── frontend/
│   └── src/
│       ├── pages/          # Route-level page components
│       ├── admin/          # Admin dashboard + login
│       ├── components/     # Shared layout components
│       ├── api/            # Axios API service files
│       └── context/        # Toast notifications context
│
└── docs/                   # Screenshots, setup guides for Stripe, Brevo, Google Calendar
```

---

## Optional Integrations Setup

| Integration | Guide |
|---|---|
| Google Calendar | [docs/google-calendar-setup](docs/google-calendar-setup/README.md) |
| Stripe Payments | [docs/stripe-setup](docs/stripe-setup/README.md) |
| Brevo Email | [docs/brevo-setup](docs/brevo-setup/README.md) |

---

## Known Limits

- Payouts to providers are recorded here but paid by hand. Stripe Connect or Razorpay Route would automate them.
- A business has one calendar, shared by all its services. Separate staff calendars are not built.
- Rate limits are kept in one server's memory. Several servers would need a shared store such as Redis.
- The dashboard loads all bookings to draw its charts.
