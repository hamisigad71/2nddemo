-- ============================================================================
-- Live Streaming Tables (LiveKit WebRTC + Supabase Realtime Chat)
-- Run once in Supabase SQL Editor.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.live_streams (
  id TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL,
  room_name TEXT,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  category TEXT DEFAULT 'Live',
  status TEXT NOT NULL DEFAULT 'live' CHECK (status IN ('live', 'ended')),
  access_type TEXT NOT NULL DEFAULT 'public' CHECK (access_type IN ('public', 'subscribers_only')),
  ticket_price NUMERIC DEFAULT 0,
  viewer_count INTEGER DEFAULT 1,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_live_streams_status_started
  ON public.live_streams (status, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_live_streams_creator_status
  ON public.live_streams (creator_id, status);

CREATE TABLE IF NOT EXISTS public.live_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  stream_id TEXT NOT NULL REFERENCES public.live_streams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL DEFAULT 'Viewer',
  user_avatar TEXT,
  text TEXT NOT NULL,
  is_tip BOOLEAN NOT NULL DEFAULT FALSE,
  tip_amount NUMERIC DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_live_messages_stream_created
  ON public.live_messages (stream_id, created_at ASC);

ALTER TABLE public.live_streams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.live_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "live_streams_select_all" ON public.live_streams;
CREATE POLICY "live_streams_select_all"
  ON public.live_streams
  FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "live_streams_insert_creator" ON public.live_streams;
CREATE POLICY "live_streams_insert_creator"
  ON public.live_streams
  FOR INSERT
  WITH CHECK (auth.uid()::text = creator_id);

DROP POLICY IF EXISTS "live_streams_update_creator" ON public.live_streams;
CREATE POLICY "live_streams_update_creator"
  ON public.live_streams
  FOR UPDATE
  USING (auth.uid()::text = creator_id)
  WITH CHECK (auth.uid()::text = creator_id);

DROP POLICY IF EXISTS "live_messages_select_authorized" ON public.live_messages;
CREATE POLICY "live_messages_select_authorized"
  ON public.live_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.live_streams s
      WHERE s.id = stream_id
        AND (
          s.access_type = 'public'
          OR auth.uid()::text = s.creator_id
          OR EXISTS (
            SELECT 1
            FROM public.subscriptions sub
            WHERE sub.creator_id = s.creator_id
              AND sub.fan_id = auth.uid()::text
              AND sub.status = 'active'
          )
        )
    )
  );

DROP POLICY IF EXISTS "live_messages_insert_authenticated" ON public.live_messages;
CREATE POLICY "live_messages_insert_authenticated"
  ON public.live_messages
  FOR INSERT
  WITH CHECK (auth.uid()::text = user_id);

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_streams;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.live_messages;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
