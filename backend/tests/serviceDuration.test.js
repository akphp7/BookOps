import test from 'node:test';
import assert from 'node:assert/strict';
import Service from '../models/Service.js';
import { buildSlots } from '../utils/slotGenerator.js';

const windows = [{ startTime: '09:00', endTime: '12:00' }];
const starts = (slots) => slots.map((slot) => slot.startTime);

// ---- Normal behaviour must not change ----

test('45-minute service in 09:00-12:00 gives four slots', () => {
  const slots = buildSlots({ windows, duration: 45, bookings: [] });
  assert.deepEqual(starts(slots), ['09:00', '09:45', '10:30', '11:15']);
});

test('a booked hour is skipped and its neighbours stay free', () => {
  const bookings = [{ startTime: '10:00', endTime: '11:00' }];
  const slots = buildSlots({ windows, duration: 60, bookings });
  assert.deepEqual(starts(slots), ['09:00', '11:00']);
});

// ---- The crash: duration 0 used to loop until memory ran out ----

for (const duration of [0, -30, null, undefined, NaN, 12.5]) {
  test(`duration ${duration} returns no slots instead of looping forever`, () => {
    assert.deepEqual(buildSlots({ windows, duration, bookings: [] }), []);
  });
}

// ---- The schema rules that keep bad values out ----

const errorFor = async (fields, path) => {
  const service = new Service({ userId: '64b000000000000000000001', name: 'Haircut', duration: 30, ...fields });
  const error = await service.validate().catch((reason) => reason);
  return error?.errors[path]?.message;
};

test('valid service passes', async () => {
  assert.equal(await errorFor({ duration: 45, price: 500 }, 'duration'), undefined);
});

test('duration must be a whole number from 5 to 1440', async () => {
  assert.match(await errorFor({ duration: 0 }, 'duration'), /at least 5/);
  assert.match(await errorFor({ duration: 1441 }, 'duration'), /one day/);
  assert.match(await errorFor({ duration: 12.5 }, 'duration'), /whole number/);
});

test('price cannot be negative', async () => {
  assert.match(await errorFor({ price: -500 }, 'price'), /negative/);
});
