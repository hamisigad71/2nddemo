/**
 * Workflow 14: Incoming Chats Visibility & Notification Deep-Linking
 *
 * Covers the production bug where the app notified users of new chats
 * that did not appear in Messages because conversations were only loaded
 * from active `subscriptions` + localStorage and never from `public.messages`.
 *
 * Verifies:
 *   1. Creator Inbox (/messages): discovers incoming fan messages directly from `messages`
 *      even with 0 active subscriptions, and does not fall back to fake demo fans (Alex M.).
 *   2. Notification Deep-Link (/messages?fan=<id>): selects and loads the exact fan thread
 *      linked by a "Reply in Chat" notification.
 *   3. Subscriber Inbox (/user/messages): discovers incoming creator messages directly
 *      from `messages` even when no active subscription row is returned.
 */

const CREATOR_ID = "e74f6c55-d901-4064-b386-4fe85dd25521";
const FAN_ONE_ID = "77793a21-2f0c-4ae7-842b-7aed42593c36";
const FAN_TWO_ID = "88893a21-2f0c-4ae7-842b-7aed42593c99";

const replyRowOrArray = (req: any, rows: Record<string, any>[]) => {
  const wantsObject = String(req.headers["accept"] || "").includes(
    "vnd.pgrst.object",
  );
  if (wantsObject) {
    req.reply({ statusCode: 200, body: rows[0] ?? null });
    return;
  }
  req.reply({ statusCode: 200, body: rows });
};

const seedSession = (
  win: Window,
  userObj: Record<string, any>,
  accessToken: string,
) => {
  const session = {
    access_token: accessToken,
    token_type: "bearer",
    expires_in: 3600,
    refresh_token: `${accessToken}-refresh`,
    user: userObj,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };

  win.localStorage.setItem(
    "tgd_auth_epoch",
    "2026-10-23_mandatory_kyc_epoch_v1",
  );
  win.localStorage.setItem("tgd_auth_user", JSON.stringify(userObj));
  win.localStorage.setItem("age_verified", "true");
  win.localStorage.setItem("tgd_age_verified_18", "true");
  win.localStorage.setItem(
    `mali_verified_creators_popup_seen_${userObj.id}`,
    "true",
  );
  win.localStorage.removeItem("show_subscriber_verification_popup");
  win.localStorage.setItem(
    "sb-gitkzykasegtygoybjhq-auth-token",
    JSON.stringify(session),
  );
  // Clear local chat caches so conversations MUST be discovered from Supabase `messages`
  Object.keys(win.localStorage).forEach((k) => {
    if (k.startsWith("tgd_chat_") || k.startsWith("tgd_fans_") || k.startsWith("tgd_sub_")) {
      win.localStorage.removeItem(k);
    }
  });
};

describe("Workflow 14: Incoming Chats Visibility & Notification Deep-Links", () => {
  it("Creator Inbox: shows incoming fan chat from public.messages even with 0 active subscriptions", () => {
    const creatorAuth = {
      id: CREATOR_ID,
      uid: CREATOR_ID,
      email: "creator.test@tgd.co.ke",
      name: "Mali Creator",
      role: "creator",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Mali Creator", role: "creator" },
      created_at: new Date().toISOString(),
    };

    const incomingMsg = {
      id: "msg-live-101",
      sender_id: FAN_ONE_ID,
      receiver_id: CREATOR_ID,
      creator_id: CREATOR_ID,
      sender_role: "subscriber",
      content: "Hey! Are you available for a custom video today?",
      is_ppv: false,
      ppv_price: 0,
      ppv_unlocked: false,
      read: false,
      created_at: new Date().toISOString(),
    };

    cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
      replyRowOrArray(req, []),
    );
    cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
      statusCode: 200,
      body: creatorAuth,
    });

    // Zero active subscriptions — the chat ONLY exists in public.messages
    cy.intercept("GET", "**/rest/v1/subscriptions*", {
      statusCode: 200,
      body: [],
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (req.url.includes(FAN_ONE_ID)) {
        replyRowOrArray(req, [
          {
            uid: FAN_ONE_ID,
            name: "Brian Otieno",
            email: "brian@example.com",
            role: "subscriber",
            status: "active",
          },
        ]);
        return;
      }
      replyRowOrArray(req, [
        {
          uid: CREATOR_ID,
          name: "Mali Creator",
          email: "creator.test@tgd.co.ke",
          role: "creator",
          status: "active",
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/messages*", (req) => {
      replyRowOrArray(req, [incomingMsg]);
    }).as("getMessages");

    cy.visit("/messages", {
      onBeforeLoad(win) {
        seedSession(win, creatorAuth, "cypress-mock-creator-token");
      },
    });

    cy.wait("@getMessages", { timeout: 30000 });
    cy.contains("Brian Otieno", { timeout: 20000 }).should("be.visible");
    cy.contains("Hey! Are you available for a custom video today?", {
      timeout: 15000,
    }).should("be.visible");
    // Must not show fake demo placeholder fans when real incoming chats exist
    cy.contains("Alex M.").should("not.exist");
  });

  it("Creator Inbox: honors ?fan=<id> deep-link from 'Reply in Chat' notifications", () => {
    const creatorAuth = {
      id: CREATOR_ID,
      uid: CREATOR_ID,
      email: "creator.test@tgd.co.ke",
      name: "Mali Creator",
      role: "creator",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Mali Creator", role: "creator" },
      created_at: new Date().toISOString(),
    };

    const olderMsg = {
      id: "msg-older-1",
      sender_id: FAN_ONE_ID,
      receiver_id: CREATOR_ID,
      creator_id: CREATOR_ID,
      sender_role: "subscriber",
      content: "First fan message",
      is_ppv: false,
      read: true,
      created_at: new Date(Date.now() - 60_000).toISOString(),
    };

    const targetMsg = {
      id: "msg-target-2",
      sender_id: FAN_TWO_ID,
      receiver_id: CREATOR_ID,
      creator_id: CREATOR_ID,
      sender_role: "subscriber",
      content: "Clicked from notification bell!",
      is_ppv: false,
      read: false,
      created_at: new Date(Date.now() - 120_000).toISOString(),
    };

    cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
      replyRowOrArray(req, []),
    );
    cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
      statusCode: 200,
      body: creatorAuth,
    });
    cy.intercept("GET", "**/rest/v1/subscriptions*", {
      statusCode: 200,
      body: [],
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (req.url.includes(FAN_TWO_ID)) {
        replyRowOrArray(req, [
          {
            uid: FAN_TWO_ID,
            name: "Dennis Mwangi",
            role: "subscriber",
            status: "active",
          },
        ]);
        return;
      }
      if (req.url.includes(FAN_ONE_ID)) {
        replyRowOrArray(req, [
          {
            uid: FAN_ONE_ID,
            name: "Brian Otieno",
            role: "subscriber",
            status: "active",
          },
        ]);
        return;
      }
      replyRowOrArray(req, [
        {
          uid: CREATOR_ID,
          name: "Mali Creator",
          role: "creator",
          status: "active",
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/messages*", (req) => {
      if (req.url.includes(FAN_TWO_ID)) {
        replyRowOrArray(req, [targetMsg]);
        return;
      }
      if (req.url.includes(FAN_ONE_ID)) {
        replyRowOrArray(req, [olderMsg]);
        return;
      }
      replyRowOrArray(req, [olderMsg, targetMsg]);
    }).as("getMessages");

    cy.visit(`/messages?fan=${FAN_TWO_ID}`, {
      onBeforeLoad(win) {
        seedSession(win, creatorAuth, "cypress-mock-creator-token");
      },
    });

    cy.wait("@getMessages", { timeout: 30000 });
    cy.contains("Dennis Mwangi", { timeout: 20000 }).should("be.visible");
    cy.contains("Clicked from notification bell!", { timeout: 15000 }).should(
      "be.visible",
    );
  });

  it("Subscriber Inbox: shows incoming creator chat from public.messages without an active subscription", () => {
    const fanAuth = {
      id: FAN_ONE_ID,
      uid: FAN_ONE_ID,
      email: "brian@example.com",
      name: "Brian Otieno",
      role: "subscriber",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Brian Otieno", role: "subscriber" },
      created_at: new Date().toISOString(),
    };

    const creatorReply = {
      id: "msg-creator-reply-1",
      sender_id: CREATOR_ID,
      receiver_id: FAN_ONE_ID,
      creator_id: CREATOR_ID,
      sender_role: "creator",
      content: "Thanks for reaching out! Welcome to my inbox.",
      is_ppv: false,
      read: false,
      created_at: new Date().toISOString(),
    };

    cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
      replyRowOrArray(req, []),
    );
    cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
      statusCode: 200,
      body: fanAuth,
    });
    cy.intercept("GET", "**/rest/v1/subscriptions*", {
      statusCode: 200,
      body: [],
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (req.url.includes(CREATOR_ID)) {
        replyRowOrArray(req, [
          {
            uid: CREATOR_ID,
            name: "Mali Creator",
            role: "creator",
            status: "active",
          },
        ]);
        return;
      }
      replyRowOrArray(req, [
        {
          uid: FAN_ONE_ID,
          name: "Brian Otieno",
          role: "subscriber",
          status: "active",
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/creator_profiles*", (req) => {
      replyRowOrArray(req, [
        {
          user_id: CREATOR_ID,
          display_name: "Mali Creator",
          monthly_price: 1000,
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/messages*", (req) => {
      replyRowOrArray(req, [creatorReply]);
    }).as("getSubMessages");

    cy.visit("/user/messages", {
      onBeforeLoad(win) {
        seedSession(win, fanAuth, "cypress-mock-sub-token");
      },
    });

    cy.wait("@getSubMessages", { timeout: 30000 });
    cy.contains("Mali Creator", { timeout: 20000 }).should("be.visible");
    cy.contains("Thanks for reaching out! Welcome to my inbox.", {
      timeout: 15000,
    }).should("be.visible");
  });
});
