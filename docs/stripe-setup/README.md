# Stripe Setup

Use this file to enable paid bookings.

## 1. Create Stripe Account

1. Open Stripe.
2. Create an account or log in.
3. Open Stripe Dashboard.

Official docs:

```text
https://docs.stripe.com/keys
https://docs.stripe.com/api/authentication
```

## 2. Get Test Secret Key

1. Open Developers.
2. Open API keys.
3. Turn on Test mode.
4. Copy Secret key.

It starts with:

```text
sk_test_
```

## 3. Add Key In Backend Env

Open:

```text
backend/.env
```

Add:

```env
# Stripe secret key
STRIPE_SECRET_KEY=sk_test_your_key_here
```

The secret key is enough to take test payments on your own computer. A live
site also needs the webhook below.

### Webhook (needed for a live site)

Stripe calls the webhook when a payment finishes, so the booking is confirmed
even if the customer closes the tab.

1. In Stripe, open Developers, then Webhooks, and add this endpoint:
   `https://your-backend-address/api/payments/webhook`
2. Choose the events `checkout.session.completed` and `checkout.session.expired`.
3. Copy the signing secret (it starts with `whsec_`) into `backend/.env`:

```env
STRIPE_WEBHOOK_SECRET=whsec_your_secret_here
```

Without a webhook, payments are still checked on the success page and once a
minute for bookings whose 35-minute hold has ended.

## 4. Restart Backend

```bash
cd backend
npm start
```

## 5. Test Payment

1. Open the app.
2. Create a service with price more than `0`.
3. Open public booking page.
4. Book the service.
5. Stripe Checkout should open.
6. Pay with Stripe test card.
