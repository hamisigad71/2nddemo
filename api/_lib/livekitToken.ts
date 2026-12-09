import { createHmac } from 'node:crypto';

export interface LiveKitTokenParams {
  apiKey: string;
  apiSecret: string;
  roomName: string;
  identity: string;
  name?: string;
  canPublish: boolean;
  canSubscribe?: boolean;
  canPublishData?: boolean;
  ttlSeconds?: number;
  nowSeconds?: number;
}

const base64UrlEncode = (input: string | Buffer): string =>
  Buffer.from(input)
    .toString('base64')
    .replace(/=+$/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

/**
 * Normalizes a LiveKit server URL into a WebSocket URL expected by livekit-client.
 */
export function normalizeLiveKitUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('https://')) return `wss://${trimmed.slice('https://'.length)}`;
  if (trimmed.startsWith('http://')) return `ws://${trimmed.slice('http://'.length)}`;
  return trimmed;
}

/**
 * Signs a LiveKit HS256 JWT access token using Node's built-in crypto module.
 */
export function createLiveKitToken(params: LiveKitTokenParams): string {
  const apiKey = params.apiKey.trim();
  const apiSecret = params.apiSecret.trim();
  if (!apiKey || !apiSecret) {
    throw new Error('LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required');
  }
  if (!params.roomName.trim() || !params.identity.trim()) {
    throw new Error('roomName and identity are required');
  }

  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = params.ttlSeconds ?? 4 * 60 * 60;

  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: apiKey,
      sub: params.identity,
      nbf: now - 5,
      exp: now + ttl,
      name: params.name || params.identity,
      video: {
        room: params.roomName,
        roomJoin: true,
        canPublish: params.canPublish,
        canSubscribe: params.canSubscribe ?? true,
        canPublishData: params.canPublishData ?? true,
      },
    })
  );

  const signingInput = `${header}.${payload}`;
  const signature = createHmac('sha256', apiSecret).update(signingInput).digest();
  return `${signingInput}.${base64UrlEncode(signature)}`;
}
