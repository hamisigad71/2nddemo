/**
 * Workflow 15: Live Streaming Studio, LiveNowTray, Access Gate & Ended State
 *
 * Verifies:
 *   1. Discover page LiveNowTray fetches active streams from `public.live_streams`
 *      and renders clickable links to `/live/:id` with creator profile details.
 *   2. Viewer opening a `subscribers_only` stream without an active subscription sees
 *      the paywall gate (`Subscribers-Only Live`) and Subscribe CTA.
 *   3. Viewer opening an ended stream sees `Broadcast Ended` and profile navigation.
 *   4. Authenticated creator on `/creator/live` sees Broadcast Setup, active-stream
 *      recovery banner, and can end a previous stream (`PATCH /rest/v1/live_streams`).
 */

const CREATOR_ID = "e74f6c55-d901-4064-b386-4fe85dd25521";
const FAN_ID = "77793a21-2f0c-4ae7-842b-7aed42593c36";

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

  win.localStorage.setItem("tgd_auth_epoch", "2026-10-23_mandatory_kyc_epoch_v1");
  win.localStorage.setItem("tgd_auth_user", JSON.stringify(userObj));
  win.localStorage.setItem("age_verified", "true");
  win.localStorage.setItem("tgd_age_verified_18", "true");
  win.localStorage.setItem(
    "sb-gitkzykasegtygoybjhq-auth-token",
    JSON.stringify(session),
  );
  Object.keys(win.localStorage).forEach((k) => {
    if (k.startsWith("tgd_sub_")) win.localStorage.removeItem(k);
  });
};

describe("Workflow 15: Live Streaming (LiveKit + Supabase)", () => {
  beforeEach(() => {
    cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
      replyRowOrArray(req, []),
    );
  });

  it("Discover LiveNowTray lists active Supabase streams with creator info", () => {
    cy.intercept("GET", "**/rest/v1/live_streams*", (req) => {
      replyRowOrArray(req, [
        {
          id: "live-pub-101",
          creator_id: CREATOR_ID,
          room_name: "live-pub-101",
          title: "Friday Late Night Q&A",
          category: "VIP Lounge",
          status: "live",
          access_type: "public",
          ticket_price: 0,
          viewer_count: 14,
          started_at: new Date().toISOString(),
        },
      ]);
    }).as("getActiveStreams");

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (req.url.includes(CREATOR_ID)) {
        replyRowOrArray(req, [
          {
            uid: CREATOR_ID,
            name: "Nairobi Rose",
            username: "nairobir",
            avatar: "",
          },
        ]);
        return;
      }
      replyRowOrArray(req, []);
    });

    cy.visit("/discover", {
      onBeforeLoad(win) {
        win.localStorage.setItem("tgd_age_verified_18", "true");
      },
    });

    cy.wait("@getActiveStreams", { timeout: 25000 });
    cy.contains("Nairobi Rose", { timeout: 15000 }).should("exist");
    cy.get('a[href="/live/live-pub-101"]').should("exist");
  });

  it("LiveRoom enforces subscribers-only paywall when viewer is not subscribed", () => {
    const fanAuth = {
      id: FAN_ID,
      uid: FAN_ID,
      email: "fan.live@tgd.co.ke",
      name: "Fan Viewer",
      role: "subscriber",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Fan Viewer", role: "subscriber" },
      created_at: new Date().toISOString(),
    };

    cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
      statusCode: 200,
      body: fanAuth,
    });

    cy.intercept("GET", "**/rest/v1/live_streams*", (req) => {
      replyRowOrArray(req, [
        {
          id: "live-vip-202",
          creator_id: CREATOR_ID,
          room_name: "live-vip-202",
          title: "VIP Subscribers Hangout",
          category: "VIP Lounge",
          status: "live",
          access_type: "subscribers_only",
          ticket_price: 0,
          viewer_count: 8,
          started_at: new Date().toISOString(),
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (req.url.includes(CREATOR_ID)) {
        replyRowOrArray(req, [
          {
            uid: CREATOR_ID,
            name: "Nairobi Rose",
            username: "nairobir",
            avatar: "",
          },
        ]);
        return;
      }
      replyRowOrArray(req, []);
    });

    cy.intercept("GET", "**/rest/v1/creator_profiles*", (req) => {
      replyRowOrArray(req, [
        {
          id: CREATOR_ID,
          name: "Nairobi Rose",
          price: 750,
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/subscriptions*", {
      statusCode: 200,
      body: [],
    });

    cy.visit("/live/live-vip-202", {
      onBeforeLoad(win) {
        seedSession(win, fanAuth, "fan-token");
      },
    });

    cy.contains("Subscribers-Only Live", { timeout: 25000 }).should("exist");
    cy.contains("VIP Subscribers Hangout").should("exist");
    cy.contains("Subscribe for KES").should("exist");
  });

  it("LiveRoom shows ended screen when stream status is ended", () => {
    cy.intercept("GET", "**/rest/v1/live_streams*", (req) => {
      replyRowOrArray(req, [
        {
          id: "live-ended-303",
          creator_id: CREATOR_ID,
          room_name: "live-ended-303",
          title: "Sunset Session",
          category: "Casual Hangout",
          status: "ended",
          access_type: "public",
          ticket_price: 0,
          viewer_count: 1,
          started_at: new Date().toISOString(),
        },
      ]);
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      replyRowOrArray(req, [
        {
          uid: CREATOR_ID,
          name: "Nairobi Rose",
          username: "nairobir",
          avatar: "",
        },
      ]);
    });

    cy.visit("/live/live-ended-303", {
      onBeforeLoad(win) {
        win.localStorage.setItem("tgd_age_verified_18", "true");
      },
    });

    cy.contains("Broadcast Ended", { timeout: 25000 }).should("exist");
    cy.contains("View Creator Profile").should("exist");
  });

  it("Creator LiveStudio displays setup form, active stream recovery, and ends stale broadcast", () => {
    const creatorAuth = {
      id: CREATOR_ID,
      uid: CREATOR_ID,
      email: "creator.live@tgd.co.ke",
      name: "Mali Creator",
      role: "creator",
      status: "active",
      kyc_status: "verified",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Mali Creator", role: "creator" },
      created_at: new Date().toISOString(),
    };

    cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
      statusCode: 200,
      body: creatorAuth,
    });

    cy.intercept("GET", "**/rest/v1/live_streams*", (req) => {
      replyRowOrArray(req, [
        {
          id: "live-open-404",
          creator_id: CREATOR_ID,
          room_name: "live-open-404",
          title: "Previous Open Stream",
          category: "VIP Lounge",
          status: "live",
          access_type: "public",
          ticket_price: 0,
          viewer_count: 3,
          started_at: new Date().toISOString(),
        },
      ]);
    });

    cy.intercept("PATCH", "**/rest/v1/live_streams*", (req) => {
      expect(req.body.status).to.eq("ended");
      req.reply({ statusCode: 200, body: [] });
    }).as("endPreviousStream");

    cy.visit("/creator/live", {
      onBeforeLoad(win) {
        seedSession(win, creatorAuth, "creator-token");
        if (win.navigator.mediaDevices) {
          cy.stub(win.navigator.mediaDevices, "getUserMedia").rejects(
            new Error("No camera attached in headless test"),
          );
        }
      },
    });

    cy.contains("LiveKit Studio Ready", { timeout: 25000 }).should("exist");
    cy.contains("Broadcast Setup").should("exist");
    cy.contains("Active stream detected: Previous Open Stream").should("exist");

    cy.contains("button", "End Previous").click();
    cy.wait("@endPreviousStream");
    cy.contains("Previous stream marked ended.").should("exist");
  });
});
