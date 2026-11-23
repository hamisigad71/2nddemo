export interface RawAdminApplicationRecord {
  id: string;
  uid: string;
  name: string;
  email?: string;
  phone?: string;
  legalName: string;
  nationalId: string;
  dob: string;
  avatar?: string;
  coverImage?: string;
  bio: string;
  role: string;
  status: string;
  kycStatus: "pending" | "none" | "verified" | "rejected";
  idDocUrl: string | null;
  selfieUrl: string | null;
  createdAt: string;
  category: string;
  isVip: boolean;
}

/**
 * Merges pending/rejected/doc-bearing KYC rows from BOTH `public.users` and
 * `public.creator_profiles` so an applicant is never dropped even if their
 * submission only updated one table or their `users` row was missing.
 */
export function mergeAdminApplicationRecords(
  users: any[] = [],
  profiles: any[] = [],
): Map<string, RawAdminApplicationRecord> {
  const userMap = new Map<string, any>();
  const profileMap = new Map<string, any>();
  const orderedUids: string[] = [];
  const seenUids = new Set<string>();

  for (const u of users || []) {
    const uid = u?.uid || u?.id;
    if (!uid) continue;
    userMap.set(uid, u);
    if (!seenUids.has(uid)) {
      seenUids.add(uid);
      orderedUids.push(uid);
    }
  }

  for (const p of profiles || []) {
    const uid = p?.user_id;
    if (!uid) continue;
    profileMap.set(uid, p);
    if (!seenUids.has(uid)) {
      seenUids.add(uid);
      orderedUids.push(uid);
    }
  }

  const applicationMap = new Map<string, RawAdminApplicationRecord>();

  for (const uid of orderedUids) {
    const u = userMap.get(uid);
    const p = profileMap.get(uid);

    const userStatus = typeof u?.kyc_status === "string" ? u.kyc_status.toLowerCase() : "";
    const profileStatus = typeof p?.kyc_status === "string" ? p.kyc_status.toLowerCase() : "";

    const isVerified = userStatus === "verified" || profileStatus === "verified";
    if (isVerified) continue;

    const effectiveStatus: "pending" | "none" | "rejected" =
      userStatus === "pending" || profileStatus === "pending"
        ? "pending"
        : userStatus === "rejected" || profileStatus === "rejected"
          ? "rejected"
          : "none";

    const isPendingRole = u?.role === "pending_creator";
    const idDocUrl = u?.kyc_id_url || p?.kyc_id_url || null;
    const selfieUrl = u?.kyc_selfie_url || p?.kyc_selfie_url || null;
    const hasIdOrSelfie = Boolean(idDocUrl || selfieUrl);

    if (
      effectiveStatus === "pending" ||
      effectiveStatus === "rejected" ||
      isPendingRole ||
      hasIdOrSelfie
    ) {
      applicationMap.set(uid, {
        id: uid,
        uid,
        name: u?.name || p?.display_name || "Creator Applicant",
        email: u?.email,
        phone: u?.phone,
        legalName: u?.legal_name || p?.legal_name || "",
        nationalId: u?.national_id_number || p?.national_id_number || p?.national_id || "",
        dob: u?.dob || p?.dob || "",
        avatar: u?.avatar || u?.avatar_url || p?.avatar_url || p?.avatar,
        coverImage: u?.cover_image || p?.cover_image || p?.cover_url,
        bio: u?.bio || p?.bio || "",
        role: u?.role || "pending_creator",
        status: u?.status || "pending",
        kycStatus: effectiveStatus,
        idDocUrl,
        selfieUrl,
        createdAt: u?.created_at || p?.updated_at || p?.created_at || new Date().toISOString(),
        category: p?.category || p?.niche || "Digital Creator",
        isVip: Boolean(p?.is_featured || p?.niche === "VIP Creator"),
      });
    }
  }

  return applicationMap;
}
