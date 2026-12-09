import { createLiveKitToken, normalizeLiveKitUrl } from './livekitToken.js';

export interface LiveTokenRequest {
  streamId?: string;
  role?: 'host' | 'viewer';
  displayName?: string;
  guestId?: string;
  authHeader?: string;
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
}

export interface LiveTokenResult {
  status: number;
  body: Record<string, unknown>;
}

/**
 * Validates caller permissions against Supabase and mints a scoped LiveKit room token.
 */
export async function resolveLiveKitToken(input: LiveTokenRequest): Promise<LiveTokenResult> {
  const fetchFn = input.fetchImpl || fetch;
  const streamId = String(input.streamId || '').trim();
  const role: 'host' | 'viewer' = input.role === 'host' ? 'host' : 'viewer';

  if (!streamId) {
    return { status: 400, body: { success: false, error: 'streamId is required' } };
  }

  const serverUrl = normalizeLiveKitUrl(input.env.LIVEKIT_URL || input.env.VITE_LIVEKIT_URL || '');
  const apiKey = (input.env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = (input.env.LIVEKIT_API_SECRET || '').trim();

  if (!serverUrl || !apiKey || !apiSecret) {
    return {
      status: 500,
      body: {
        success: false,
        error: 'LiveKit is not configured yet. Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET to environment variables.',
      },
    };
  }

  const supabaseUrl = (input.env.VITE_SUPABASE_URL || input.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const supabaseKey = (input.env.SUPABASE_SERVICE_ROLE_KEY || input.env.VITE_SUPABASE_ANON_KEY || '').trim();

  if (!supabaseUrl || !supabaseKey) {
    return {
      status: 500,
      body: { success: false, error: 'Supabase configuration is missing on the server.' },
    };
  }

  const rawAuth = String(input.authHeader || '').trim();
  const bearerToken = rawAuth.toLowerCase().startsWith('bearer ') ? rawAuth.slice(7).trim() : '';

  let authUser: { id: string; user_metadata?: Record<string, any> } | null = null;
  if (bearerToken) {
    try {
      const userRes = await fetchFn(`${supabaseUrl}/auth/v1/user`, {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${bearerToken}`,
        },
      });
      if (userRes.ok) {
        const parsed: any = await userRes.json().catch(() => null);
        if (parsed?.id) {
          authUser = parsed;
        }
      }
    } catch (err) {
      console.error('Failed to verify Supabase caller token:', err);
    }
  }

  if (role === 'host' && !authUser) {
    return {
      status: 401,
      body: { success: false, error: 'Please sign in as the creator to start broadcasting.' },
    };
  }

  const restAuthToken = input.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || bearerToken || supabaseKey;
  const streamRes = await fetchFn(
    `${supabaseUrl}/rest/v1/live_streams?id=eq.${encodeURIComponent(streamId)}&select=id,creator_id,room_name,status,access_type&limit=1`,
    {
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${restAuthToken}`,
      },
    }
  );

  if (!streamRes.ok) {
    return {
      status: 502,
      body: { success: false, error: 'Failed to load live stream metadata from database.' },
    };
  }

  const rawRows: unknown = await streamRes.json().catch(() => []);
  const rows: any[] = Array.isArray(rawRows) ? rawRows : [];
  const stream = rows[0];
  if (!stream) {
    return { status: 404, body: { success: false, error: 'Live stream not found.' } };
  }

  if (stream.status === 'ended' && role !== 'host') {
    return { status: 410, body: { success: false, error: 'This live broadcast has ended.' } };
  }

  const isCreator = Boolean(authUser?.id && authUser.id === stream.creator_id);

  if (role === 'host' && !isCreator) {
    return {
      status: 403,
      body: { success: false, error: 'Only the creator who owns this stream can broadcast.' },
    };
  }

  if (role === 'viewer' && stream.access_type === 'subscribers_only' && !isCreator) {
    if (!authUser) {
      return {
        status: 401,
        body: { success: false, error: 'Sign in with an active subscription to join this stream.' },
      };
    }

    const subRes = await fetchFn(
      `${supabaseUrl}/rest/v1/subscriptions?fan_id=eq.${encodeURIComponent(authUser.id)}&creator_id=eq.${encodeURIComponent(stream.creator_id)}&status=eq.active&select=id,expires_at&limit=5`,
      {
        headers: {
          apikey: supabaseKey,
          Authorization: `Bearer ${restAuthToken}`,
        },
      }
    );

    if (!subRes.ok) {
      return {
        status: 502,
        body: { success: false, error: 'Unable to verify subscription status.' },
      };
    }

    const rawSubs: unknown = await subRes.json().catch(() => []);
    const subs: any[] = Array.isArray(rawSubs) ? rawSubs : [];
    const nowMs = Date.now();
    const hasActiveSub = subs.some((s) => !s?.expires_at || new Date(s.expires_at).getTime() > nowMs);
    if (!hasActiveSub) {
      return {
        status: 403,
        body: { success: false, error: 'This live stream is exclusive to active subscribers.' },
      };
    }
  }

  const roomName = String(stream.room_name || stream.id);
  const sanitizedGuest = String(input.guestId || 'anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'anon';
  const identity = authUser?.id
    ? `${role === 'host' ? 'host' : 'viewer'}-${authUser.id}`
    : `guest-${sanitizedGuest}`;

  const fallbackName = role === 'host' ? 'Creator' : 'Guest';
  const name =
    String(input.displayName || '').trim() ||
    String(authUser?.user_metadata?.name || authUser?.user_metadata?.full_name || '').trim() ||
    fallbackName;

  const canPublish = role === 'host';
  const token = createLiveKitToken({
    apiKey,
    apiSecret,
    roomName,
    identity,
    name,
    canPublish,
    canSubscribe: true,
    canPublishData: true,
  });

  return {
    status: 200,
    body: {
      success: true,
      token,
      serverUrl,
      roomName,
      identity,
      canPublish,
    },
  };
}
