import crypto from 'node:crypto';

// Salted scrypt hash used only when APP_PASSWORD env var is not configured in Netlify
const DEFAULT_FALLBACK_SALT = '43951443c352f85d01a8e6f320ae7fdb';
const DEFAULT_FALLBACK_HASH =
  '0c6185717e240ccc7f9071735c2f0f4d1fed7845791d72cf40d0d46802919e71fc250d6377a7e6163c443a55a27dc25c63346df20f1df559b4c398ec886d6760';

const EPHEMERAL_SIGNING_KEY = crypto.randomBytes(32);

function json(statusCode, payload) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(payload),
  };
}

function timingSafeEqualStrings(a, b) {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyAgainstFallbackHash(candidate) {
  const derived = crypto.scryptSync(candidate, DEFAULT_FALLBACK_SALT, 64);
  const stored = Buffer.from(DEFAULT_FALLBACK_HASH, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function signSessionToken() {
  const signingKey =
    (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim()) ||
    EPHEMERAL_SIGNING_KEY;
  const payload = Buffer.from(
    JSON.stringify({
      iat: Date.now(),
      nonce: crypto.randomBytes(12).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', signingKey)
    .update(payload)
    .digest('base64url');
  return `nf.${payload}.${sig}`;
}

export const handler = async (event) => {
  const path = event.path || '';
  const method = (event.httpMethod || 'GET').toUpperCase();
  const envPass = (process.env.APP_PASSWORD || '').trim();
  const managedBy = envPass ? 'netlify-env' : 'netlify-default';

  if (method === 'GET' && path.endsWith('/status')) {
    return json(200, {
      canChangeInApp: false,
      managedBy,
      envConfigured: Boolean(envPass),
    });
  }

  if (method === 'POST' && path.endsWith('/logout')) {
    return json(200, { ok: true });
  }

  if (method === 'POST' && path.endsWith('/change-password')) {
    return json(400, {
      error:
        'Passcode updates on Netlify must be saved in Netlify Environment Variables (APP_PASSWORD) so all users share the same password.',
    });
  }

  if (method === 'POST' && path.endsWith('/verify')) {
    let body = {};
    try {
      body = event.body ? JSON.parse(event.body) : {};
    } catch {
      return json(400, { error: 'Invalid request payload.' });
    }

    const candidate = typeof body.password === 'string' ? body.password.trim() : '';
    if (!candidate) {
      return json(400, { error: 'Password is required' });
    }

    const valid = envPass
      ? timingSafeEqualStrings(candidate, envPass)
      : verifyAgainstFallbackHash(candidate);

    if (!valid) {
      return json(401, { error: 'Incorrect passcode. Please try again.' });
    }

    return json(200, {
      token: signSessionToken(),
      canChangeInApp: false,
      managedBy,
      envConfigured: Boolean(envPass),
    });
  }

  return json(404, { error: 'Auth endpoint not found.' });
};
