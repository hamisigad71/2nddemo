-- ============================================================================
-- PLATFORM-WIDE CLEANUP: Duplicate Payment Bursts & All Creator Payout Balances
-- Run once in Supabase Dashboard -> SQL Editor
--
-- What this fixes:
--   1. Removes all rapid (<60s) duplicate transaction bursts across ALL creators
--      (e.g. beunice_kamau 3x KES 1,500 in 3s; dolly 6x KES 500 in 4s).
--   2. Removes duplicate subscription rows from rapid checkout bursts and
--      recalculates every creator's real active subscriber count.
--   3. Removes duplicate payment notifications from those bursts.
--   4. Installs BOTH a unique reference index AND a Postgres BEFORE INSERT trigger
--      so duplicate credits can never happen again even from old cached browsers.
--   5. Prints a clean report of ALL creators currently eligible to withdraw (>= KES 1,000).
-- ============================================================================

-- 1. Delete all rapid (<60s) duplicate completed transaction bursts across ALL creators
--    (keeps strictly the earliest 1 row per burst)
WITH ordered_txs AS (
  SELECT
    id,
    created_at,
    LAG(created_at) OVER (
      PARTITION BY from_user_id, to_creator_id, type, gross_amount
      ORDER BY created_at ASC, id ASC
    ) AS prev_created_at
  FROM public.transactions
  WHERE type IN ('subscription', 'ppv', 'tip')
    AND status = 'completed'
    AND from_user_id IS NOT NULL
    AND to_creator_id IS NOT NULL
)
DELETE FROM public.transactions
WHERE id IN (
  SELECT id
  FROM ordered_txs
  WHERE prev_created_at IS NOT NULL
    AND (created_at - prev_created_at) <= INTERVAL '60 seconds'
);

-- 2. Delete rapid (<60s) duplicate active subscriptions for the same fan -> creator
WITH ordered_subs AS (
  SELECT
    id,
    created_at,
    LAG(created_at) OVER (
      PARTITION BY fan_id, creator_id, status
      ORDER BY created_at ASC, id ASC
    ) AS prev_created_at
  FROM public.subscriptions
  WHERE status = 'active'
)
DELETE FROM public.subscriptions
WHERE id IN (
  SELECT id
  FROM ordered_subs
  WHERE prev_created_at IS NOT NULL
    AND (created_at - prev_created_at) <= INTERVAL '60 seconds'
);

-- 3. Remove duplicate payment notifications created within 60 seconds
WITH ordered_notifs AS (
  SELECT
    id,
    created_at,
    LAG(created_at) OVER (
      PARTITION BY user_id, title, message
      ORDER BY created_at ASC, id ASC
    ) AS prev_created_at
  FROM public.notifications
  WHERE type IN ('subscription', 'ppv', 'tip')
)
DELETE FROM public.notifications
WHERE id IN (
  SELECT id
  FROM ordered_notifs
  WHERE prev_created_at IS NOT NULL
    AND (created_at - prev_created_at) <= INTERVAL '60 seconds'
);

-- 4. Recalculate real active subscriber count for ALL creators
UPDATE public.creator_profiles cp
SET
  total_subscribers = COALESCE((
    SELECT COUNT(DISTINCT s.fan_id)
    FROM public.subscriptions s
    WHERE s.creator_id::text = cp.user_id::text
      AND s.status = 'active'
  ), 0),
  updated_at = NOW();

-- 5. Database-level idempotency guards (blocks duplicates even from unrefreshed tabs)
CREATE UNIQUE INDEX IF NOT EXISTS uq_transactions_dedupe_reference
ON public.transactions (type, from_user_id, to_creator_id, reference_id)
WHERE reference_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.prevent_duplicate_payment_burst()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.type IN ('subscription', 'ppv', 'tip')
     AND NEW.status = 'completed'
     AND NEW.from_user_id IS NOT NULL
     AND NEW.to_creator_id IS NOT NULL
  THEN
    -- Block identical reference_id retries
    IF NEW.reference_id IS NOT NULL AND btrim(NEW.reference_id) <> '' AND EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.type = NEW.type
        AND t.from_user_id = NEW.from_user_id
        AND t.to_creator_id = NEW.to_creator_id
        AND t.reference_id = NEW.reference_id
    ) THEN
      RETURN NULL;
    END IF;

    -- Block rapid (<60s) identical poll/click bursts even when reference_id is NULL
    IF EXISTS (
      SELECT 1
      FROM public.transactions t
      WHERE t.type = NEW.type
        AND t.from_user_id = NEW.from_user_id
        AND t.to_creator_id = NEW.to_creator_id
        AND t.gross_amount = NEW.gross_amount
        AND t.status = 'completed'
        AND t.created_at >= COALESCE(NEW.created_at, NOW()) - INTERVAL '60 seconds'
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_duplicate_payment_burst ON public.transactions;
CREATE TRIGGER trg_prevent_duplicate_payment_burst
  BEFORE INSERT ON public.transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_duplicate_payment_burst();

-- 6. VERIFY: All creators eligible to withdraw (>= KES 1,000) after cleanup
WITH creator_ledger AS (
  SELECT
    t.to_creator_id AS creator_id,
    COALESCE(SUM(CASE WHEN t.type NOT IN ('payout', 'withdrawal') AND t.status = 'completed' THEN t.gross_amount ELSE 0 END), 0) AS total_gross_earned,
    COALESCE(SUM(CASE WHEN t.type NOT IN ('payout', 'withdrawal') AND t.status = 'completed' THEN t.net_amount ELSE 0 END), 0) AS total_net_earned,
    COALESCE(SUM(CASE WHEN t.type IN ('payout', 'withdrawal') AND t.status IN ('completed', 'approved') THEN COALESCE(t.net_amount, t.gross_amount, 0) ELSE 0 END), 0) AS total_withdrawn,
    COALESCE(SUM(CASE WHEN t.type IN ('payout', 'withdrawal') AND t.status IN ('pending', 'pending_withdrawal') THEN COALESCE(t.net_amount, t.gross_amount, 0) ELSE 0 END), 0) AS pending_withdrawal
  FROM public.transactions t
  WHERE t.to_creator_id IS NOT NULL
  GROUP BY t.to_creator_id
)
SELECT
  u.uid,
  u.name AS creator_name,
  u.email,
  u.kyc_status,
  cl.total_gross_earned,
  cl.total_net_earned,
  cl.total_withdrawn,
  cl.pending_withdrawal,
  GREATEST(0, cl.total_net_earned - cl.pending_withdrawal - cl.total_withdrawn) AS available_balance,
  (GREATEST(0, cl.total_net_earned - cl.pending_withdrawal - cl.total_withdrawn) >= 1000) AS can_withdraw_now
FROM creator_ledger cl
LEFT JOIN public.users u ON u.uid::text = cl.creator_id::text
ORDER BY available_balance DESC, cl.total_net_earned DESC;
