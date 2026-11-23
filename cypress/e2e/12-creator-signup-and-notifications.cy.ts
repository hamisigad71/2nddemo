/**
 * Workflow 12: Creator Signup Persistence & Notification Sanity
 *
 * Covers the three issues flagged in production:
 *   1. Nameless "New Creator Joined: New Creator! ✨" spam is suppressed on UI reads.
 *   2. Duplicate "New Creator Joined: Felishiah! ✨" alerts collapse to a single card with avatar.
 *   3. Creator signup with email confirmation enabled (anon RLS rejecting direct client
 *      creator_profiles writes) still reaches OTP verification cleanly and flushes the
 *      chosen username + creator profile once verified.
 *   4. Newly registered creators appear cleanly on /discover with their real username.
 */

const NEW_CREATOR_UID = "99999999-1111-4222-8333-444444444444";
const USERNAME = "zuri_ke";
const EMAIL = "zuri.ke@gmail.com";
const TEST_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";

const sampleNotifications = (recipientId: string) => [
  {
    id: "spam-anon-1",
    user_id: recipientId,
    title: "New Creator Joined: New Creator! ✨",
    message:
      "New Creator has just joined The Gents DollHouse. Discover their profile, explore exclusive media, and subscribe!",
    type: "creator",
    link: "/creator/anon-creator-1",
    action_label: "View Profile",
    action_url: "/creator/anon-creator-1",
    avatar: null,
    badge: "New Creator",
    is_read: false,
    created_at: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "spam-anon-2",
    user_id: recipientId,
    title: "New Creator Joined: New Creator! ✨",
    message:
      "New Creator has just joined The Gents DollHouse. Discover their profile, explore exclusive media, and subscribe!",
    type: "creator",
    link: "/creator/anon-creator-2",
    action_label: "View Profile",
    action_url: "/creator/anon-creator-2",
    avatar: null,
    badge: "New Creator",
    is_read: false,
    created_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "felishiah-dup-no-avatar",
    user_id: recipientId,
    title: "New Creator Joined: Felishiah! ✨",
    message:
      "Felishiah has just joined The Gents DollHouse. Discover their profile, explore exclusive media, and subscribe!",
    type: "creator",
    link: "/creator/felishiah-uid-1",
    action_label: "View Profile",
    action_url: "/creator/felishiah-uid-1",
    avatar: null,
    badge: "New Creator",
    is_read: false,
    created_at: new Date(Date.now() - 19 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "felishiah-dup-with-avatar",
    user_id: recipientId,
    title: "New Creator Joined: Felishiah! ✨",
    message:
      "Felishiah has just joined The Gents DollHouse. Discover their profile, explore exclusive media, and subscribe!",
    type: "creator",
    link: "/creator/felishiah-uid-1",
    action_label: "View Profile",
    action_url: "/creator/felishiah-uid-1",
    avatar: "https://cdn.example.com/felishiah.jpg",
    badge: "New Creator",
    is_read: false,
    created_at: new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString(),
  },
  {
    id: "ppv-receipt-1",
    user_id: recipientId,
    title: "PPV Content Unlocked",
    message:
      "You unlocked exclusive Pay-Per-View content from annahloon for KES 2,000. It is now available to view anytime.",
    type: "ppv",
    link: "/user",
    action_label: "View in Feed",
    action_url: "/user",
    avatar: null,
    badge: "PPV Unlock",
    is_read: false,
    created_at: new Date(Date.now() - 22 * 60 * 60 * 1000).toISOString(),
  },
];

const replyRowOrArray = (req: any, row: Record<string, any> | null) => {
  const wantsObject = String(req.headers["accept"] || "").includes(
    "vnd.pgrst.object",
  );
  if (!row) {
    req.reply({ statusCode: 200, body: wantsObject ? null : [] });
    return;
  }
  req.reply({ statusCode: 200, body: wantsObject ? row : [row] });
};

const stubSupabaseFallbacks = () => {
  cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
    replyRowOrArray(req, null),
  );
  cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
    statusCode: 200,
    body: {},
  });
};

const seedAuthSession = (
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
  win.localStorage.removeItem(`tgd_notifications_${userObj.id}`);
  win.localStorage.setItem(
    "sb-gitkzykasegtygoybjhq-auth-token",
    JSON.stringify(session),
  );
};

describe("Workflow 12: Creator Signup Persistence & Clean Notifications", () => {
  it("Subscriber Notifications: hides nameless 'New Creator' spam and collapses duplicate Felishiah alerts", () => {
    const subscriberId = "77793a21-2f0c-4ae7-842b-7aed42593c36";
    const subUser = {
      id: subscriberId,
      uid: subscriberId,
      email: "thegentsplayhouse@gmail.com",
      name: "Gents Playhouse",
      role: "subscriber",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Gents Playhouse", role: "subscriber" },
      created_at: new Date().toISOString(),
    };

    stubSupabaseFallbacks();
    cy.intercept("GET", "**/auth/v1/user*", {
      statusCode: 200,
      body: subUser,
    });
    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      replyRowOrArray(req, {
        uid: subscriberId,
        name: "Gents Playhouse",
        email: "thegentsplayhouse@gmail.com",
        role: "subscriber",
        status: "active",
      });
    });
    cy.intercept("PATCH", "**/rest/v1/users*", { statusCode: 200, body: [] });
    cy.intercept("GET", "**/rest/v1/notifications*", (req) => {
      req.reply({ statusCode: 200, body: sampleNotifications(subscriberId) });
    }).as("getSubNotifs");

    cy.visit("/user/notifications", {
      onBeforeLoad(win) {
        seedAuthSession(win, subUser, "cypress-mock-sub-token");
      },
    });

    cy.wait("@getSubNotifs", { timeout: 30000 });
    cy.contains("h1", /Notifications/i, { timeout: 20000 }).should(
      "be.visible",
    );

    cy.contains("New Creator Joined: New Creator!").should("not.exist");
    cy.get("article")
      .filter(':contains("New Creator Joined: Felishiah!")')
      .should("have.length", 1)
      .within(() => {
        cy.get('img[src="https://cdn.example.com/felishiah.jpg"]').should(
          "exist",
        );
      });
    cy.contains("annahloon for KES 2,000").should("be.visible");
  });

  it("Creator Notifications: hides nameless 'New Creator' spam and collapses duplicate Felishiah alerts", () => {
    const creatorId = "e74f6c55-d901-4064-b386-4fe85dd25521";
    const creatorUser = {
      id: creatorId,
      uid: creatorId,
      email: "creator.test@tgd.co.ke",
      name: "Beunice Kamau",
      role: "creator",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Beunice Kamau", role: "creator" },
      created_at: new Date().toISOString(),
    };

    stubSupabaseFallbacks();
    cy.intercept("GET", "**/auth/v1/user*", {
      statusCode: 200,
      body: creatorUser,
    });
    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      replyRowOrArray(req, {
        uid: creatorId,
        name: "Beunice Kamau",
        email: "creator.test@tgd.co.ke",
        role: "creator",
        status: "active",
      });
    });
    cy.intercept("PATCH", "**/rest/v1/users*", { statusCode: 200, body: [] });
    cy.intercept("GET", "**/rest/v1/notifications*", (req) => {
      req.reply({ statusCode: 200, body: sampleNotifications(creatorId) });
    }).as("getCreatorNotifs");

    cy.visit("/notifications", {
      onBeforeLoad(win) {
        seedAuthSession(win, creatorUser, "cypress-mock-creator-token");
      },
    });

    cy.wait("@getCreatorNotifs", { timeout: 30000 });
    cy.contains("h1", /Creator Dispatches/i, { timeout: 20000 }).should(
      "be.visible",
    );

    cy.contains("New Creator Joined: New Creator!").should("not.exist");
    cy.get("article")
      .filter(':contains("New Creator Joined: Felishiah!")')
      .should("have.length", 1)
      .within(() => {
        cy.get('img[src="https://cdn.example.com/felishiah.jpg"]').should(
          "exist",
        );
      });
  });

  it("Creator Signup (email confirmation / anon RLS): reaches OTP cleanly and flushes real username + creator profile", () => {
    let otpVerified = false;
    const usersWrites: any[] = [];
    const profileWrites: any[] = [];

    const verifiedUserObj = {
      id: NEW_CREATOR_UID,
      email: EMAIL,
      aud: "authenticated",
      role: "authenticated",
      user_metadata: { name: USERNAME, role: "creator" },
    };

    stubSupabaseFallbacks();

    cy.intercept({ method: /POST|PUT/, url: /\/storage\/v1\/object\// }, (req) => {
      if (req.url.includes("/sign/")) {
        req.reply({
          statusCode: 200,
          body: {
            signedURL: "/object/sign/media/test.png?token=mock",
          },
        });
        return;
      }
      req.reply({
        statusCode: 200,
        body: { Key: "media/test.png", Id: "mock-storage-id" },
      });
    }).as("storageUpload");

    cy.intercept("POST", "**/auth/v1/signup*", (req) => {
      req.reply({
        statusCode: 200,
        body: {
          user: {
            ...verifiedUserObj,
            identities: [{ id: "id-1" }],
          },
          session: null,
        },
      });
    }).as("authSignup");

    cy.intercept("POST", "**/auth/v1/verify*", (req) => {
      otpVerified = true;
      req.reply({
        statusCode: 200,
        body: {
          access_token: "cypress-otp-token",
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: "cypress-otp-refresh",
          user: verifiedUserObj,
        },
      });
    }).as("authVerify");

    cy.intercept("GET", "**/auth/v1/user*", (req) => {
      req.reply({
        statusCode: otpVerified ? 200 : 401,
        body: otpVerified ? verifiedUserObj : { message: "not authenticated" },
      });
    });

    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      if (!otpVerified) {
        replyRowOrArray(req, null);
        return;
      }
      replyRowOrArray(req, {
        uid: NEW_CREATOR_UID,
        name: USERNAME,
        email: EMAIL,
        role: "creator",
        status: "active",
        avatar: "https://cdn.example.com/zuri.jpg",
      });
    });

    cy.intercept(
      { method: /PATCH|POST/, url: /\/rest\/v1\/users(\?|$)/ },
      (req) => {
        const rows = Array.isArray(req.body) ? req.body : [req.body];
        usersWrites.push(...rows);
        req.reply({ statusCode: 200, body: [{ uid: NEW_CREATOR_UID }] });
      },
    ).as("usersWrite");

    cy.intercept(
      { method: /PATCH|POST/, url: /\/rest\/v1\/creator_profiles(\?|$)/ },
      (req) => {
        if (!otpVerified) {
          req.reply({
            statusCode: 403,
            body: { message: "new row violates row-level security policy" },
          });
          return;
        }
        const rows = Array.isArray(req.body) ? req.body : [req.body];
        profileWrites.push(...rows);
        req.reply({ statusCode: 200, body: [{ user_id: NEW_CREATOR_UID }] });
      },
    ).as("profileWrite");

    cy.intercept("POST", "**/rest/v1/notifications*", {
      statusCode: 201,
      body: [],
    });

    cy.visit("/signup", {
      onBeforeLoad(win) {
        win.localStorage.setItem("age_verified", "true");
        win.localStorage.setItem("tgd_age_verified_18", "true");
        win.localStorage.setItem(
          "tgd_auth_epoch",
          "2026-10-23_mandatory_kyc_epoch_v1",
        );
        win.localStorage.removeItem("pending_signup_avatar");
        win.localStorage.removeItem("pending_signup_cover");
        win.localStorage.removeItem("pending_signup_username");
        win.localStorage.removeItem("pending_creator_kyc");
        win.localStorage.removeItem("sb-gitkzykasegtygoybjhq-auth-token");
      },
    });
    cy.contains(/Getting things ready/i).should("not.exist");

    cy.contains("button", /I'm a Creator/i).click({ force: true });

    const pngBuffer = Cypress.Buffer.from(TEST_PNG_BASE64, "base64");
    cy.get('input[type="file"]')
      .eq(0)
      .selectFile(
        { contents: pngBuffer, fileName: "avatar.png", mimeType: "image/png" },
        { force: true },
      );
    cy.contains("Attached", { timeout: 15000 }).should("be.visible");

    cy.get('input[type="file"]')
      .eq(1)
      .selectFile(
        { contents: pngBuffer, fileName: "cover.png", mimeType: "image/png" },
        { force: true },
      );
    cy.contains("Cover photo attached", { timeout: 15000 }).should(
      "be.visible",
    );

    cy.get('input[placeholder="kamau"]').clear().type(USERNAME);
    cy.get('input[placeholder="712 345 678"]').clear().type("712345678");
    cy.get('input[type="email"]').clear().type(EMAIL);
    cy.get('input[type="password"]').clear().type("StrongPass123!");
    cy.get("select#signup-gender").select("woman");
    cy.get("input#signup-dob").type("1999-04-15");

    cy.contains("button", /Create Creator Account/i).click({ force: true });
    cy.wait("@authSignup", { timeout: 25000 });

    cy.contains("profile and cover photos could not be saved").should(
      "not.exist",
    );
    cy.contains("Check Your Email", { timeout: 15000 }).should("be.visible");

    cy.window().then((win) => {
      expect(win.localStorage.getItem("pending_signup_username")).to.eq(
        USERNAME,
      );
    });

    cy.get('input[placeholder="Code from email"]').clear().type("123456");
    cy.contains("button", /Verify & Complete Registration/i).click({
      force: true,
    });
    cy.wait("@authVerify", { timeout: 25000 });

    cy.wrap(null, { timeout: 15000 }).should(() => {
      const usersGotName = usersWrites.some((b) => b && b.name === USERNAME);
      const profileGotName = profileWrites.some(
        (b) => b && b.display_name === USERNAME,
      );
      const profileGotCover = profileWrites.some(
        (b) =>
          b &&
          typeof b.cover_image === "string" &&
          b.cover_image.startsWith("http"),
      );
      expect(usersGotName, "users write contains chosen username").to.eq(true);
      expect(
        profileGotName,
        "creator_profiles write contains chosen display_name",
      ).to.eq(true);
      expect(
        profileGotCover,
        "creator_profiles write contains cover_image URL",
      ).to.eq(true);
    });
  });

  it("Discover Platform: newly signed-up creator appears with real username (not 'New Creator')", () => {
    const nowIso = new Date().toISOString();
    const discoverUser = {
      uid: NEW_CREATOR_UID,
      name: USERNAME,
      email: EMAIL,
      role: "creator",
      status: "active",
      avatar: "https://cdn.example.com/zuri.jpg",
      cover_image: "https://cdn.example.com/zuri-cover.jpg",
      kyc_status: "pending",
      is_verified: false,
      gender: "woman",
      dob: "1999-04-15",
      created_at: nowIso,
    };
    const discoverProfile = {
      user_id: NEW_CREATOR_UID,
      display_name: USERNAME,
      avatar: "https://cdn.example.com/zuri.jpg",
      avatar_url: "https://cdn.example.com/zuri.jpg",
      cover_image: "https://cdn.example.com/zuri-cover.jpg",
      gender: "woman",
      dob: "1999-04-15",
      monthly_price: 1000,
      location: "Nairobi, Kenya",
      created_at: nowIso,
    };

    stubSupabaseFallbacks();
    cy.intercept("GET", "**/rest/v1/users*", (req) => {
      replyRowOrArray(req, discoverUser);
    }).as("getDiscoverUsers");
    cy.intercept("GET", "**/rest/v1/creator_profiles*", (req) => {
      replyRowOrArray(req, discoverProfile);
    }).as("getDiscoverProfiles");
    cy.intercept("GET", "**/rest/v1/posts*", { statusCode: 200, body: [] });
    cy.intercept("GET", "**/rest/v1/subscriptions*", {
      statusCode: 200,
      body: [],
    });
    cy.intercept("GET", "**/rest/v1/platform_ads*", {
      statusCode: 200,
      body: [],
    });
    cy.intercept("GET", "**/rest/v1/escort_applications*", {
      statusCode: 200,
      body: [],
    });

    cy.visit("/discover", {
      onBeforeLoad(win) {
        win.localStorage.setItem("age_verified", "true");
        win.localStorage.setItem("tgd_age_verified_18", "true");
        win.sessionStorage.removeItem("tgd_discover_creators_cache");
      },
    });
    cy.contains(/Getting things ready/i).should("not.exist");
    cy.wait("@getDiscoverUsers", { timeout: 25000 });

    cy.contains(USERNAME, { timeout: 15000 }).should("be.visible");
    cy.contains(/^New Creator$/i).should("not.exist");
  });
});
