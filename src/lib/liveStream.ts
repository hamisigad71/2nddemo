import { supabase } from "./supabase";
import { notifySubscribersOfLiveStream } from "./db";
import { validateChatMessage } from "./chatFilter";
import { resolveUserAvatar } from "./avatar";

export interface LiveStream {
  id: string;
  creatorId: string;
  creatorName: string;
  creatorHandle?: string;
  creatorAvatar?: string;
  roomName?: string;
  title: string;
  description?: string;
  category?: string;
  status: "live" | "ended";
  accessType: "public" | "subscribers_only" | "ticketed";
  ticketPrice: number;
  viewerCount: number;
  startedAt: string;
  endedAt?: string;
}

export interface LiveMessage {
  id: string;
  streamId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  text: string;
  isTip?: boolean;
  tipAmount?: number;
  createdAt: string;
}

export interface LiveTokenResponse {
  token: string;
  serverUrl: string;
  roomName: string;
  identity: string;
  canPublish: boolean;
}

export class LiveTokenError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

interface CreatorSummary {
  uid: string;
  name?: string;
  username?: string;
  avatar?: string;
}

function mapStreamRow(row: any, profile?: CreatorSummary): LiveStream {
  const displayName =
    profile?.name ||
    row.title?.split(" - ")[0] ||
    "Creator";
  const handle = profile?.username
    ? `@${profile.username.replace(/^@/, "")}`
    : `@${displayName.toLowerCase().replace(/[^a-z0-9]/g, "") || "creator"}`;

  return {
    id: row.id,
    creatorId: row.creator_id,
    creatorName: displayName,
    creatorHandle: handle,
    creatorAvatar: resolveUserAvatar(profile?.avatar, displayName),
    roomName: row.room_name || row.id,
    title: row.title || "Live Stream",
    description: row.description || "",
    category: row.category || "Live",
    status: row.status === "ended" ? "ended" : "live",
    accessType: (row.access_type as LiveStream["accessType"]) || "public",
    ticketPrice: Number(row.ticket_price || 0),
    viewerCount: Math.max(1, Number(row.viewer_count || 1)),
    startedAt: row.started_at || new Date().toISOString(),
    endedAt: row.ended_at || undefined,
  };
}

function mapMessageRow(row: any): LiveMessage {
  return {
    id: String(row.id),
    streamId: row.stream_id,
    userId: row.user_id,
    userName: row.user_name || "Viewer",
    userAvatar: row.user_avatar || undefined,
    text: row.text || "",
    isTip: Boolean(row.is_tip),
    tipAmount: Number(row.tip_amount || 0),
    createdAt: row.created_at || new Date().toISOString(),
  };
}

async function fetchCreatorMap(creatorIds: string[]): Promise<Map<string, CreatorSummary>> {
  const map = new Map<string, CreatorSummary>();
  const uniqueIds = Array.from(new Set(creatorIds.filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  try {
    const { data } = await supabase
      .from("users")
      .select("uid, name, username, avatar")
      .in("uid", uniqueIds);

    (data || []).forEach((u: any) => {
      if (u?.uid) map.set(u.uid, u);
    });
  } catch (err) {
    console.warn("Unable to enrich stream creators:", err);
  }

  return map;
}

function getGuestId(): string {
  try {
    const key = "tgd_live_guest_id";
    let id = sessionStorage.getItem(key);
    if (!id) {
      id = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      sessionStorage.setItem(key, id);
    }
    return id;
  } catch {
    return `${Date.now().toString(36)}`;
  }
}

/**
 * Create a new live stream record and notify subscribers.
 */
export async function createLiveStream(params: {
  creatorId: string;
  creatorName: string;
  creatorHandle?: string;
  creatorAvatar?: string;
  title: string;
  description?: string;
  category?: string;
  accessType?: "public" | "subscribers_only" | "ticketed";
  ticketPrice?: number;
}): Promise<LiveStream> {
  const streamId = `live-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const startedAt = new Date().toISOString();

  // Close any stale open streams owned by this creator first
  try {
    await supabase
      .from("live_streams")
      .update({ status: "ended", ended_at: startedAt })
      .eq("creator_id", params.creatorId)
      .eq("status", "live");
  } catch {}

  const { data, error } = await supabase
    .from("live_streams")
    .insert({
      id: streamId,
      creator_id: params.creatorId,
      room_name: streamId,
      title: params.title.trim() || "Live Stream",
      description: params.description || "",
      category: params.category || "Live",
      status: "live",
      access_type: params.accessType || "public",
      ticket_price: params.ticketPrice || 0,
      viewer_count: 1,
      started_at: startedAt,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(
      error?.message || "Failed to create live stream record. Run create_live_streams_tables.sql in Supabase first."
    );
  }

  const stream: LiveStream = {
    ...mapStreamRow(data, {
      uid: params.creatorId,
      name: params.creatorName,
      username: params.creatorHandle?.replace(/^@/, ""),
      avatar: params.creatorAvatar,
    }),
  };

  window.dispatchEvent(new CustomEvent("live_streams_updated"));

  notifySubscribersOfLiveStream(
    params.creatorId,
    params.creatorName,
    params.creatorAvatar,
    stream
  ).catch((err) => {
    console.warn("Live stream notification warning:", err);
  });

  return stream;
}

/**
 * Mark a live stream as ended.
 */
export async function endLiveStream(streamId: string): Promise<void> {
  const { error } = await supabase
    .from("live_streams")
    .update({ status: "ended", ended_at: new Date().toISOString() })
    .eq("id", streamId);

  if (error) {
    console.warn("Failed to mark live stream ended:", error.message);
  }

  window.dispatchEvent(new CustomEvent("live_streams_updated"));
}

/**
 * Update active viewer count for a stream (host-owned row).
 */
export async function updateLiveViewerCount(streamId: string, viewerCount: number): Promise<void> {
  try {
    await supabase
      .from("live_streams")
      .update({ viewer_count: Math.max(1, viewerCount) })
      .eq("id", streamId);
  } catch {}
}

/**
 * Fetch all currently live broadcasts from Supabase enriched with creator profiles.
 */
export async function getActiveLiveStreams(): Promise<LiveStream[]> {
  try {
    const { data: rows, error } = await supabase
      .from("live_streams")
      .select("*")
      .eq("status", "live")
      .order("started_at", { ascending: false });

    if (error || !rows || rows.length === 0) return [];

    const creatorMap = await fetchCreatorMap(rows.map((r: any) => r.creator_id));
    return rows.map((row: any) => mapStreamRow(row, creatorMap.get(row.creator_id)));
  } catch (err) {
    console.warn("Failed to load active live streams:", err);
    return [];
  }
}

/**
 * Fetch the active stream for a given creator if one exists.
 */
export async function getActiveStreamForCreator(creatorId: string): Promise<LiveStream | null> {
  if (!creatorId) return null;
  try {
    const { data, error } = await supabase
      .from("live_streams")
      .select("*")
      .eq("creator_id", creatorId)
      .eq("status", "live")
      .order("started_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !data) return null;
    const creatorMap = await fetchCreatorMap([data.creator_id]);
    return mapStreamRow(data, creatorMap.get(data.creator_id));
  } catch {
    return null;
  }
}

/**
 * Fetch a single live stream by ID.
 */
export async function getLiveStream(streamId: string): Promise<LiveStream | null> {
  if (!streamId) return null;
  try {
    const { data, error } = await supabase
      .from("live_streams")
      .select("*")
      .eq("id", streamId)
      .maybeSingle();

    if (error || !data) return null;
    const creatorMap = await fetchCreatorMap([data.creator_id]);
    return mapStreamRow(data, creatorMap.get(data.creator_id));
  } catch {
    return null;
  }
}

/**
 * Requests a signed LiveKit room token from the backend API.
 */
export async function requestLiveToken(
  streamId: string,
  role: "host" | "viewer",
  displayName?: string
): Promise<LiveTokenResponse> {
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData?.session?.access_token;

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const res = await fetch("/api/live/token", {
    method: "POST",
    headers,
    body: JSON.stringify({
      streamId,
      role,
      displayName,
      guestId: getGuestId(),
    }),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.token || !payload?.serverUrl) {
    throw new LiveTokenError(
      payload?.error || "Unable to connect to live stream server",
      res.status || 500
    );
  }

  return {
    token: payload.token,
    serverUrl: payload.serverUrl,
    roomName: payload.roomName,
    identity: payload.identity,
    canPublish: Boolean(payload.canPublish),
  };
}

/**
 * Fetch recent chat messages for a stream from Supabase.
 */
export async function getStreamMessages(streamId: string): Promise<LiveMessage[]> {
  if (!streamId) return [];
  try {
    const { data, error } = await supabase
      .from("live_messages")
      .select("*")
      .eq("stream_id", streamId)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error || !data) return [];
    return data.map(mapMessageRow);
  } catch {
    return [];
  }
}

/**
 * Send a real-time chat message or tip announcement into live_messages.
 */
export async function sendStreamMessage(params: {
  streamId: string;
  userId: string;
  userName: string;
  userAvatar?: string;
  text: string;
  isTip?: boolean;
  tipAmount?: number;
}): Promise<LiveMessage> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    throw new Error("Message cannot be empty");
  }

  if (!params.isTip) {
    const validation = validateChatMessage(trimmed);
    if (!validation.isValid) {
      throw new Error(validation.reason || "Message blocked by chat safety filter");
    }
  }

  const { data, error } = await supabase
    .from("live_messages")
    .insert({
      stream_id: params.streamId,
      user_id: params.userId,
      user_name: params.userName || "Viewer",
      user_avatar: params.userAvatar || null,
      text: trimmed,
      is_tip: Boolean(params.isTip),
      tip_amount: params.tipAmount || 0,
    })
    .select("*")
    .single();

  if (error || !data) {
    throw new Error(error?.message || "Failed to send message");
  }

  return mapMessageRow(data);
}

/**
 * Subscribe to real-time live chat inserts for a stream.
 */
export function subscribeToLiveMessages(
  streamId: string,
  onMessage: (msg: LiveMessage) => void
): () => void {
  const channel = supabase
    .channel(`live_messages:${streamId}`)
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "live_messages",
        filter: `stream_id=eq.${streamId}`,
      },
      (payload) => {
        if (payload.new) {
          onMessage(mapMessageRow(payload.new));
        }
      }
    )
    .subscribe();

  return () => {
    supabase.removeChannel(channel);
  };
}
