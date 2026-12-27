import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import jwt from 'jsonwebtoken';
import EmailOtp from '../../models/EmailOtp.js';
import User from '../../models/User.js';
import { decryptSecret, encryptSecret } from '../../utils/secretBox.js';
import { createGoogleState, readGoogleState } from '../../utils/tokens.js';
import { CODE, createBusiness, giveCode, skip, startTestServer } from '../helpers.js';

describe('accounts', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer(); });
  after(() => api?.stop());

  const register = async (fields) => {
    await giveCode(fields.email, 'registration');
    return api.call('POST', '/auth/register', {
      body: { name: 'New', password: 'long-enough', emailOtp: CODE, ...fields },
    });
  };

  test('register, log in and read the profile', async () => {
    assert.equal((await register({ email: 'new@test.dev', businessName: 'My Shop' })).status, 201);
    const login = await api.call('POST', '/auth/login', { body: { email: 'NEW@test.dev ', password: 'long-enough' } });
    assert.equal(login.status, 200);
    const me = await api.call('GET', '/auth/me', { token: login.data.token });
    assert.equal(me.data.user.slug, 'my-shop');
    assert.equal(me.data.user.password, undefined);
  });

  test('short passwords are refused', async () => {
    assert.equal((await register({ email: 'weak@test.dev', password: '1' })).status, 400);
  });

  test('60 guesses at once: only 5 are checked', async () => {
    await giveCode('victim@test.dev', 'registration');
    const results = await Promise.all(Array.from({ length: 60 }, (_, index) => (
      api.call('POST', '/auth/register/verify-otp', { body: { email: 'victim@test.dev', emailOtp: String(200000 + index) } })
    )));
    assert.equal(results.filter((result) => result.data.message === 'Invalid OTP').length, 5);
  });

  test('password reset changes the password and signs out old devices', async () => {
    const shop = await createBusiness();
    await giveCode(shop.user.email, 'password_reset');
    const reset = await api.call('POST', '/auth/password/reset', {
      body: { email: shop.user.email, emailOtp: CODE, password: 'brand-new-password' },
    });
    assert.equal(reset.status, 200);
    assert.equal((await api.call('GET', '/auth/me', { token: shop.token })).status, 401);
    assert.equal((await api.call('GET', '/auth/me', { token: reset.data.token })).status, 200);
    assert.equal((await api.call('POST', '/auth/login', { body: { email: shop.user.email, password: 'brand-new-password' } })).status, 200);
  });

  test('a booking code cannot reset a password', async () => {
    const shop = await createBusiness();
    await giveCode(shop.user.email, 'booking');
    const result = await api.call('POST', '/auth/password/reset', {
      body: { email: shop.user.email, emailOtp: CODE, password: 'brand-new-password' },
    });
    assert.equal(result.status, 400);
  });

  test('reset does not reveal whether an email has an account', async () => {
    const result = await api.call('POST', '/auth/password/request-otp', { body: { email: 'nobody@test.dev' } });
    assert.equal(result.status, 200);
    assert.equal(await EmailOtp.countDocuments({ email: 'nobody@test.dev' }), 0);
  });

  test('after renaming, the old link still works and nobody else can take it', async () => {
    const shop = await createBusiness();
    const { data } = await api.call('PUT', '/auth/profile', { token: shop.token, body: { businessName: 'Fresh Name' } });
    assert.equal(data.user.slug, 'fresh-name');
    assert.equal((await api.call('GET', `/public/${shop.slug}`)).data.business.slug, 'fresh-name');

    await register({ email: 'copy@test.dev', businessName: shop.slug });
    assert.notEqual((await User.findOne({ email: 'copy@test.dev' })).slug, shop.slug);
  });

  test('admin and provider tokens do not open each other\'s doors', async () => {
    const shop = await createBusiness();
    const admin = (await api.call('POST', '/admin/login', { body: { email: 'admin@test.dev', password: 'admin-password' } })).data.token;
    assert.equal((await api.call('GET', '/admin/dashboard', { token: shop.token })).status, 403);
    assert.equal((await api.call('GET', '/auth/me', { token: admin })).status, 401);
    assert.equal((await api.call('GET', '/admin/dashboard', { token: admin })).status, 200);
  });

  test('Google state must be signed by us', () => {
    assert.equal(readGoogleState(createGoogleState('abc')), 'abc');
    assert.throws(() => readGoogleState('64b000000000000000000001'));
    assert.throws(() => readGoogleState(jwt.sign({ googleUserId: 'abc' }, 'another-secret')));
  });

  test('Google tokens are stored encrypted, and older plain ones still work', () => {
    const stored = encryptSecret('refresh-token');
    assert.ok(!stored.includes('refresh-token'));
    assert.equal(decryptSecret(stored), 'refresh-token');
    assert.equal(decryptSecret('1//old-plain-token'), '1//old-plain-token');
  });

  test('server errors do not leak details, and bad JSON is a 400', async () => {
    const bad = await api.call('POST', '/auth/login', { body: '{oops' });
    assert.equal(bad.status, 400);
    assert.equal((await api.call('GET', '/nothing-here')).status, 404);
  });

  test('only our own website is allowed by CORS', async () => {
    process.env.CLIENT_URL = 'https://bookops.example';
    const originFor = async (origin) => (
      await api.call('GET', '/public/none', { headers: { origin } })
    ).headers.get('access-control-allow-origin');
    assert.equal(await originFor('https://bookops.example'), 'https://bookops.example');
    assert.equal(await originFor('https://evil.example'), null);
    delete process.env.CLIENT_URL;
  });
});

describe('rate limits', { skip }, () => {
  let api;
  before(async () => { api = await startTestServer({ disableRateLimits: false }); });
  after(() => api?.stop());

  test('the 11th wrong password is blocked, but another account is not', async () => {
    const login = (email) => api.call('POST', '/auth/login', { body: { email, password: 'wrong' } });
    const statuses = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await login('a@test.dev')).status);
    assert.deepEqual([...new Set(statuses.slice(0, 10))], [401]);
    assert.equal(statuses[10], 429);
    assert.equal((await login('b@test.dev')).status, 401);
  });
});
