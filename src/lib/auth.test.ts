import test from 'node:test';
import assert from 'node:assert/strict';
import { handler as netlifyAuthHandler } from '../../netlify/functions/auth.mjs';

test('Netlify auth function verifies APP_PASSWORD env var across both /api/auth/verify and /.netlify/functions/auth/verify', async () => {
  const prev = process.env.APP_PASSWORD;
  process.env.APP_PASSWORD = 'TeamSharedPass#2026';

  try {
    const okRes = await netlifyAuthHandler({
      httpMethod: 'POST',
      path: '/api/auth/verify',
      body: JSON.stringify({ password: '  TeamSharedPass#2026  ' }),
    });
    assert.equal(okRes.statusCode, 200);
    const okBody = JSON.parse(okRes.body);
    assert.ok(okBody.token.startsWith('nf.'));
    assert.equal(okBody.canChangeInApp, false);
    assert.equal(okBody.managedBy, 'netlify-env');
    assert.equal(okBody.envConfigured, true);

    const badRes = await netlifyAuthHandler({
      httpMethod: 'POST',
      path: '/.netlify/functions/auth/verify',
      body: JSON.stringify({ password: 'SGFL2026' }),
    });
    assert.equal(badRes.statusCode, 401);

    const changeRes = await netlifyAuthHandler({
      httpMethod: 'POST',
      path: '/api/auth/change-password',
      body: JSON.stringify({ currentPassword: 'TeamSharedPass#2026', newPassword: 'Other' }),
    });
    assert.equal(changeRes.statusCode, 400);
  } finally {
    if (prev === undefined) delete process.env.APP_PASSWORD;
    else process.env.APP_PASSWORD = prev;
  }
});

test('Netlify auth function falls back to default salted scrypt hash when APP_PASSWORD is unset', async () => {
  const prev = process.env.APP_PASSWORD;
  delete process.env.APP_PASSWORD;

  try {
    const okRes = await netlifyAuthHandler({
      httpMethod: 'POST',
      path: '/api/auth/verify',
      body: JSON.stringify({ password: 'SGFL2026' }),
    });
    assert.equal(okRes.statusCode, 200);
    const okBody = JSON.parse(okRes.body);
    assert.equal(okBody.canChangeInApp, false);
    assert.equal(okBody.managedBy, 'netlify-default');
    assert.equal(okBody.envConfigured, false);

    const badRes = await netlifyAuthHandler({
      httpMethod: 'POST',
      path: '/api/auth/verify',
      body: JSON.stringify({ password: 'wrong' }),
    });
    assert.equal(badRes.statusCode, 401);
  } finally {
    if (prev !== undefined) process.env.APP_PASSWORD = prev;
  }
});
