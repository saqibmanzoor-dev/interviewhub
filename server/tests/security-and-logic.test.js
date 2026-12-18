import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import app from '../src/app.js';
import { protect, protectOptional } from '../src/middleware/authMiddleware.js';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken
} from '../src/utils/token.js';
import { zonedWallTimeToUtc } from '../src/services/availabilityService.js';
import { escapeHtml, escapeRegex, getSafeClientUrl } from '../src/utils/security.js';
import { executeCode } from '../src/controllers/codeExecutionController.js';
import { getIceServers } from '../src/controllers/interviewController.js';
import RoomState from '../src/models/RoomState.js';
import { sendMeetingStartedEmail } from '../src/services/emailService.js';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

describe('Phase 1 & 2 Security & Logic Verification', () => {
  it('protect() rejects missing, magic-prefix, unsigned, and arbitrary tokens with 401', async () => {
    const forgedJwt = jwt.sign({ id: '64b1f8e0d4c1a2b3c4d5e6f7', role: 'admin' }, 'wrong-secret');
    const badHeaders = [
      undefined,
      'Bearer ',
      'Bearer demo_token_admin_12345',
      'Bearer jwt_token_12345',
      'Bearer g_token_12345',
      'Bearer any-random-string',
      `Bearer ${forgedJwt}`
    ];

    for (const authHeader of badHeaders) {
      const req = { headers: authHeader ? { authorization: authHeader } : {} };
      const res = createMockRes();
      let nextCalled = false;
      await protect(req, res, () => { nextCalled = true; });
      expect(nextCalled).toBe(false);
      expect(res.statusCode).toBe(401);
      expect(req.user).toBeUndefined();
    }
  });

  it('protectOptional() sets req.user = null and calls next() on missing or invalid tokens', async () => {
    const req = { headers: { authorization: 'Bearer invalid-token' } };
    const res = createMockRes();
    let nextCalled = false;
    await protectOptional(req, res, () => { nextCalled = true; });
    expect(nextCalled).toBe(true);
    expect(req.user).toBeNull();
  });

  it('token utilities sign and verify both access and refresh tokens consistently', () => {
    const mockUser = {
      _id: '64b1f8e0d4c1a2b3c4d5e6f7',
      email: 'dev@interviewhub.io',
      role: 'interviewer',
      name: 'Dev User',
      organizationId: 'org-1'
    };
    const access = generateAccessToken(mockUser);
    const refresh = generateRefreshToken(mockUser);

    expect(verifyAccessToken(access).email).toBe('dev@interviewhub.io');
    expect(verifyRefreshToken(refresh).id).toBe('64b1f8e0d4c1a2b3c4d5e6f7');
  });

  it('zonedWallTimeToUtc accurately converts Asia/Kolkata (+05:30) and America/New_York DST', () => {
    // 09:00 Asia/Kolkata = 03:30 UTC
    const istDate = zonedWallTimeToUtc(2026, 6, 15, 9, 0, 'Asia/Kolkata');
    expect(istDate.toISOString()).toBe('2026-06-15T03:30:00.000Z');

    // 09:00 America/New_York in summer (EDT, UTC-4) = 13:00 UTC
    const edtDate = zonedWallTimeToUtc(2026, 7, 15, 9, 0, 'America/New_York');
    expect(edtDate.toISOString()).toBe('2026-07-15T13:00:00.000Z');

    // 09:00 America/New_York in winter (EST, UTC-5) = 14:00 UTC
    const estDate = zonedWallTimeToUtc(2026, 1, 15, 9, 0, 'America/New_York');
    expect(estDate.toISOString()).toBe('2026-01-15T14:00:00.000Z');
  });

  it('security helpers escape HTML and regex metacharacters', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(escapeRegex('a+b*(c)?')).toBe('a\\+b\\*\\(c\\)\\?');
  });

  it('executeCode runs JS in isolated worker, blocks process access, and blocks unsandboxed Python RCE', async () => {
    // 1. Valid JS execution
    const res1 = createMockRes();
    await executeCode(
      { body: { language: 'javascript', code: 'function isValid(s) { return s === "()"; }\nconsole.log(isValid("()"));' }, user: { role: 'candidate' } },
      res1,
      () => {}
    );
    expect(res1.body.data.status).toBe('Success');
    expect(res1.body.data.stdout).toContain('true');

    // 2. Blocked process access
    const res2 = createMockRes();
    await executeCode(
      { body: { language: 'javascript', code: 'process.exit(1);' }, user: { role: 'candidate' } },
      res2,
      () => {}
    );
    expect(res2.body.data.stderr).toContain('Security Policy Violation');

    // 3. Python does NOT execute on host
    const res3 = createMockRes();
    await executeCode(
      { body: { language: 'python', code: 'import os; print(os.environ)' }, user: { role: 'candidate' } },
      res3,
      () => {}
    );
    expect(res3.body.data.status).toBe('Execution Error');
    expect(res3.body.data.stderr).toContain('external sandbox runner');
  });

  it('CORS allows same-origin Vercel aliases and dev localhost ports while blocking unknown third-party origins', async () => {
    const sameOriginRes = await request(app)
      .get('/health')
      .set('Host', 'interviewhub-prod.vercel.app')
      .set('Origin', 'https://interviewhub-prod.vercel.app');
    expect(sameOriginRes.status).toBe(200);
    expect(sameOriginRes.headers['access-control-allow-origin']).toBe('https://interviewhub-prod.vercel.app');

    const devRes = await request(app)
      .get('/health')
      .set('Origin', 'http://localhost:5175');
    expect(devRes.status).toBe(200);
    expect(devRes.headers['access-control-allow-origin']).toBe('http://localhost:5175');

    const evilRes = await request(app)
      .get('/health')
      .set('Origin', 'https://evil-attacker.example');
    expect(evilRes.status).toBe(403);
  });

  it('RoomState schema validates serverless sync messages and WebRTC signals without stripping fields', () => {
    const doc = new RoomState({
      meetingCode: 'abc-defg-hij',
      activeCode: 'console.log(1);',
      activeLanguage: 'javascript',
      participants: [{ sessionId: 's_1', name: 'Host', role: 'interviewer', mic: true, video: true }],
      messages: [{ id: 'msg_1', senderName: 'Host', senderRole: 'interviewer', message: 'Hello!' }],
      signals: [{
        signalId: 'sig_1',
        fromSessionId: 's_1',
        toSessionId: 's_2',
        type: 'offer',
        payload: { type: 'offer', sdp: 'v=0...' }
      }]
    });
    expect(doc.validateSync()).toBeUndefined();
    expect(doc.signals[0].type).toBe('offer');
    expect(doc.signals[0].payload).toEqual({ type: 'offer', sdp: 'v=0...' });
    expect(doc.messages[0].senderName).toBe('Host');
    expect(doc.messages[0].message).toBe('Hello!');
  });

  it('getSafeClientUrl prefers request origin / forwarded host over localhost fallback', () => {
    expect(getSafeClientUrl({ headers: { origin: 'https://interviewhub-demo.vercel.app' } }))
      .toBe('https://interviewhub-demo.vercel.app');
    expect(getSafeClientUrl({ headers: { 'x-forwarded-host': 'interviewhub.vercel.app', 'x-forwarded-proto': 'https' } }))
      .toBe('https://interviewhub.vercel.app');
  });

  it('sendMeetingStartedEmail dispatches for deliverable emails and simulates mock domains', async () => {
    const realRes = await sendMeetingStartedEmail({
      recipientEmail: 'recruiter@gmail.com',
      recipientName: 'Recruiter',
      startedByName: 'Candidate',
      candidateName: 'Candidate',
      interviewTitle: 'Frontend Screen',
      meetingCode: 'abc-defg-hij',
      clientUrl: 'https://interviewhub-demo.vercel.app'
    });
    expect(realRes.success).toBe(true);
    expect(realRes.simulated).toBeUndefined();

    const mockRes = await sendMeetingStartedEmail({
      recipientEmail: 'rachel.green@example.com',
      recipientName: 'Rachel',
      interviewTitle: 'Frontend Screen',
      meetingCode: 'abc-defg-hij'
    });
    expect(mockRes.success).toBe(true);
    expect(mockRes.simulated).toBe(true);
  });

  it('GET /api/v1/health exposes boolean isServerless flag for authoritative room transport selection', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(typeof res.body.isServerless).toBe('boolean');
  });

  it('getIceServers returns STUN servers and honors server-side TURN env vars without exposing secrets in client code', async () => {
    const prevUrl = process.env.TURN_URL;
    const prevUser = process.env.TURN_USERNAME;
    const prevCred = process.env.TURN_CREDENTIAL;
    const prevMeteredDomain = process.env.METERED_DOMAIN;
    const prevMeteredKey = process.env.METERED_API_KEY;

    try {
      delete process.env.METERED_DOMAIN;
      delete process.env.METERED_API_KEY;
      delete process.env.TURN_URL;
      const fallbackRes = createMockRes();
      await getIceServers({}, fallbackRes);
      expect(fallbackRes.statusCode).toBe(200);
      expect(fallbackRes.body.data.turnConfigured).toBe(false);
      expect(fallbackRes.body.data.iceServers.some((s) => String(s.urls).includes('stun:'))).toBe(true);

      process.env.TURN_URL = 'turn:turn.example.org:443,turns:turn.example.org:443?transport=tcp';
      process.env.TURN_USERNAME = 'demo-user';
      process.env.TURN_CREDENTIAL = 'demo-pass';
      const customRes = createMockRes();
      await getIceServers({}, customRes);
      expect(customRes.statusCode).toBe(200);
      expect(customRes.body.data.turnConfigured).toBe(true);
      const turnEntry = customRes.body.data.iceServers.find((s) => s.username === 'demo-user');
      expect(turnEntry).toBeDefined();
      expect(turnEntry.urls).toEqual(['turn:turn.example.org:443', 'turns:turn.example.org:443?transport=tcp']);
    } finally {
      if (prevUrl === undefined) delete process.env.TURN_URL; else process.env.TURN_URL = prevUrl;
      if (prevUser === undefined) delete process.env.TURN_USERNAME; else process.env.TURN_USERNAME = prevUser;
      if (prevCred === undefined) delete process.env.TURN_CREDENTIAL; else process.env.TURN_CREDENTIAL = prevCred;
      if (prevMeteredDomain === undefined) delete process.env.METERED_DOMAIN; else process.env.METERED_DOMAIN = prevMeteredDomain;
      if (prevMeteredKey === undefined) delete process.env.METERED_API_KEY; else process.env.METERED_API_KEY = prevMeteredKey;
    }
  });
});
