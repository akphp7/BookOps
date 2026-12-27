import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import mongoose from 'mongoose';
import Booking from '../../models/Booking.js';
import User from '../../models/User.js';
import WalletTransaction from '../../models/WalletTransaction.js';
import { deleteEndedDemos } from '../../utils/demo.js';
import { timesOverlap } from '../../utils/overlap.js';
import { processOutbox } from '../../utils/outbox.js';
import { book, createBusiness, FAR_DATE, skip, startTestServer } from '../helpers.js';

describe('demo', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer(); });
  after(() => api?.stop());

  const startDemo = async () => {
    const { status, data } = await api.call('POST', '/demo');
    assert.equal(status, 201);
    const { user } = (await api.call('GET', '/auth/me', { token: data.token })).data;
    const services = (await api.call('GET', `/public/${user.slug}`)).data.services;
    return {
      token: data.token,
      user,
      free: services.find((service) => service.price === 0),
      paid: services.find((service) => service.name === 'Haircut'),
    };
  };
  const wallet = async (demo) => (await api.call('GET', '/payments', { token: demo.token })).data.wallet;

  // Uses the code shown on the screen, like a visitor would.
  const bookInDemo = async (demo, service, startTime = '10:00') => {
    const customerEmail = `visitor-${Math.random()}@test.dev`;
    const { data } = await api.call('POST', `/public/${demo.user.slug}/request-otp`, { body: { customerEmail } });
    assert.match(data.result.demoCode, /^\d{6}$/);
    return api.call('POST', `/public/${demo.user.slug}/book`, {
      body: {
        serviceId: service._id, customerName: 'Visitor', customerEmail, emailOtp: data.result.demoCode, date: FAR_DATE, startTime,
      },
    });
  };
  const sessionOf = (result) => result.data.checkoutUrl.split('/').pop();
  const pay = (sessionId) => api.call('POST', `/demo/payments/${sessionId}/pay`);

  test('one click gives a filled business whose numbers add up', async () => {
    const demo = await startDemo();
    const bookings = await Booking.find({ userId: demo.user.id }).lean();
    assert.ok(bookings.length > 30);

    const totals = await wallet(demo);
    assert.ok(totals.available > 0);
    assert.equal(totals.available + totals.pendingWithdrawals + totals.paidWithdrawals, totals.earned);

    const active = bookings.filter((booking) => booking.status === 'confirmed');
    active.forEach((a, index) => active.slice(index + 1).forEach((b) => {
      assert.ok(a.date !== b.date || !timesOverlap(a.startTime, a.endTime, b.startTime, b.endTime));
    }));
  });

  test('two visitors never see or change each other\'s data', async () => {
    const [first, second] = [await startDemo(), await startDemo()];
    await bookInDemo(first, first.free);
    const [booking] = await Booking.find({ userId: first.user.id, date: FAR_DATE });

    const list = (await api.call('GET', '/bookings', { token: second.token })).data.bookings;
    assert.ok(!list.some((item) => item._id === String(booking._id)));
    const cancel = await api.call('PATCH', `/bookings/${booking._id}`, { token: second.token, body: { status: 'cancelled' } });
    assert.equal(cancel.status, 404);
  });

  test('a demo payment confirms the booking, pays the provider and can be refunded', async () => {
    const demo = await startDemo();
    const before = (await wallet(demo)).earned;
    const sessionId = sessionOf(await bookInDemo(demo, demo.paid));

    const page = (await api.call('GET', `/demo/payments/${sessionId}`)).data.payment;
    assert.equal(page.amount, 50000);
    assert.equal(page.isOpen, true);

    const results = await Promise.all([pay(sessionId), pay(sessionId)]);
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
    assert.equal((await wallet(demo)).earned - before, 45000);

    const status = await api.call('GET', `/public/booking/status?session_id=${sessionId}`);
    assert.equal(status.data.booking.status, 'confirmed');

    const booking = await Booking.findOne({ stripeSessionId: sessionId });
    await api.call('PATCH', `/bookings/${booking._id}`, { token: demo.token, body: { status: 'cancelled' } });
    await processOutbox();
    assert.equal((await Booking.findById(booking._id)).paymentStatus, 'refunded');
    assert.equal((await wallet(demo)).earned, before);
    assert.equal(api.stripe.refunds.rows.size, 0, 'the real payment service was never used');
  });

  test('cancelling on the demo payment page closes it', async () => {
    const demo = await startDemo();
    const sessionId = sessionOf(await bookInDemo(demo, demo.paid));
    const { cancelUrl } = (await api.call('GET', `/demo/payments/${sessionId}`)).data.payment;
    await api.call('POST', '/public/booking/cancel-payment', { body: { token: new URL(cancelUrl).searchParams.get('token') } });
    assert.equal((await pay(sessionId)).status, 409);
  });

  test('a code shown in a demo is useless at a real business', async () => {
    const [demo, shop] = [await startDemo(), await createBusiness()];
    const customerEmail = 'someone-else@test.dev';
    const { data } = await api.call('POST', `/public/${demo.user.slug}/request-otp`, { body: { customerEmail } });

    const result = await api.call('POST', `/public/${shop.slug}/book`, {
      body: {
        serviceId: String(shop.free._id), customerName: 'X', customerEmail, emailOtp: data.result.demoCode, date: FAR_DATE, startTime: '09:00',
      },
    });
    assert.equal(result.status, 400);
  });

  test('a real business never shows its codes or takes pretend money', async () => {
    const shop = await createBusiness();
    const otp = await api.call('POST', `/public/${shop.slug}/request-otp`, { body: { customerEmail: 'real@test.dev' } });
    assert.ok(!JSON.stringify(otp.data).includes('demoCode'));

    const paid = await book(api, shop, shop.paid);
    assert.ok(!paid.data.checkoutUrl.includes('demo-payment'));
  });

  test('a visitor can approve only their own withdrawals, and only in a demo', async () => {
    const [demo, other, shop] = [await startDemo(), await startDemo(), await createBusiness()];
    const { withdrawals } = (await api.call('GET', '/payments', { token: demo.token })).data;
    const pending = withdrawals.find((withdrawal) => withdrawal.status === 'pending');
    const decide = (token, status = 'rejected') => api.call('PATCH', `/demo/withdrawals/${pending._id}`, { token, body: { status } });

    assert.equal((await decide(other.token)).status, 404);
    assert.equal((await decide(shop.token)).status, 403);
    const before = (await wallet(demo)).available;
    assert.equal((await decide(demo.token)).status, 200);
    assert.equal((await wallet(demo)).available - before, pending.amount);
  });

  test('a demo cannot open the admin panel, send email or connect Google', async () => {
    const demo = await startDemo();
    assert.equal((await api.call('GET', '/admin/dashboard', { token: demo.token })).status, 403);
    assert.equal((await api.call('POST', '/integrations/email/test', { token: demo.token, body: {} })).status, 403);
    assert.equal((await api.call('GET', '/integrations/google/connect', { token: demo.token })).status, 403);
  });

  test('demo money does not appear in the real admin totals', async () => {
    const token = (await api.call('POST', '/admin/login', { body: { email: 'admin@test.dev', password: 'admin-password' } })).data.token;
    const before = (await api.call('GET', '/admin/dashboard', { token })).data;
    const demo = await startDemo();
    const now = (await api.call('GET', '/admin/dashboard', { token })).data;
    assert.deepEqual(now.summary, before.summary);
    assert.ok(!now.users.some((user) => user.slug === demo.user.slug));
  });

  test('renaming a demo does not take a public name', async () => {
    const demo = await startDemo();
    const { data } = await api.call('PUT', '/auth/profile', { token: demo.token, body: { businessName: 'Famous Brand' } });
    assert.equal(data.user.businessName, 'Famous Brand');
    assert.equal(data.user.slug, demo.user.slug);
  });

  test('an ended demo is locked and fully deleted, and nothing else is', async () => {
    const [ended, live, shop] = [await startDemo(), await startDemo(), await createBusiness()];
    await bookInDemo(ended, ended.paid);
    await User.updateOne({ _id: ended.user.id }, { demoExpiresAt: new Date(Date.now() - 1000) });
    assert.equal((await api.call('GET', '/auth/me', { token: ended.token })).status, 401);

    const bookingIds = await Booking.find({ userId: ended.user.id }).distinct('_id');
    assert.equal(await deleteEndedDemos(), 1);

    const userId = new mongoose.Types.ObjectId(ended.user.id);
    for (const model of Object.values(mongoose.models)) {
      const left = await model.countDocuments({ $or: [{ _id: userId }, { userId }, { bookingId: { $in: bookingIds } }] });
      assert.equal(left, 0, model.modelName);
    }
    assert.equal((await api.call('GET', '/auth/me', { token: live.token })).status, 200);
    assert.equal((await api.call('GET', '/auth/me', { token: shop.token })).status, 200);
    assert.ok(await WalletTransaction.exists({ userId: live.user.id }));
  });
});

describe('demo limit', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer({ disableRateLimits: false }); });
  after(() => api?.stop());

  test('the 11th demo in an hour from one address is refused', async () => {
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await api.call('POST', '/demo')).status);
    assert.deepEqual([...new Set(statuses.slice(0, 10))], [201]);
    assert.equal(statuses[10], 429);
  });
});
