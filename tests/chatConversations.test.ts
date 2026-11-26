// @ts-expect-error Node.js test types are not configured in this project.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  extractCreatorConversationPartnerIds,
  extractUserConversationPartnerIds,
  sortConversationsByRecent,
} from "../src/lib/chatConversations";

describe("chat conversation discovery from public.messages", () => {
  it("extracts unique fan partner IDs for a creator in newest-first order", () => {
    const ids = extractCreatorConversationPartnerIds("creator-1", [
      {
        sender_id: "fan-b",
        receiver_id: "creator-1",
        creator_id: "creator-1",
        created_at: "2026-11-26T12:00:00Z",
      },
      {
        sender_id: "creator-1",
        receiver_id: "fan-a",
        creator_id: "creator-1",
        created_at: "2026-11-26T11:00:00Z",
      },
      {
        sender_id: "fan-b",
        receiver_id: "creator-1",
        creator_id: "creator-1",
        created_at: "2026-11-26T10:00:00Z",
      },
      {
        sender_id: "creator-1",
        receiver_id: "creator-1",
        creator_id: "creator-1",
        created_at: "2026-11-26T09:00:00Z",
      },
    ]);

    assert.deepEqual(ids, ["fan-b", "fan-a"]);
  });

  it("extracts unique creator partner IDs for a subscriber", () => {
    const ids = extractUserConversationPartnerIds("fan-1", [
      {
        sender_id: "creator-2",
        receiver_id: "fan-1",
        creator_id: "creator-2",
      },
      {
        sender_id: "fan-1",
        receiver_id: "creator-1",
        creator_id: "creator-1",
      },
      {
        sender_id: "creator-2",
        receiver_id: "fan-1",
        creator_id: "creator-2",
      },
    ]);

    assert.deepEqual(ids, ["creator-2", "creator-1"]);
  });

  it("sorts conversations with most recent message first", () => {
    const sorted = sortConversationsByRecent([
      { id: "old", lastMessageTime: "2026-11-20T10:00:00Z" },
      { id: "none" },
      { id: "newest", lastMessageTime: "2026-11-26T12:42:00Z" },
    ]);

    assert.deepEqual(
      sorted.map((c) => c.id),
      ["newest", "old", "none"],
    );
  });
});
