import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import Booking from '../../models/Booking.js';
import Availability from '../../models/Availability.js';
import EmailOtp from '../../models/EmailOtp.js';
import OutboxEvent from '../../models/OutboxEvent.js';
import { addDays, getDayOfWeek, nowInTimezone } from '../../utils/time.js';
import { book, CODE, createBusiness, FAR_DATE, giveCode, skip, startTestServer } from '../helpers.js';

describe('booking a slot', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer(); });
  after(() => api?.stop());

  test('20 people book the same slot at once: exactly one gets it', async () => {
    const shop = await createBusiness();
    const results = await Promise.all(Array.from({ length: 20 }, () => book(api, shop, shop.free)));
    const statuses = results.map((result) => result.status);

    assert.equal(statuses.filter((status) => status === 201).length, 1);
    assert.equal(statuses.filter((status) => status === 409).length, 19);
    assert.equal(await Booking.countDocuments({ userId: shop.user._id }), 1);
  });

  test('losing the race does not use up the customer\'s code', async () => {
    const shop = await createBusiness();
    await book(api, shop, shop.free);

    const customerEmail = 'loser@test.dev';
    await giveCode(customerEmail);
    const body = { customerEmail, emailOtp: CODE };
    assert.equal((await book(api, shop, shop.free, body)).status, 409);
    await EmailOtp.deleteMany({ email: customerEmail, _id: { $ne: (await EmailOtp.findOne({ email: customerEmail }))._id } });
    assert.equal((await book(api, shop, shop.free, { ...body, startTime: '09:30' })).status, 201);
  });

  test('one code cannot make two bookings', async () => {
    const shop = await createBusiness();
    const customerEmail = 'twice@test.dev';
    await giveCode(customerEmail);
    const attempt = (startTime) => api.call('POST', `/public/${shop.slug}/book`, {
      body: {
        serviceId: String(shop.free._id), customerName: 'C', customerEmail, emailOtp: CODE, date: FAR_DATE, startTime,
      },
    });
    const results = await Promise.all([attempt('09:00'), attempt('10:00'), attempt('11:00')]);
    assert.equal(results.filter((result) => result.status === 201).length, 1);
  });

  test('the server decides the end time, whatever the browser sends', async () => {
    const shop = await createBusiness();
    const result = await book(api, shop, shop.free, { endTime: '17:00' });
    assert.equal(result.status, 201);
    assert.equal(result.data.booking.endTime, '09:30');
  });

  for (const [name, fields] of Object.entries({
    'text instead of a time': { startTime: 'abc' },
    'outside working hours': { startTime: '03:00' },
    'between two slots': { startTime: '09:10' },
    'a past date': { date: '2020-01-06' },
    'a date that does not exist': { date: '2099-02-30' },
    'an object instead of a date': { date: { $gt: '' } },
    'an object instead of a service': { serviceId: { $ne: null } },
  })) {
    test(`refused: ${name}`, async () => {
      const shop = await createBusiness();
      assert.equal((await book(api, shop, shop.free, fields)).status, 400);
      assert.equal(await Booking.countDocuments({ userId: shop.user._id }), 0);
    });
  }

  test('no slots are offered for past days or for times already gone today', async () => {
    const shop = await createBusiness();
    const slotsOn = async (date) => (
      await api.call('GET', `/public/${shop.slug}/slots?date=${date}&serviceId=${shop.free._id}`)
    ).data.slots;

    assert.equal((await slotsOn('2020-01-06')).length, 0);
    assert.equal((await slotsOn(FAR_DATE)).length, 16);

    const now = nowInTimezone('Asia/Kolkata');
    const today = await slotsOn(now.date);
    assert.ok(today.every((slot) => {
      const [hours, minutes] = slot.startTime.split(':').map(Number);
      return hours * 60 + minutes > now.minutes;
    }));
  });

  test('the day buttons agree with the real slots, for open, closed and part-booked days', async () => {
    const shop = await createBusiness();
    const today = nowInTimezone('Asia/Kolkata').date;
    const [busyDay, closedDay] = [addDays(today, 1), addDays(today, 2)];
    await Availability.deleteOne({ userId: shop.user._id, dayOfWeek: getDayOfWeek(closedDay) });
    assert.equal((await book(api, shop, shop.free, { date: busyDay })).status, 201);

    const { days } = (await api.call('GET', `/public/${shop.slug}/days?serviceId=${shop.free._id}`)).data;
    assert.equal(days.length, 7);
    assert.equal(days[0].date, today);
    assert.equal(days[1].freeSlots, 15);
    assert.equal(days[2].freeSlots, 0);
    assert.equal(days[3].freeSlots, 16);

    for (const day of days) {
      const { slots } = (await api.call('GET', `/public/${shop.slug}/slots?date=${day.date}&serviceId=${shop.free._id}`)).data;
      assert.equal(day.freeSlots, slots.length, day.date);
    }
  });

  test('a free booking queues its emails and calendar entry with it', async () => {
    const shop = await createBusiness();
    await book(api, shop, shop.free);
    const booking = await Booking.findOne({ userId: shop.user._id });
    const events = await OutboxEvent.find({ bookingId: booking._id });
    assert.deepEqual(events.map((event) => event.type).sort(), ['booking_email', 'booking_email', 'calendar_sync']);
  });

  test('the reply does not contain the email, the notes field or the secret token', async () => {
    const shop = await createBusiness();
    const { data } = await book(api, shop, shop.free, { notes: 'private' });
    for (const field of ['customerEmail', 'customerName', 'notes', 'accessToken']) {
      assert.ok(!(field in data.booking), field);
    }
  });
});

describe('managing bookings', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer(); });
  after(() => api?.stop());

  const bookFree = async (shop, startTime) => {
    await book(api, shop, shop.free, { startTime });
    return Booking.findOne({ userId: shop.user._id, startTime });
  };
  const patch = (shop, path, body) => api.call('PATCH', `/bookings/${path}`, { token: shop.token, body });

  test('cancelling frees the slot, and cancelled is final', async () => {
    const shop = await createBusiness();
    const first = await bookFree(shop, '09:00');
    assert.equal((await patch(shop, first._id, { status: 'cancelled' })).status, 200);
    assert.equal((await book(api, shop, shop.free)).status, 201);

    assert.equal((await patch(shop, first._id, { status: 'confirmed' })).status, 400);
    assert.equal((await patch(shop, first._id, { status: 'cancelled' })).status, 409);
    assert.equal((await patch(shop, `${first._id}/reschedule`, { date: FAR_DATE, startTime: '12:00', endTime: '12:30' })).status, 409);
    assert.equal(await Booking.countDocuments({ userId: shop.user._id, status: 'confirmed' }), 1);
  });

  test('two bookings cannot be moved to the same time', async () => {
    const shop = await createBusiness();
    const [a, b] = [await bookFree(shop, '09:00'), await bookFree(shop, '10:00')];
    const target = { date: FAR_DATE, startTime: '15:00', endTime: '15:30' };
    const results = await Promise.all([a, b].map((booking) => patch(shop, `${booking._id}/reschedule`, target)));
    assert.deepEqual(results.map((result) => result.status).sort(), [200, 409]);
  });

  test('a booking cannot be moved to the past or given a backwards time', async () => {
    const shop = await createBusiness();
    const booking = await bookFree(shop, '09:00');
    const move = (body) => patch(shop, `${booking._id}/reschedule`, body);
    assert.equal((await move({ date: '2020-01-01', startTime: '10:00', endTime: '10:30' })).status, 400);
    assert.equal((await move({ date: FAR_DATE, startTime: '11:00', endTime: '10:30' })).status, 400);
  });

  test('each booking is in exactly one tab, in the right order, 10 to a page', async () => {
    const [shop, other] = [await createBusiness(), await createBusiness()];
    const add = (fields) => Booking.create({
      userId: shop.user._id, serviceId: shop.free._id, customerName: 'C', customerEmail: 'c@test.dev',
      date: FAR_DATE, startTime: '09:00', endTime: '09:30', status: 'confirmed', ...fields,
    });
    for (let index = 0; index < 12; index += 1) {
      const hour = String(20 - index).padStart(2, '0');
      await add({ startTime: `${hour}:00`, endTime: `${hour}:30` });
    }
    await add({ date: '2020-01-06', isRescheduled: true });
    await add({ date: '2020-01-07' });
    await add({ status: 'cancelled' });
    await add({ status: 'pending_payment' });
    await add({ status: 'payment_failed' });

    const list = async (query, token = shop.token) => api.call('GET', `/bookings?${query}`, { token });
    const first = (await list('view=upcoming')).data;
    assert.deepEqual(first.counts, { upcoming: 12, past: 2, cancelled: 1 });
    assert.deepEqual([first.bookings.length, first.page, first.pages], [10, 1, 2]);
    assert.equal(first.bookings[0].startTime, '09:00');
    assert.equal(first.bookings[0].serviceId.name, 'Free');

    const second = (await list('view=upcoming&page=2')).data;
    assert.deepEqual(second.bookings.map((booking) => booking.startTime), ['19:00', '20:00']);
    assert.equal((await list('view=upcoming&page=99')).data.page, 2);
    assert.equal((await list('view=upcoming&page=-5')).data.page, 1);

    assert.deepEqual((await list('view=past')).data.bookings.map((booking) => booking.date), ['2020-01-07', '2020-01-06']);
    assert.deepEqual((await list('view=past&date=2020-01-06')).data.counts, { upcoming: 0, past: 1, cancelled: 0 });
    assert.deepEqual((await list('view=upcoming&rescheduled=true')).data.counts, { upcoming: 0, past: 1, cancelled: 0 });
    assert.deepEqual((await list('view=upcoming', other.token)).data.counts, { upcoming: 0, past: 0, cancelled: 0 });
    for (const view of ['nonsense', 'constructor']) {
      assert.equal((await list(`view=${view}`)).status, 400, view);
    }
  });

  test('one business cannot touch or see another business\'s booking', async () => {
    const [shop, other] = [await createBusiness(), await createBusiness()];
    const booking = await bookFree(shop, '09:00');
    assert.equal((await patch(other, booking._id, { status: 'cancelled' })).status, 404);
    assert.equal((await api.call('GET', '/bookings', { token: other.token })).data.bookings.length, 0);
    assert.equal((await api.call('GET', '/bookings', { token: shop.token })).data.bookings.length, 1);
  });
});
