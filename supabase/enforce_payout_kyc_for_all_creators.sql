-- Enforce KYC verification, documents, and >= 5 distinct real paid subscribers before withdrawal for ALL creators
-- Disallows payout/withdrawal transaction insert or update if KYC is unapproved or paid subscribers < 5.

CREATE OR REPLACE FUNCTION public.require_selected_creator_payout_documents()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  creator_uid text;
  id_path text;
  selfie_path text;
  user_kyc_status text;
  user_is_verified boolean;
  paid_subscriber_count int;
BEGIN
  IF NEW.type NOT IN ('payout', 'withdrawal')
     OR NEW.status NOT IN ('pending', 'pending_withdrawal')
  THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.gross_amount, 0) < 1000 THEN
    RAISE EXCEPTION 'The minimum withdrawal amount is KES 1,000';
  END IF;

  creator_uid := COALESCE(NEW.to_creator_id::text, NEW.from_user_id::text);

  SELECT kyc_status, is_verified, kyc_id_url, kyc_selfie_url
  INTO user_kyc_status, user_is_verified, id_path, selfie_path
  FROM public.users
  WHERE uid::text = creator_uid;

  -- Strictly disallow payout/withdrawal requests from unverified creator accounts
  IF COALESCE(user_is_verified, false) = false AND COALESCE(user_kyc_status, '') <> 'verified' THEN
    IF id_path IS NULL OR selfie_path IS NULL THEN
      RAISE EXCEPTION 'Identity verification required: upload your National ID and selfie with ID before requesting a withdrawal';
    ELSE
      RAISE EXCEPTION 'Your KYC verification must be approved by an administrator before requesting a withdrawal';
    END IF;
  END IF;

  -- Strictly require at least 5 distinct real subscribers who have completed paid subscriptions
  SELECT COUNT(DISTINCT from_user_id)
  INTO paid_subscriber_count
  FROM public.transactions
  WHERE to_creator_id::text = creator_uid
    AND type = 'subscription'
    AND status = 'completed'
    AND COALESCE(gross_amount, 0) > 0
    AND from_user_id IS NOT NULL
    AND from_user_id::text <> creator_uid;

  IF COALESCE(paid_subscriber_count, 0) < 5 THEN
    RAISE EXCEPTION 'At least 5 real paid subscribers are required before requesting a withdrawal (currently %/5)', COALESCE(paid_subscriber_count, 0);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS require_selected_creator_payout_documents ON public.transactions;
CREATE TRIGGER require_selected_creator_payout_documents
BEFORE INSERT OR UPDATE ON public.transactions
FOR EACH ROW EXECUTE FUNCTION public.require_selected_creator_payout_documents();
