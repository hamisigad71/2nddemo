import type { VercelRequest, VercelResponse } from '@vercel/node';
import { resolveLiveKitToken } from '../_lib/liveTokenHandler.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const authHeader = Array.isArray(req.headers.authorization)
      ? req.headers.authorization[0]
      : req.headers.authorization;

    const result = await resolveLiveKitToken({
      streamId: body?.streamId,
      role: body?.role,
      displayName: body?.displayName,
      guestId: body?.guestId,
      authHeader,
      env: process.env,
    });

    return res.status(result.status).json(result.body);
  } catch (err: any) {
    console.error('LiveKit token endpoint error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to generate live stream token',
    });
  }
}
