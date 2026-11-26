export interface RawChatMessageRow {
  sender_id?: string | null;
  receiver_id?: string | null;
  creator_id?: string | null;
  content?: string | null;
  is_ppv?: boolean | null;
  created_at?: string | null;
}

/**
 * Extracts unique fan/partner IDs from `public.messages` rows involving a creator,
 * preserving the order of first appearance (callers pass rows ordered newest-first).
 */
export function extractCreatorConversationPartnerIds(
  creatorId: string,
  messages: RawChatMessageRow[] = [],
): string[] {
  if (!creatorId) return [];
  const seen = new Set<string>();
  const partnerIds: string[] = [];

  for (const m of messages || []) {
    const sender = m?.sender_id || "";
    const receiver = m?.receiver_id || "";
    const candidate =
      sender && sender !== creatorId
        ? sender
        : receiver && receiver !== creatorId
          ? receiver
          : "";
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate);
      partnerIds.push(candidate);
    }
  }

  return partnerIds;
}

/**
 * Extracts unique creator/partner IDs from `public.messages` rows involving a subscriber/fan,
 * preserving the order of first appearance (callers pass rows ordered newest-first).
 */
export function extractUserConversationPartnerIds(
  userId: string,
  messages: RawChatMessageRow[] = [],
): string[] {
  if (!userId) return [];
  const seen = new Set<string>();
  const partnerIds: string[] = [];

  for (const m of messages || []) {
    const creator = m?.creator_id || "";
    const sender = m?.sender_id || "";
    const receiver = m?.receiver_id || "";
    const candidate =
      creator && creator !== userId
        ? creator
        : sender && sender !== userId
          ? sender
          : receiver && receiver !== userId
            ? receiver
            : "";
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate);
      partnerIds.push(candidate);
    }
  }

  return partnerIds;
}

/**
 * Sorts conversations so the most recent message always appears at the top.
 */
export function sortConversationsByRecent<
  T extends { lastMessageTime?: string },
>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const ta = a.lastMessageTime ? Date.parse(a.lastMessageTime) : 0;
    const tb = b.lastMessageTime ? Date.parse(b.lastMessageTime) : 0;
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });
}
