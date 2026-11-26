/**
 * Workflow 13: Full End-to-End Creator KYC Submission -> Admin Approval -> Blue Verified Badge
 *
 * Uses a stateful in-memory mock database across all 3 phases (no live Supabase writes):
 *   1. Creator submits National ID + Selfie + legal details on /edit-profile?tab=kyc
 *      -> verifies DB receives kyc_status='pending' + docs and UI shows "Verification In Review".
 *   2. Admin opens /admin/applications -> sees the creator's exact submission under "Ready for Review"
 *      -> clicks "Approve as Creator" -> verifies admin_verify_creator_kyc marks account verified
 *      and clears the pending queue.
 *   3. Creator returns to /edit-profile?tab=kyc and /dashboard (with local cache cleared)
 *      -> verifies the account now displays "Identity Verified (Blue Badge Active)" with the blue tick badge.
 */

const CREATOR_ID = "e74f6c55-d901-4064-b386-4fe85dd25521";
const ADMIN_ID = "00000000-0000-0000-0000-000000000001";
const CREATOR_NAME = "Beunice Kamau";
const CREATOR_EMAIL = "creator.test@tgd.co.ke";
const CREATOR_AVATAR =
  "https://gitkzykasegtygoybjhq.supabase.co/storage/v1/object/public/Daysman%20Gad/avatars/cypress-creator.jpg";
const LEGAL_NAME = "Beunice Wanjiku Kamau";
const NATIONAL_ID = "39482710";
const DOB = "1999-06-14";

const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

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
  extra?: { isAdmin?: boolean },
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
    "sb-gitkzykasegtygoybjhq-auth-token",
    JSON.stringify(session),
  );
  win.localStorage.removeItem(`tgd_creator_profile_${CREATOR_ID}`);
  win.localStorage.removeItem("pending_creator_kyc");
  win.localStorage.setItem(`tgd_user_avatar_${CREATOR_ID}`, CREATOR_AVATAR);
  win.sessionStorage.setItem(`tgd_avatar_prompt_shown_${CREATOR_ID}`, "true");

  if (extra?.isAdmin) {
    win.sessionStorage.setItem(
      "tgd_admin_session_auth",
      JSON.stringify({
        authorized: true,
        codeUsed: "TGD-BOSS...",
        timestamp: Date.now(),
        userEmail: userObj.email,
      }),
    );
  }
};

describe("Workflow 13: Creator KYC -> Admin Approval -> Blue Verified Badge", () => {
  it("submits KYC as Creator, approves as Admin on /admin/applications, and shows Blue Verified Badge on Creator account", () => {
    const creatorAuthUser = {
      id: CREATOR_ID,
      uid: CREATOR_ID,
      email: CREATOR_EMAIL,
      name: CREATOR_NAME,
      role: "creator",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: CREATOR_NAME, role: "creator" },
      created_at: new Date().toISOString(),
    };

    const adminAuthUser = {
      id: ADMIN_ID,
      uid: ADMIN_ID,
      email: "admin.test@tgd.co.ke",
      name: "Head Administrator",
      role: "admin",
      status: "active",
      aud: "authenticated",
      app_metadata: { provider: "email", providers: ["email"] },
      user_metadata: { name: "Head Administrator", role: "admin" },
      created_at: new Date().toISOString(),
    };

    // Stateful in-memory DB shared across Creator -> Admin -> Creator phases
    const dbState = {
      user: {
        uid: CREATOR_ID,
        name: CREATOR_NAME,
        email: CREATOR_EMAIL,
        phone: "+254712345678",
        role: "creator",
        status: "active",
        avatar: CREATOR_AVATAR,
        avatar_url: CREATOR_AVATAR,
        cover_image: CREATOR_AVATAR,
        kyc_status: "unverified",
        is_verified: false,
        legal_name: "",
        national_id_number: "",
        dob: "",
        kyc_id_url: null as string | null,
        kyc_selfie_url: null as string | null,
        created_at: new Date().toISOString(),
      },
      profile: {
        user_id: CREATOR_ID,
        display_name: CREATOR_NAME,
        avatar: CREATOR_AVATAR,
        avatar_url: CREATOR_AVATAR,
        cover_image: CREATOR_AVATAR,
        kyc_status: "unverified",
        is_verified: false,
        legal_name: "",
        national_id_number: "",
        dob: "",
        kyc_id_url: null as string | null,
        kyc_selfie_url: null as string | null,
        created_at: new Date().toISOString(),
      },
    };

    const registerStatefulIntercepts = (activeRole: "creator" | "admin") => {
      // Catch-all fallbacks registered FIRST (Cypress matches later intercepts first)
      cy.intercept({ url: /supabase\.co\/rest\/v1\// }, (req) =>
        replyRowOrArray(req, []),
      );
      cy.intercept({ url: /supabase\.co\/auth\/v1\// }, {
        statusCode: 200,
        body: activeRole === "admin" ? adminAuthUser : creatorAuthUser,
      });

      // Storage uploads & signed URLs for KYC documents
      cy.intercept(
        { method: /POST|PUT/, url: /\/storage\/v1\/object\// },
        (req) => {
          if (req.url.includes("/sign/")) {
            req.reply({
              statusCode: 200,
              body: {
                signedURL: "/object/sign/kyc-documents/mock-doc.png?token=mock",
              },
            });
            return;
          }
          req.reply({
            statusCode: 200,
            body: { Key: req.url.split("/storage/v1/object/")[1] },
          });
        },
      ).as("kycStorage");

      // GET public.users
      cy.intercept({ method: "GET", url: /\/rest\/v1\/users(\?|$)/ }, (req) => {
        if (req.url.includes(ADMIN_ID)) {
          replyRowOrArray(req, [
            {
              uid: ADMIN_ID,
              name: "Head Administrator",
              email: "admin.test@tgd.co.ke",
              role: "admin",
              status: "active",
            },
          ]);
          return;
        }
        // AdminApplications filtered query: exclude verified users from pending queue
        if (req.url.includes("or=") && req.url.includes("kyc_status.eq.pending")) {
          const isPending =
            dbState.user.kyc_status === "pending" ||
            dbState.user.kyc_status === "rejected" ||
            Boolean(
              (dbState.user.kyc_id_url || dbState.user.kyc_selfie_url) &&
                dbState.user.kyc_status !== "verified",
            );
          replyRowOrArray(req, isPending ? [dbState.user] : []);
          return;
        }
        replyRowOrArray(req, [dbState.user]);
      }).as("getUsers");

      // GET public.creator_profiles
      cy.intercept(
        { method: "GET", url: /\/rest\/v1\/creator_profiles(\?|$)/ },
        (req) => {
          if (req.url.includes("or=") && req.url.includes("kyc_status.eq.pending")) {
            const isPending =
              dbState.profile.kyc_status === "pending" ||
              dbState.profile.kyc_status === "rejected" ||
              Boolean(
                (dbState.profile.kyc_id_url || dbState.profile.kyc_selfie_url) &&
                  dbState.profile.kyc_status !== "verified",
              );
            replyRowOrArray(req, isPending ? [dbState.profile] : []);
            return;
          }
          replyRowOrArray(req, [dbState.profile]);
        },
      ).as("getProfiles");

      // PATCH / POST public.users (KYC submit & heartbeat)
      cy.intercept(
        { method: /PATCH|POST/, url: /\/rest\/v1\/users(\?|$)/ },
        (req) => {
          const body = Array.isArray(req.body) ? req.body[0] : req.body;
          if (body && (body.kyc_status || body.kyc_id_url || body.legal_name)) {
            Object.assign(dbState.user, body);
          }
          req.reply({ statusCode: 200, body: [dbState.user] });
        },
      ).as("writeUsers");

      // PATCH / POST public.creator_profiles
      cy.intercept(
        { method: /PATCH|POST/, url: /\/rest\/v1\/creator_profiles(\?|$)/ },
        (req) => {
          const body = Array.isArray(req.body) ? req.body[0] : req.body;
          if (body && (body.kyc_status || body.kyc_id_url || body.legal_name)) {
            Object.assign(dbState.profile, body);
          }
          req.reply({ statusCode: 200, body: [dbState.profile] });
        },
      ).as("writeProfiles");

      // Admin Approval RPC: admin_verify_creator_kyc
      cy.intercept(
        "POST",
        "**/rest/v1/rpc/admin_verify_creator_kyc*",
        (req) => {
          expect(req.body.target_uid).to.eq(CREATOR_ID);
          expect(req.body.new_kyc_status).to.eq("verified");
          dbState.user.kyc_status = "verified";
          dbState.user.is_verified = true;
          dbState.profile.kyc_status = "verified";
          dbState.profile.is_verified = true;
          req.reply({ statusCode: 200, body: true });
        },
      ).as("adminApproveRpc");

      // Admin notification insert
      cy.intercept("POST", "**/rest/v1/notifications*", {
        statusCode: 201,
        body: [],
      }).as("postNotification");
    };

    // =========================================================================
    // PHASE 1: Creator submits her KYC documents on /edit-profile?tab=kyc
    // =========================================================================
    registerStatefulIntercepts("creator");
    cy.visit("/edit-profile?tab=kyc", {
      onBeforeLoad(win) {
        seedSession(win, creatorAuthUser, "cypress-mock-creator-token");
      },
    });

    cy.get('input[name="legalName"]', { timeout: 30000 })
      .should("be.visible")
      .clear()
      .type(LEGAL_NAME);
    cy.get('input[name="nationalId"]').clear().type(NATIONAL_ID);
    cy.get("input#kycDobInput").clear().type(DOB);

    const pngBuffer = Cypress.Buffer.from(TINY_PNG_BASE64, "base64");
    cy.get("input#kycIdUpload").selectFile(
      { contents: pngBuffer, fileName: "national-id.png", mimeType: "image/png" },
      { force: true },
    );
    cy.get("input#kycSelfieUpload").selectFile(
      { contents: pngBuffer, fileName: "selfie-id.png", mimeType: "image/png" },
      { force: true },
    );

    cy.contains("button", /Submit KYC for Verification|Update Submitted KYC Documents/i)
      .first()
      .click({ force: true });

    cy.contains(/Verification In Review/i, { timeout: 20000 }).should("be.visible");
    cy.wrap(null).should(() => {
      expect(dbState.user.kyc_status).to.eq("pending");
      expect(dbState.user.legal_name).to.eq(LEGAL_NAME);
      expect(dbState.user.national_id_number).to.eq(NATIONAL_ID);
      expect(dbState.user.kyc_id_url).to.be.a("string").and.not.be.empty;
      expect(dbState.user.kyc_selfie_url).to.be.a("string").and.not.be.empty;
      expect(dbState.profile.kyc_status).to.eq("pending");
    });

    // =========================================================================
    // PHASE 2: Admin opens /admin/applications and clicks "Approve as Creator"
    // =========================================================================
    registerStatefulIntercepts("admin");
    cy.visit("/admin/applications", {
      onBeforeLoad(win) {
        seedSession(win, adminAuthUser, "cypress-mock-admin-token", {
          isAdmin: true,
        });
      },
    });

    cy.contains(/Creator Applications & KYC Review/i, { timeout: 30000 }).should(
      "be.visible",
    );
    cy.contains(CREATOR_NAME, { timeout: 15000 }).should("be.visible");
    cy.contains(LEGAL_NAME).should("be.visible");
    cy.contains(NATIONAL_ID).should("be.visible");
    cy.contains(/Ready for Review/i).should("be.visible");

    cy.contains("button", /Approve as Creator/i)
      .should("not.be.disabled")
      .click({ force: true });

    cy.wait("@adminApproveRpc", { timeout: 15000 });
    cy.contains(/No Applications Found/i, { timeout: 15000 }).should(
      "be.visible",
    );

    // =========================================================================
    // PHASE 3: Creator reloads /edit-profile?tab=kyc & /dashboard -> Blue Badge!
    // =========================================================================
    registerStatefulIntercepts("creator");
    cy.visit("/edit-profile?tab=kyc", {
      onBeforeLoad(win) {
        seedSession(win, creatorAuthUser, "cypress-mock-creator-token");
      },
    });

    cy.contains(/Identity Verified \(Blue Badge Active\)/i, {
      timeout: 30000,
    }).should("be.visible");
    cy.contains(/Verified 👑/i).should("be.visible");
    cy.get("svg.fill-blue-500").should("be.visible");

    cy.visit("/dashboard", {
      onBeforeLoad(win) {
        seedSession(win, creatorAuthUser, "cypress-mock-creator-token");
      },
    });

    cy.contains(/Identity Verified & Active 👑/i, { timeout: 30000 }).should(
      "be.visible",
    );
  });
});
