import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createLiveKitToken, normalizeLiveKitUrl } from '../api/_lib/livekitToken';
import { resolveLiveKitToken } from '../api/_lib/liveTokenHandler';

test('normalizeLiveKitUrl converts https to wss and strips trailing slash', () => {
  assert.equal(normalizeLiveKitUrl('https://thegents.livekit.cloud/'), 'wss://thegents.livekit.cloud');
  assert.equal(normalizeLiveKitUrl('wss://thegents.livekit.cloud/'), 'wss://thegents.livekit.cloud');
});

test('createLiveKitToken generates a valid verifiable HS256 JWT', () => {
  const secret = 'test_secret_1234567890';
  const token = createLiveKitToken({
    apiKey: 'APIkey123',
    apiSecret: secret,
    roomName: 'live-room-1',
    identity: 'host-user-1',
    name: 'Amina',
    canPublish: true,
    nowSeconds: 1700000000,
    ttlSeconds: 3600,
  });

  const parts = token.split('.');
  assert.equal(parts.length, 3);

  const expectedSig = createHmac('sha256', secret)
    .update(`${parts[0]}.${parts[1]}`)
    .digest('base64')
    .replace(/=+$/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  assert.equal(parts[2], expectedSig);

  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  assert.equal(payload.iss, 'APIkey123');
  assert.equal(payload.sub, 'host-user-1');
  assert.equal(payload.exp, 1700003600);
  assert.deepEqual(payload.video, {
    room: 'live-room-1',
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
});

test('resolveLiveKitToken enforces host ownership and subscriber-only gates', async () => {
  const baseEnv = {
    LIVEKIT_URL: 'wss://thegents.livekit.cloud',
    LIVEKIT_API_KEY: 'APIkeyTest',
    LIVEKIT_API_SECRET: 'APIsecretTest',
    VITE_SUPABASE_URL: 'https://example.supabase.co',
    VITE_SUPABASE_ANON_KEY: 'anon-key',
  };

  const mockFetch = (options: {
    authUserId?: string;
    accessType?: 'public' | 'subscribers_only';
    subscribed?: boolean;
  }): typeof fetch => {
    return (async (url: RequestInfo | URL) => {
      const target = String(url);
      if (target.includes('/auth/v1/user')) {
        if (!options.authUserId) return new Response('{}', { status: 401 });
        return new Response(JSON.stringify({ id: options.authUserId, user_metadata: { name: 'Tester' } }), {
          status: 200,
        });
      }
      if (target.includes('/rest/v1/live_streams')) {
        return new Response(
          JSON.stringify([
            {
              id: 'stream-1',
              creator_id: 'creator-1',
              room_name: 'stream-1',
              status: 'live',
              access_type: options.accessType || 'public',
            },
          ]),
          { status: 200 }
        );
      }
      if (target.includes('/rest/v1/subscriptions')) {
        return new Response(
          JSON.stringify(options.subscribed ? [{ id: 'sub-1', expires_at: null }] : []),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    }) as typeof fetch;
  };

  // Unauthenticated host rejected
  const unauthHost = await resolveLiveKitToken({
    streamId: 'stream-1',
    role: 'host',
    env: baseEnv,
    fetchImpl: mockFetch({}),
  });
  assert.equal(unauthHost.status, 401);

  // Non-creator cannot mint host publish token
  const wrongHost = await resolveLiveKitToken({
    streamId: 'stream-1',
    role: 'host',
    authHeader: 'Bearer fake-token',
    env: baseEnv,
    fetchImpl: mockFetch({ authUserId: 'fan-99' }),
  });
  assert.equal(wrongHost.status, 403);

  // Stream creator receives canPublish: true host token
  const validHost = await resolveLiveKitToken({
    streamId: 'stream-1',
    role: 'host',
    authHeader: 'Bearer fake-token',
    env: baseEnv,
    fetchImpl: mockFetch({ authUserId: 'creator-1' }),
  });
  assert.equal(validHost.status, 200);
  assert.equal(validHost.body.canPublish, true);

  // Non-subscriber blocked from subscribers_only stream
  const deniedViewer = await resolveLiveKitToken({
    streamId: 'stream-1',
    role: 'viewer',
    authHeader: 'Bearer fake-token',
    env: baseEnv,
    fetchImpl: mockFetch({ authUserId: 'fan-2', accessType: 'subscribers_only', subscribed: false }),
  });
  assert.equal(deniedViewer.status, 403);

  // Active subscriber receives view-only token
  const paidViewer = await resolveLiveKitToken({
    streamId: 'stream-1',
    role: 'viewer',
    authHeader: 'Bearer fake-token',
    env: baseEnv,
    fetchImpl: mockFetch({ authUserId: 'fan-2', accessType: 'subscribers_only', subscribed: true }),
  });
  assert.equal(paidViewer.status, 200);
  assert.equal(paidViewer.body.canPublish, false);
});
