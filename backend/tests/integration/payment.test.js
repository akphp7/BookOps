import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import Booking from '../../models/Booking.js';
import OutboxEvent from '../../models/OutboxEvent.js';
import WalletTransaction from '../../models/WalletTransaction.js';
import { sweepExpiredHolds } from '../../utils/checkout.js';
import { processOutbox } from '../../utils/outbox.js';
import { book, createBusiness, FAR_DATE, skip, startTestServer } from '../helpers.js';

const PAYOUT = 45000; // 500 rupees minus the 10% fee, in paise

describe('payments', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer(); });
  after(() => api?.stop());

  const bookPaid = async (shop, overrides) => {
    const result = await book(api, shop, shop.paid, overrides);
    assert.equal(result.status, 201);
    const booking = await Booking.findOne({ stripeSessionId: result.data.checkoutUrl.split('/').pop() }).select('+accessToken');
    return booking;
  };
  const expireHold = (booking) => Booking.updateOne({ _id: booking._id }, { holdExpiresAt: new Date(Date.now() - 1000) });
  const statusPage = (booking) => api.call('GET', `/public/booking/status?session_id=${booking.stripeSessionId}`);
  const completed = (booking) => api.sendWebhook('checkout.session.completed', api.stripe.pay(booking.stripeSessionId));
  const walletOf = async (shop) => (await api.call('GET', '/payments', { token: shop.token })).data.wallet;
  const reload = (booking) => Booking.findById(booking._id);

  test('the payment page closes before the slot is released', async () => {
    const booking = await bookPaid(await createBusiness());
    const closesAt = (await api.stripe.checkout.sessions.retrieve(booking.stripeSessionId)).params.expires_at * 1000;
    assert.ok(closesAt - Date.now() >= 30 * 60 * 1000, 'Stripe requires at least 30 minutes');
    assert.ok(closesAt < booking.holdExpiresAt.getTime());
  });

  test('the webhook confirms the booking even if the customer closes the tab', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    assert.equal((await completed(booking)).status, 200);

    const saved = await reload(booking);
    assert.equal(saved.status, 'confirmed');
    assert.equal(saved.paymentStatus, 'paid');
    assert.equal((await walletOf(shop)).available, PAYOUT);
  });

  test('webhook and success page arriving together pay the provider once', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    api.stripe.pay(booking.stripeSessionId);
    const results = await Promise.all([completed(booking), statusPage(booking), completed(booking), statusPage(booking)]);

    assert.ok(results.every((result) => result.status === 200));
    assert.equal((await walletOf(shop)).earned, PAYOUT);
    assert.equal(await OutboxEvent.countDocuments({ bookingId: booking._id }), 3);
  });

  test('a webhook with a wrong signature is refused', async () => {
    const booking = await bookPaid(await createBusiness());
    const result = await api.sendWebhook('checkout.session.completed', api.stripe.pay(booking.stripeSessionId), 'whsec_wrong');
    assert.equal(result.status, 400);
    assert.equal((await reload(booking)).status, 'pending_payment');
  });

  test('two customers pay for one slot: one booking, one refund, never a double booking', async () => {
    for (let round = 0; round < 10; round += 1) {
      const shop = await createBusiness();
      const first = await bookPaid(shop);
      await expireHold(first);
      const second = await bookPaid(shop);

      await Promise.all([completed(first), completed(second)]);
      await processOutbox();

      const statuses = (await Booking.find({ userId: shop.user._id, date: FAR_DATE })).map((booking) => `${booking.status}/${booking.paymentStatus}`);
      assert.deepEqual(statuses.sort(), ['confirmed/paid', 'payment_failed/refunded']);
      assert.equal((await walletOf(shop)).earned, PAYOUT);
    }
  });

  test('cancel on the payment page closes the checkout, so it can no longer be paid', async () => {
    const booking = await bookPaid(await createBusiness());
    await api.call('POST', '/public/booking/cancel-payment', { body: { token: booking.accessToken } });

    assert.equal((await reload(booking)).status, 'payment_failed');
    assert.equal((await api.stripe.checkout.sessions.retrieve(booking.stripeSessionId)).status, 'expired');
  });

  test('a payment that slips through after cancelling still gets its booking', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    api.stripe.pay(booking.stripeSessionId);
    await api.call('POST', '/public/booking/cancel-payment', { body: { token: booking.accessToken } });
    await completed(booking);
    assert.equal((await reload(booking)).status, 'confirmed');
  });

  test('strangers cannot cancel or read bookings', async () => {
    const booking = await bookPaid(await createBusiness());
    const cancel = (body) => api.call('POST', '/public/booking/cancel-payment', { body });
    assert.equal((await cancel({ token: { $ne: null } })).status, 400);
    assert.equal((await cancel({ booking_id: String(booking._id) })).status, 400);
    await cancel({ token: 'guess' });
    assert.equal((await reload(booking)).status, 'pending_payment');
    assert.equal((await api.call('GET', `/public/booking/status?booking_id=${booking._id}`)).status, 400);
  });

  test('cancelling a paid booking refunds the customer and takes the payout back', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    await completed(booking);
    await api.call('PATCH', `/bookings/${booking._id}`, { token: shop.token, body: { status: 'cancelled' } });
    assert.equal((await walletOf(shop)).available, 0);

    await processOutbox();
    await processOutbox();
    assert.equal((await reload(booking)).paymentStatus, 'refunded');
    assert.equal(api.stripe.refunds.rows.get(`refund_${booking._id}`).paymentIntent, `pi_${booking.stripeSessionId}`);
  });

  test('ten withdrawals of the full balance at once: only one works', async () => {
    const shop = await createBusiness();
    await completed(await bookPaid(shop));
    const results = await Promise.all(Array.from({ length: 10 }, () => (
      api.call('POST', '/payments/withdrawals', { token: shop.token, body: { amount: PAYOUT } })
    )));
    assert.equal(results.filter((result) => result.status === 201).length, 1);
    assert.equal((await walletOf(shop)).available, 0);
  });

  test('a refund after a withdrawal is covered by later earnings first', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    await completed(booking);
    await api.call('POST', '/payments/withdrawals', { token: shop.token, body: { amount: PAYOUT } });
    await api.call('PATCH', `/bookings/${booking._id}`, { token: shop.token, body: { status: 'cancelled' } });

    await completed(await bookPaid(shop, { startTime: '11:00' }));
    assert.equal((await walletOf(shop)).available, 0);
    await completed(await bookPaid(shop, { startTime: '12:00' }));
    assert.equal((await walletOf(shop)).available, PAYOUT);
  });

  test('two admins reject one withdrawal at once: the money returns once', async () => {
    const shop = await createBusiness();
    await completed(await bookPaid(shop));
    const { data } = await api.call('POST', '/payments/withdrawals', { token: shop.token, body: { amount: PAYOUT } });
    const token = (await api.call('POST', '/admin/login', { body: { email: 'admin@test.dev', password: 'admin-password' } })).data.token;
    const reject = () => api.call('PATCH', `/admin/withdrawals/${data.withdrawal._id}`, { token, body: { status: 'rejected' } });

    const results = await Promise.all([reject(), reject(), reject()]);
    assert.equal(results.filter((result) => result.status === 200).length, 1);
    assert.equal((await walletOf(shop)).available, PAYOUT);
    assert.equal(await WalletTransaction.countDocuments({ type: 'withdrawal_reversal' }), 1);
  });

  test('if Stripe is down, the slot is given back at once', async () => {
    const shop = await createBusiness();
    api.stripe.failNextCreate();
    assert.equal((await book(api, shop, shop.paid)).status, 502);
    assert.equal((await book(api, shop, shop.paid)).status, 201);
  });

  test('the sweep rescues a paid booking and closes an unpaid one', async () => {
    const shop = await createBusiness();
    const paid = await bookPaid(shop);
    const unpaid = await bookPaid(shop, { startTime: '10:00' });
    api.stripe.pay(paid.stripeSessionId);
    await Promise.all([paid, unpaid].map(expireHold));

    await sweepExpiredHolds();
    assert.equal((await reload(paid)).status, 'confirmed');
    assert.equal((await reload(unpaid)).status, 'payment_failed');
  });

  test('a failed job is tried again later instead of being lost', async () => {
    const shop = await createBusiness();
    const booking = await bookPaid(shop);
    await completed(booking);
    await api.call('PATCH', `/bookings/${booking._id}`, { token: shop.token, body: { status: 'cancelled' } });

    const realCreate = api.stripe.refunds.create;
    api.stripe.refunds.create = async () => { throw new Error('network down'); };
    await processOutbox();
    api.stripe.refunds.create = realCreate;

    const job = await OutboxEvent.findOne({ bookingId: booking._id, type: 'refund' });
    assert.equal(job.status, 'pending');
    assert.equal(job.lastError, 'network down');
    await OutboxEvent.updateOne({ _id: job._id }, { availableAt: new Date() });
    await processOutbox();
    assert.equal((await reload(booking)).paymentStatus, 'refunded');
  });
});
