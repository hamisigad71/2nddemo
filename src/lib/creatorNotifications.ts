export const GENERIC_NEW_CREATOR_NAMES = new Set([
  '',
  'new creator',
  'creator',
  'vip creator',
  'verified creator',
  'user',
  'creator applicant',
]);

/**
 * Return true only if a creator name is non-empty and not a generic placeholder.
 */
export const isValidCreatorAnnouncementName = (
  name?: string | null,
): boolean => {
  const normalized = name?.trim().toLowerCase() ?? '';
  return Boolean(normalized) && !GENERIC_NEW_CREATOR_NAMES.has(normalized);
};

/**
 * Pick the first real, non-generic creator display name for public announcements.
 */
export const resolveCreatorAnnouncementName = (
  ...candidates: Array<string | null | undefined>
): string | null => {
  for (const candidate of candidates) {
    if (isValidCreatorAnnouncementName(candidate)) {
      return candidate!.trim();
    }
  }
  return null;
};

/**
 * Detect nameless "New Creator Joined: New Creator!" / placeholder notifications.
 */
export const isGenericNewCreatorNotification = (item: {
  title?: string;
  message?: string;
  badge?: string;
}): boolean => {
  const title = item.title?.trim() ?? '';
  const message = item.message?.trim() ?? '';

  if (
    /^New Creator Joined:\s*(new creator|creator|vip creator|verified creator|user|creator applicant)\b/i.test(
      title,
    )
  ) {
    return true;
  }

  if (
    /^(new creator|creator|vip creator|verified creator)\s+has just joined\b/i.test(
      message,
    )
  ) {
    return true;
  }

  return false;
};

export interface DeduplicatableNotification {
  id?: string;
  title?: string;
  message?: string;
  link?: string;
  action_url?: string;
  badge?: string;
  type?: string;
  avatar?: string | null;
  created_at?: string;
}

const isLegacyMockId = (id?: string): boolean =>
  Boolean(
    id &&
      (id.startsWith('welcome-') ||
        id.startsWith('mock-') ||
        id.startsWith('notif-')),
  );

const parseTimestamp = (value?: string): number => {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
};

const isNewCreatorAnnouncement = (item: DeduplicatableNotification): boolean =>
  item.badge === 'New Creator' ||
  /^New Creator Joined:/i.test(item.title?.trim() ?? '');

const hasAvatar = (item: DeduplicatableNotification): boolean =>
  Boolean(item.avatar && item.avatar.trim().length > 0);

const shouldReplacePreferred = <T extends DeduplicatableNotification>(
  existing: T,
  candidate: T,
): boolean => {
  const existingHasAvatar = hasAvatar(existing);
  const candidateHasAvatar = hasAvatar(candidate);
  if (candidateHasAvatar !== existingHasAvatar) {
    return candidateHasAvatar;
  }
  return parseTimestamp(candidate.created_at) > parseTimestamp(existing.created_at);
};

/**
 * Filter legacy mocks & nameless creator spam, collapse duplicate new-creator
 * spotlights and near-identical notifications, and return sorted newest-first.
 */
export const deduplicateNotifications = <T extends DeduplicatableNotification>(
  items: T[],
): T[] => {
  const byId = new Set<string>();
  const newCreatorIndex = new Map<string, number>();
  const recentSemanticIndex = new Map<string, number[]>();
  const result: Array<T | null> = [];

  for (const item of items) {
    if (!item || isLegacyMockId(item.id) || isGenericNewCreatorNotification(item)) {
      continue;
    }

    if (item.id) {
      if (byId.has(item.id)) continue;
      byId.add(item.id);
    }

    if (isNewCreatorAnnouncement(item)) {
      const semanticTarget = (
        item.link ||
        item.action_url ||
        item.title ||
        ''
      )
        .trim()
        .toLowerCase();
      const creatorKey = `new-creator:${semanticTarget}`;
      const existingIdx = newCreatorIndex.get(creatorKey);

      if (existingIdx !== undefined) {
        const current = result[existingIdx];
        if (current && shouldReplacePreferred(current, item)) {
          result[existingIdx] = item;
        }
        continue;
      }

      newCreatorIndex.set(creatorKey, result.length);
      result.push(item);
      continue;
    }

    const link = (item.link || item.action_url || '').trim().toLowerCase();
    const semanticKey = `${(item.title || '').trim()}|${(item.message || '').trim()}|${link}`;
    const candidateTime = parseTimestamp(item.created_at);
    const matchingIndices = recentSemanticIndex.get(semanticKey) || [];
    let matchedDuplicate = false;

    for (const idx of matchingIndices) {
      const existing = result[idx];
      if (!existing) continue;
      const existingTime = parseTimestamp(existing.created_at);
      if (Math.abs(candidateTime - existingTime) <= 5 * 60 * 1000) {
        if (hasAvatar(item) && !hasAvatar(existing)) {
          result[idx] = item;
        }
        matchedDuplicate = true;
        break;
      }
    }

    if (matchedDuplicate) {
      continue;
    }

    matchingIndices.push(result.length);
    recentSemanticIndex.set(semanticKey, matchingIndices);
    result.push(item);
  }

  return result
    .filter((item): item is T => item !== null)
    .sort((a, b) => parseTimestamp(b.created_at) - parseTimestamp(a.created_at));
};
