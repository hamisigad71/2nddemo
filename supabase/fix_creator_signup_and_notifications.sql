-- =========================================================================
-- MASTER FIX: Creator Signup Persistence + New Creator Notification Cleanup
-- Run this script once in your Supabase Dashboard -> SQL Editor
-- =========================================================================

-- 1. Ensure required profile & KYC columns exist on public.users and public.creator_profiles
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS cover_image TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS gender_description TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS national_id_number TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS kyc_id_url TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS kyc_selfie_url TEXT;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS kyc_status TEXT DEFAULT 'unverified';
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;

ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS avatar TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS cover_image TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS gender TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS gender_description TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS dob DATE;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS legal_name TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS national_id_number TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS kyc_id_url TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS kyc_selfie_url TEXT;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS kyc_status TEXT DEFAULT 'unverified';
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.creator_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();

-- 2. Server-side Auth signup trigger: persist full user + creator profile even before OTP / email confirmation
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  meta JSONB := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_role TEXT := COALESCE(NULLIF(btrim(meta->>'role'), ''), 'subscriber');
  v_name TEXT := COALESCE(
    NULLIF(btrim(meta->>'username'), ''),
    NULLIF(btrim(meta->>'name'), ''),
    NULLIF(btrim(meta->>'full_name'), ''),
    NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
    'User'
  );
  v_avatar TEXT := COALESCE(
    NULLIF(btrim(meta->>'avatar'), ''),
    NULLIF(btrim(meta->>'avatar_url'), ''),
    NULLIF(btrim(meta->>'picture'), '')
  );
  v_cover TEXT := NULLIF(btrim(meta->>'cover_image'), '');
  v_phone TEXT := NULLIF(btrim(meta->>'phone'), '');
  v_gender TEXT := NULLIF(btrim(meta->>'gender'), '');
  v_gender_desc TEXT := NULLIF(btrim(meta->>'gender_description'), '');
  v_legal_name TEXT := NULLIF(btrim(meta->>'legal_name'), '');
  v_national_id TEXT := NULLIF(btrim(meta->>'national_id_number'), '');
  v_kyc_id TEXT := NULLIF(btrim(meta->>'kyc_id_url'), '');
  v_kyc_selfie TEXT := NULLIF(btrim(meta->>'kyc_selfie_url'), '');
  v_kyc_status TEXT := CASE
    WHEN COALESCE(meta->>'kyc_status', '') IN ('unverified', 'pending', 'verified', 'rejected')
      THEN meta->>'kyc_status'
    WHEN v_role IN ('creator', 'pending_creator') AND v_kyc_id IS NOT NULL AND v_kyc_selfie IS NOT NULL
      THEN 'pending'
    ELSE 'unverified'
  END;
  v_dob DATE := CASE
    WHEN meta->>'dob' ~ '^\d{4}-\d{2}-\d{2}$'
     AND to_char(to_date(meta->>'dob', 'YYYY-MM-DD'), 'YYYY-MM-DD') = meta->>'dob'
      THEN to_date(meta->>'dob', 'YYYY-MM-DD')::date
    ELSE NULL
  END;
  v_existing_uid TEXT;
  v_profile_uid UUID;
BEGIN
  SELECT uid INTO v_existing_uid
  FROM public.users
  WHERE uid = NEW.id::text
     OR (NEW.email IS NOT NULL AND lower(email) = lower(NEW.email))
  LIMIT 1;

  IF v_existing_uid IS NULL THEN
    INSERT INTO public.users (
      uid, name, email, avatar, avatar_url, cover_image, phone, role,
      gender, gender_description, dob,
      legal_name, national_id_number, kyc_id_url, kyc_selfie_url, kyc_status, status
    )
    VALUES (
      NEW.id::text, v_name, NEW.email, v_avatar, v_avatar, v_cover, v_phone, v_role,
      v_gender, v_gender_desc, v_dob,
      v_legal_name, v_national_id, v_kyc_id, v_kyc_selfie, v_kyc_status, 'active'
    );
    v_existing_uid := NEW.id::text;
  ELSE
    -- Repair existing row if name/avatar/cover/creator metadata were missing
    UPDATE public.users
    SET
      name = CASE WHEN lower(btrim(COALESCE(name, ''))) IN ('', 'user', 'creator', 'new creator') THEN v_name ELSE name END,
      avatar = COALESCE(NULLIF(avatar, ''), v_avatar),
      avatar_url = COALESCE(NULLIF(avatar_url, ''), v_avatar),
      cover_image = COALESCE(NULLIF(cover_image, ''), v_cover),
      phone = COALESCE(NULLIF(phone, ''), v_phone),
      gender = COALESCE(NULLIF(gender, ''), v_gender),
      gender_description = COALESCE(NULLIF(gender_description, ''), v_gender_desc),
      dob = COALESCE(dob, v_dob),
      legal_name = COALESCE(NULLIF(legal_name, ''), v_legal_name),
      national_id_number = COALESCE(NULLIF(national_id_number, ''), v_national_id),
      kyc_id_url = COALESCE(NULLIF(kyc_id_url, ''), v_kyc_id),
      kyc_selfie_url = COALESCE(NULLIF(kyc_selfie_url, ''), v_kyc_selfie)
    WHERE uid = v_existing_uid;
  END IF;

  IF v_role IN ('creator', 'pending_creator') THEN
    v_profile_uid := CASE
      WHEN v_existing_uid ~* '^[0-9a-f-]{36}$'
       AND EXISTS (SELECT 1 FROM auth.users au WHERE au.id = v_existing_uid::uuid)
        THEN v_existing_uid::uuid
      ELSE NEW.id
    END;

    BEGIN
      INSERT INTO public.creator_profiles (
        user_id, display_name, avatar, avatar_url, cover_image,
        gender, gender_description, dob,
        legal_name, national_id_number, kyc_id_url, kyc_selfie_url, kyc_status, is_active
      )
      VALUES (
        v_profile_uid, v_name, v_avatar, v_avatar, v_cover,
        v_gender, v_gender_desc, v_dob,
        v_legal_name, v_national_id, v_kyc_id, v_kyc_selfie, v_kyc_status, true
      )
      ON CONFLICT (user_id) DO UPDATE SET
        display_name = COALESCE(NULLIF(creator_profiles.display_name, ''), EXCLUDED.display_name),
        avatar = COALESCE(NULLIF(creator_profiles.avatar, ''), EXCLUDED.avatar),
        avatar_url = COALESCE(NULLIF(creator_profiles.avatar_url, ''), EXCLUDED.avatar_url),
        cover_image = COALESCE(NULLIF(creator_profiles.cover_image, ''), EXCLUDED.cover_image),
        gender = COALESCE(NULLIF(creator_profiles.gender, ''), EXCLUDED.gender),
        gender_description = COALESCE(NULLIF(creator_profiles.gender_description, ''), EXCLUDED.gender_description),
        dob = COALESCE(creator_profiles.dob, EXCLUDED.dob),
        legal_name = COALESCE(NULLIF(creator_profiles.legal_name, ''), EXCLUDED.legal_name),
        national_id_number = COALESCE(NULLIF(creator_profiles.national_id_number, ''), EXCLUDED.national_id_number),
        kyc_id_url = COALESCE(NULLIF(creator_profiles.kyc_id_url, ''), EXCLUDED.kyc_id_url),
        kyc_selfie_url = COALESCE(NULLIF(creator_profiles.kyc_selfie_url, ''), EXCLUDED.kyc_selfie_url),
        is_active = true,
        updated_at = NOW();
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'creator_profiles upsert failed for %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'handle_new_auth_user failed for %: %', NEW.id, SQLERRM;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_auth_user();

-- 3. Fix creator-joined notification trigger:
--    Never emit "New Creator Joined: New Creator!" and never insert duplicate rows.
CREATE OR REPLACE FUNCTION public.notify_on_new_creator_joined()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  creator_id TEXT;
  profile_display_name TEXT;
  profile_avatar TEXT;
  creator_name TEXT;
  creator_avatar TEXT;
  creator_time TIMESTAMPTZ;
BEGIN
  IF NEW.role = 'creator' AND (TG_OP = 'INSERT' OR OLD.role IS DISTINCT FROM 'creator') THEN
    creator_id := NEW.uid;
    creator_time := COALESCE(NEW.created_at, NOW());

    SELECT
      NULLIF(btrim(cp.display_name), ''),
      COALESCE(NULLIF(btrim(cp.avatar_url), ''), NULLIF(btrim(cp.avatar), ''))
    INTO profile_display_name, profile_avatar
    FROM public.creator_profiles cp
    WHERE cp.user_id::text = creator_id
    LIMIT 1;

    creator_name := COALESCE(
      NULLIF(btrim(NEW.name), ''),
      profile_display_name,
      NULLIF(btrim(split_part(COALESCE(NEW.email, ''), '@', 1)), '')
    );

    IF creator_name IS NULL
       OR lower(btrim(creator_name)) IN ('', 'new creator', 'creator', 'vip creator', 'verified creator', 'user', 'creator applicant')
    THEN
      RETURN NEW;
    END IF;

    creator_avatar := COALESCE(NULLIF(btrim(NEW.avatar), ''), NULLIF(btrim(NEW.avatar_url), ''), profile_avatar);

    -- Notify Platform Admins once within 24h
    IF NOT EXISTS (
      SELECT 1 FROM public.notifications
      WHERE user_id = 'admin'
        AND link = '/admin/creators'
        AND message ILIKE '%' || creator_name || '%'
        AND created_at > NOW() - INTERVAL '24 hours'
    ) THEN
      INSERT INTO public.notifications (
        user_id, title, message, type, link, avatar, badge, action_label, action_url, is_read, created_at
      ) VALUES (
        'admin',
        'New Creator Joined Platform! 🎉',
        creator_name || ' just registered on The Gents DollHouse. Review their creator account and compliance status.',
        'creator',
        '/admin/creators',
        creator_avatar,
        'New Creator',
        'Manage Creators',
        '/admin/creators',
        false,
        creator_time
      );
    END IF;

    -- Notify active subscribers/fans once per creator link
    INSERT INTO public.notifications (
      user_id, title, message, type, link, avatar, badge, action_label, action_url, is_read, created_at
    )
    SELECT
      u.uid,
      'New Creator Joined: ' || creator_name || '! ✨',
      creator_name || ' has just joined The Gents DollHouse. Discover their profile, explore exclusive media, and subscribe!',
      'creator',
      '/creator/' || creator_id,
      creator_avatar,
      'New Creator',
      'View Profile',
      '/creator/' || creator_id,
      false,
      creator_time
    FROM public.users u
    WHERE u.uid != creator_id
      AND (u.role IN ('subscriber', 'fan', 'user') OR u.role IS NULL)
      AND NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = u.uid
          AND n.link = '/creator/' || creator_id
      );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_new_creator ON public.users;
CREATE TRIGGER trg_notify_new_creator
  AFTER INSERT OR UPDATE OF role ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_new_creator_joined();

-- 4. LIVE RECOVERY: Recover any Auth signups missing from public.users
INSERT INTO public.users (
  uid, name, email, avatar, avatar_url, cover_image, phone, role,
  gender, gender_description, dob,
  legal_name, national_id_number, kyc_id_url, kyc_selfie_url, kyc_status, status, created_at
)
SELECT
  au.id::text,
  COALESCE(
    NULLIF(btrim(au.raw_user_meta_data->>'username'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'name'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'full_name'), ''),
    split_part(COALESCE(au.email, ''), '@', 1),
    'User'
  ),
  au.email,
  COALESCE(
    NULLIF(btrim(au.raw_user_meta_data->>'avatar'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'picture'), '')
  ),
  COALESCE(
    NULLIF(btrim(au.raw_user_meta_data->>'avatar'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'picture'), '')
  ),
  NULLIF(btrim(au.raw_user_meta_data->>'cover_image'), ''),
  NULLIF(btrim(au.raw_user_meta_data->>'phone'), ''),
  COALESCE(NULLIF(btrim(au.raw_user_meta_data->>'role'), ''), 'subscriber'),
  NULLIF(btrim(au.raw_user_meta_data->>'gender'), ''),
  NULLIF(btrim(au.raw_user_meta_data->>'gender_description'), ''),
  CASE
    WHEN au.raw_user_meta_data->>'dob' ~ '^\d{4}-\d{2}-\d{2}$'
     AND to_char(to_date(au.raw_user_meta_data->>'dob', 'YYYY-MM-DD'), 'YYYY-MM-DD') = au.raw_user_meta_data->>'dob'
      THEN to_date(au.raw_user_meta_data->>'dob', 'YYYY-MM-DD')::date
    ELSE NULL
  END,
  NULLIF(btrim(au.raw_user_meta_data->>'legal_name'), ''),
  NULLIF(btrim(au.raw_user_meta_data->>'national_id_number'), ''),
  NULLIF(btrim(au.raw_user_meta_data->>'kyc_id_url'), ''),
  NULLIF(btrim(au.raw_user_meta_data->>'kyc_selfie_url'), ''),
  CASE
    WHEN COALESCE(au.raw_user_meta_data->>'kyc_status', '') IN ('unverified', 'pending', 'verified', 'rejected')
      THEN au.raw_user_meta_data->>'kyc_status'
    ELSE 'unverified'
  END,
  'active',
  au.created_at
FROM auth.users au
WHERE NOT EXISTS (SELECT 1 FROM public.users pu WHERE pu.uid = au.id::text)
  AND (au.email IS NULL OR NOT EXISTS (SELECT 1 FROM public.users pu WHERE lower(pu.email) = lower(au.email)))
ON CONFLICT DO NOTHING;

-- 5. LIVE RECOVERY: Repair blank or placeholder names on public.users from auth.users metadata / email
UPDATE public.users pu
SET
  name = COALESCE(
    NULLIF(btrim(au.raw_user_meta_data->>'username'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'name'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(split_part(COALESCE(pu.email, au.email, ''), '@', 1)), ''),
    pu.name
  ),
  avatar = COALESCE(
    NULLIF(btrim(pu.avatar), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'picture'), '')
  ),
  avatar_url = COALESCE(
    NULLIF(btrim(pu.avatar_url), ''),
    NULLIF(btrim(pu.avatar), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'avatar_url'), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'picture'), '')
  ),
  cover_image = COALESCE(
    NULLIF(btrim(pu.cover_image), ''),
    NULLIF(btrim(au.raw_user_meta_data->>'cover_image'), '')
  )
FROM auth.users au
WHERE (pu.uid = au.id::text OR (pu.email IS NOT NULL AND lower(pu.email) = lower(au.email)))
  AND (
    pu.name IS NULL
    OR lower(btrim(pu.name)) IN ('', 'new creator', 'creator', 'vip creator', 'verified creator', 'user')
    OR NULLIF(btrim(pu.avatar), '') IS NULL
    OR NULLIF(btrim(pu.avatar_url), '') IS NULL
    OR NULLIF(btrim(pu.cover_image), '') IS NULL
  );

-- 6. LIVE RECOVERY: Backfill missing/incomplete creator_profiles for all creators linked to auth.users
INSERT INTO public.creator_profiles (
  user_id, display_name, avatar, avatar_url, cover_image,
  gender, gender_description, dob,
  legal_name, national_id_number, kyc_id_url, kyc_selfie_url, kyc_status, is_verified, is_active, created_at, updated_at
)
SELECT DISTINCT ON (au.id)
  au.id,
  NULLIF(btrim(u.name), ''),
  NULLIF(btrim(u.avatar), ''),
  NULLIF(btrim(COALESCE(u.avatar_url, u.avatar)), ''),
  NULLIF(btrim(u.cover_image), ''),
  u.gender,
  u.gender_description,
  u.dob,
  u.legal_name,
  u.national_id_number,
  u.kyc_id_url,
  u.kyc_selfie_url,
  COALESCE(NULLIF(u.kyc_status, ''), 'unverified'),
  COALESCE(u.is_verified, false),
  true,
  COALESCE(u.created_at, NOW()),
  NOW()
FROM public.users u
INNER JOIN auth.users au ON au.id::text = u.uid::text
WHERE u.role IN ('creator', 'pending_creator')
ORDER BY au.id, u.created_at DESC NULLS LAST
ON CONFLICT (user_id) DO UPDATE SET
  display_name = COALESCE(NULLIF(btrim(creator_profiles.display_name), ''), EXCLUDED.display_name),
  avatar = COALESCE(NULLIF(btrim(creator_profiles.avatar), ''), EXCLUDED.avatar),
  avatar_url = COALESCE(NULLIF(btrim(creator_profiles.avatar_url), ''), EXCLUDED.avatar_url),
  cover_image = COALESCE(NULLIF(btrim(creator_profiles.cover_image), ''), EXCLUDED.cover_image),
  is_active = true,
  updated_at = NOW();

-- 7. CLEANUP: Delete nameless / placeholder "New Creator" notification spam
DELETE FROM public.notifications
WHERE title ~* '^New Creator Joined:\s*(new creator|creator|vip creator|verified creator|user|creator applicant)\b'
   OR message ~* '^(new creator|creator|vip creator|verified creator)\s+has just joined\b';

-- 8. CLEANUP: Deduplicate repeated "New Creator Joined" notifications (keeps the copy with avatar / latest timestamp)
WITH ranked_notifs AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY user_id, COALESCE(NULLIF(btrim(link), ''), lower(btrim(title)))
      ORDER BY (avatar IS NOT NULL AND btrim(avatar) <> '') DESC, created_at DESC, id
    ) AS rn
  FROM public.notifications
  WHERE badge = 'New Creator'
     OR title LIKE 'New Creator Joined%'
)
DELETE FROM public.notifications
WHERE id IN (SELECT id FROM ranked_notifs WHERE rn > 1);

-- 9. VERIFY: Inspect recovered creators & clean notifications
SELECT
  u.uid,
  u.name,
  u.email,
  u.role,
  u.kyc_status,
  (au.id IS NOT NULL) AS in_auth_users,
  (cp.user_id IS NOT NULL) AS has_creator_profile,
  u.created_at
FROM public.users u
LEFT JOIN auth.users au ON au.id::text = u.uid::text
LEFT JOIN public.creator_profiles cp ON cp.user_id::text = u.uid::text
WHERE u.role IN ('creator', 'pending_creator')
ORDER BY u.created_at DESC
LIMIT 20;

SELECT title, COUNT(*) AS rows_remaining, MAX(created_at) AS latest_at
FROM public.notifications
WHERE badge = 'New Creator' OR title LIKE 'New Creator Joined%'
GROUP BY title
ORDER BY latest_at DESC
LIMIT 20;
