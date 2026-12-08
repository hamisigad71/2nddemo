// @ts-expect-error Node.js test types are not configured in this project.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildPaymentDedupeKey,
  findDuplicatePaymentTransaction,
  normalizePaymentReference,
} from "../src/lib/paymentIdempotency";

describe("payment idempotency & duplicate-credit protection", () => {
  it("normalizes blank and whitespace-only references to null", () => {
    assert.equal(normalizePaymentReference(undefined), null);
    assert.equal(normalizePaymentReference("   "), null);
    assert.equal(normalizePaymentReference(" SUB-123 "), "SUB-123");
  });

  it("uses gateway reference when present and falls back to participant+amount key when missing", () => {
    const withRef = buildPaymentDedupeKey({
      type: "subscription",
      fromUserId: "fan-1",
      toCreatorId: "creator-1",
      grossAmount: 2000,
      referenceId: "SUB-999",
    });
    const withoutRef = buildPaymentDedupeKey({
      type: "subscription",
      fromUserId: "fan-1",
      toCreatorId: "creator-1",
      grossAmount: 2000,
    });

    assert.equal(withRef, "ref:subscription:fan-1:creator-1:SUB-999");
    assert.equal(withoutRef, "burst:subscription:fan-1:creator-1:2000");
  });

  it("matches existing transaction by reference_id regardless of elapsed time", () => {
    const now = Date.parse("2026-12-08T00:00:00Z");
    const dup = findDuplicatePaymentTransaction(
      [
        {
          id: "tx-1",
          type: "subscription",
          from_user_id: "fan-1",
          to_creator_id: "creator-1",
          gross_amount: 2000,
          status: "completed",
          reference_id: "PAYHERO-ABC",
          created_at: "2026-11-01T00:00:00Z",
        },
      ],
      {
        type: "subscription",
        fromUserId: "fan-1",
        toCreatorId: "creator-1",
        grossAmount: 2000,
        referenceId: "PAYHERO-ABC",
      },
      now,
    );

    assert.equal(dup?.id, "tx-1");
  });

  it("blocks rapid identical bursts within 60 seconds even when reference_id is null (Richard Kibet / nimo bug)", () => {
    const firstAt = Date.parse("2026-11-25T23:42:31.534Z");
    const secondAt = Date.parse("2026-11-25T23:42:33.142Z");
    const laterLegitAt = Date.parse("2026-11-25T23:45:00.000Z");

    const rows = [
      {
        id: "tx-first",
        type: "subscription",
        from_user_id: "05632be3-a941-4041-a827-987c6dd6d6cc",
        to_creator_id: "51dbc853-ddbd-4b20-9432-2c97f111c64d",
        gross_amount: 2000,
        status: "completed",
        reference_id: null,
        created_at: new Date(firstAt).toISOString(),
      },
    ];

    const blocked = findDuplicatePaymentTransaction(
      rows,
      {
        type: "subscription",
        fromUserId: "05632be3-a941-4041-a827-987c6dd6d6cc",
        toCreatorId: "51dbc853-ddbd-4b20-9432-2c97f111c64d",
        grossAmount: 2000,
      },
      secondAt,
    );
    assert.equal(blocked?.id, "tx-first");

    const allowedLater = findDuplicatePaymentTransaction(
      rows,
      {
        type: "subscription",
        fromUserId: "05632be3-a941-4041-a827-987c6dd6d6cc",
        toCreatorId: "51dbc853-ddbd-4b20-9432-2c97f111c64d",
        grossAmount: 2000,
      },
      laterLegitAt,
    );
    assert.equal(allowedLater, null);
  });
});
