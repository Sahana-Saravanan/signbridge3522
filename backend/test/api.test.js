import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';

process.env.JWT_SECRET ||= 'signbridge-test-secret';
const testToken = jwt.sign({ sub: '000000000000000000000001', role: 'user' }, process.env.JWT_SECRET);
const expiredToken = jwt.sign({ sub: '000000000000000000000001' }, process.env.JWT_SECRET, { expiresIn: '-1s' });

async function withServer(callback) {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
}

test('health endpoint responds with database state', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.status, 'ok');
    assert.equal(data.service, 'signbridge-backend');
    assert.ok(['connected', 'disconnected'].includes(data.database));
  });
});

test('protected routes reject missing, invalid, and expired JWTs', async () => {
  await withServer(async baseUrl => {
    for (const token of [null, 'invalid-token', expiredToken]) {
      const response = await fetch(`${baseUrl}/api/conversations/history`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      assert.equal(response.status, 401);
    }
  });
});

test('non-admin JWT cannot access admin APIs', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/admin/users`, {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    assert.equal(response.status, 403);
  });
});

test('WebRTC config reports diagnostic values and requires authentication', async () => {
  await withServer(async baseUrl => {
    const unauthorized = await fetch(`${baseUrl}/api/webrtc/config`);
    assert.equal(unauthorized.status, 401);
    const response = await fetch(`${baseUrl}/api/webrtc/config`, {
      headers: { Authorization: `Bearer ${testToken}` },
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(typeof data.stunConfigured, 'boolean');
    assert.equal(typeof data.turnConfigured, 'boolean');
    assert.equal(typeof data.credentialMode, 'string');
    assert.ok(Array.isArray(data.iceServers));
    assert.ok(data.iceServers.length >= 1);
  });
});

test('registration and login validate missing or malformed credentials', async () => {
  await withServer(async baseUrl => {
    const invalidRegistration = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: ' ', email: 'not-an-email', password: 'short', userType: 'hearing' }),
    });
    assert.equal(invalidRegistration.status, 400);

    const invalidLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'not-an-email', password: 'secret' }),
    });
    assert.equal(invalidLogin.status, 400);
  });
});

test('forgot password does not disclose unknown accounts', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'unknown@example.invalid' }),
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.message, 'If that email is registered, password reset instructions have been sent.');
  });
});

test('AI proxy routes require JWT authentication', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/ai/sign/status`);
    assert.equal(response.status, 401);
    const recognize = await fetch(`${baseUrl}/api/ai/sign/recognize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: 'unauthenticated' }),
    });
    assert.equal(recognize.status, 401);
  });
});

test('invalid reset token is rejected', async () => {
  await withServer(async baseUrl => {
    const response = await fetch(`${baseUrl}/api/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'invalid-token', password: 'NewPassword123' }),
    });
    assert.equal(response.status, 400);
  });
});
