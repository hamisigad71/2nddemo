export interface PaymentIdempotencyInput {
  type: "tip" | "subscription" | "ppv";
  fromUserId: string;
  toCreatorId: string;
  grossAmount: number;
  referenceId?: string | null;
}

export interface ExistingTransactionCandidate {
  id?: string;
  type?: string;
  from_user_id?: string | null;
  to_creator_id?: string | null;
  gross_amount?: number | null;
  status?: string | null;
  reference_id?: string | null;
  created_at?: string | null;
}

/**
 * Normalizes an optional payment gateway reference string.
 */
export function normalizePaymentReference(
  referenceId?: string | null,
): string | null {
  if (typeof referenceId !== "string") return null;
  const trimmed = referenceId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Builds a deterministic session lock key for a payment so concurrent
 * polling intervals or double-taps cannot credit a creator twice.
 */
export function buildPaymentDedupeKey(input: PaymentIdempotencyInput): string {
  const ref = normalizePaymentReference(input.referenceId);
  if (ref) {
    return `ref:${input.type}:${input.fromUserId}:${input.toCreatorId}:${ref}`;
  }
  return `burst:${input.type}:${input.fromUserId}:${input.toCreatorId}:${Math.round(Number(input.grossAmount) || 0)}`;
}

/**
 * Finds an existing completed transaction matching either the same gateway reference_id
 * or the same (type, fromUserId, toCreatorId, grossAmount) within the dedup window.
 */
export function findDuplicatePaymentTransaction<
  T extends ExistingTransactionCandidate,
>(
  existingRows: T[] = [],
  input: PaymentIdempotencyInput,
  nowMs: number = Date.now(),
  burstWindowMs: number = 60_000,
): T | null {
  const ref = normalizePaymentReference(input.referenceId);

  for (const row of existingRows || []) {
    if (!row) continue;
    const sameParticipants =
      row.type === input.type &&
      row.from_user_id === input.fromUserId &&
      row.to_creator_id === input.toCreatorId;
    if (!sameParticipants) continue;

    if (ref && normalizePaymentReference(row.reference_id) === ref) {
      return row;
    }

    if (
      row.status === "completed" &&
      Number(row.gross_amount || 0) === Number(input.grossAmount || 0) &&
      row.created_at
    ) {
      const createdMs = Date.parse(row.created_at);
      if (Number.isFinite(createdMs) && Math.abs(nowMs - createdMs) <= burstWindowMs) {
        return row;
      }
    }
  }

  return null;
}
