const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("node:crypto");
const rateLimit = require("express-rate-limit");

const User = require("../models/User");
const UserSession = require("../models/UserSession");
const passwordResetEmailService = require("../services/passwordResetEmailService");
const PlatformSetting = require("../models/PlatformSetting");
const securityEventChainService = require("../services/securityEventChainService");
const deviceAccessService = require("../services/deviceAccessService");
const requireAuth = require("../middleware/requireAuth");
const {
  cookieOptions,
  PERSISTENT_SESSION_COOKIE_MAX_AGE
} = require("../services/authCookiePolicy");
const { matchesOperatorCredentials } = require("../middleware/portalAccess");
const { createAccountNotification } = require("../services/notificationService");
const { createInAppNotificationSubscription } = require("../services/inAppNotificationSubscriptionService");
const Device = require("../models/Device");

const router = express.Router();

const COOKIE_NAME = "ptw_session";

function createToken(user, { tokenId, deviceId }) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      sv: Number(user.sessionVersion || 0),
      jti: tokenId,
      did: String(deviceId)
    },
    process.env.JWT_SECRET,
    {
      issuer: "primetask-workspace",
      audience: "primetask-workspace-users"
    }
  );
}

function setSessionCookie(req, res, token) {
  res.cookie(COOKIE_NAME, token, cookieOptions(req, {
    maxAge: PERSISTENT_SESSION_COOKIE_MAX_AGE
  }));
}

function publicUser(user) {
  return {
    id: user._id,
    firstName: user.firstName,
    lastName: user.lastName,
    username: user.username,
    email: user.email,
    phone: user.phone,
    profilePictureUrl: user.profilePictureUrl || null,
    role: user.role,
    status: user.status,
    createdAt: user.createdAt
  };
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

async function recordAuthSecurityEvent(req, event) {
  try {
    await securityEventChainService.recordSecurityEvent({
      ...event,
      ipAddress: req.ip || null,
      userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null,
      method: req.method,
      path: String(req.path || "").split("?")[0].slice(0, 500),
      requestId: req.id || null
    });

    return true;
  } catch (error) {
    // Diagnostic details stay in server logs and are never sent to clients.
    console.error("Authentication security event recording failed:", {
      name: error?.name,
      code: error?.code,
      message: error?.message
    });
    return false;
  }
}

const forgotPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password reset requests. Try again later."
  },
  handler: async (req, res, next, options) => {
    await recordAuthSecurityEvent(req, {
      eventType: "rate_limit_triggered",
      severity: "warning",
      outcome: "denied",
      message: "Password reset request rate limit exceeded."
    });

    return res.status(options.statusCode).json(options.message);
  }
});

const resetPasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    message: "Too many password reset attempts. Try again later."
  },
  handler: async (req, res, next, options) => {
    await recordAuthSecurityEvent(req, {
      eventType: "rate_limit_triggered",
      severity: "warning",
      outcome: "denied",
      message: "Password reset attempt rate limit exceeded."
    });

    return res.status(options.statusCode).json(options.message);
  }
});

const PASSWORD_RESET_RESPONSE = {
  success: true,
  message: "If an account exists for that email, password reset instructions will be sent."
};

/*
 * POST /api/auth/forgot-password
 */
router.post("/forgot-password", forgotPasswordLimiter, async (req, res) => {
  const email = normalizeText(req.body?.email).toLowerCase();

  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    return res.status(200).json(PASSWORD_RESET_RESPONSE);
  }

  try {
    const user = await User.findOne({ email });

    if (!user) {
      await recordAuthSecurityEvent(req, {
        eventType: "password_reset_requested",
        severity: "info",
        outcome: "pending",
        message: "Password reset requested for an unrecognized account."
      });

      return res.status(200).json(PASSWORD_RESET_RESPONSE);
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");

    user.passwordResetTokenHash = tokenHash;
    user.passwordResetExpiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    let emailDelivered = true;

    try {
      await passwordResetEmailService.sendPasswordResetEmail({
        email: user.email,
        firstName: user.firstName,
        token: rawToken
      });
    } catch (emailError) {
      emailDelivered = false;
      user.passwordResetTokenHash = null;
      user.passwordResetExpiresAt = null;
      await user.save().catch(() => {});
      console.error("Password reset email delivery failed.");
    }

    await recordAuthSecurityEvent(req, {
      eventType: "password_reset_requested",
      severity: emailDelivered ? "info" : "warning",
      outcome: emailDelivered ? "success" : "failed",
      userId: user._id,
      message: emailDelivered
        ? "Password reset instructions sent."
        : "Password reset email delivery failed."
    });

    return res.status(200).json(PASSWORD_RESET_RESPONSE);
  } catch (error) {
    console.error("Password reset request failed:", error.message);
    return res.status(200).json(PASSWORD_RESET_RESPONSE);
  }
});

/*
 * POST /api/auth/reset-password
 */
router.post("/reset-password", resetPasswordLimiter, async (req, res) => {
  const token = req.body?.token;
  const password = req.body?.password;

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/i.test(token) ||
    typeof password !== "string" ||
    password.length < 6 ||
    password.length > 72
  ) {
    return res.status(400).json({
      success: false,
      message: "The reset link is invalid or expired, or the password does not meet the requirements."
    });
  }

  try {
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const passwordHash = await bcrypt.hash(password, 12);

    const updatedUser = await User.findOneAndUpdate(
      {
        passwordResetTokenHash: tokenHash,
        passwordResetExpiresAt: { $gt: new Date() }
      },
      {
        $set: { passwordHash },
        $unset: {
          passwordResetTokenHash: 1,
          passwordResetExpiresAt: 1
        },
        $inc: { sessionVersion: 1 }
      },
      {
        returnDocument: 'after',
        runValidators: true
      }
    ).select("_id");

    if (!updatedUser) {
      return res.status(400).json({
        success: false,
        message: "The reset link is invalid or expired, or the password does not meet the requirements."
      });
    }

    await recordAuthSecurityEvent(req, {
      eventType: "password_reset_completed",
      severity: "warning",
      outcome: "success",
      userId: updatedUser._id,
      message: "Password reset completed successfully."
    });

    await recordAuthSecurityEvent(req, {
      eventType: "session_revoked",
      severity: "info",
      outcome: "success",
      userId: updatedUser._id,
      message: "Existing sessions invalidated after password reset."
    });

    return res.status(200).json({
      success: true,
      message: "Your password has been reset. Sign in using your new password."
    });
  } catch (error) {
    console.error("Password reset failed:", error.message);
    return res.status(500).json({
      success: false,
      message: "Unable to reset your password right now. Please try again later."
    });
  }
});


/*
 * POST /api/auth/register
 */
router.post("/register", async (req, res) => {
  try {
    const platformSettings = await PlatformSetting.findOne({ key: "platform" }).lean();
    if (platformSettings && (platformSettings.maintenanceMode || !platformSettings.registrationEnabled)) {
      return res.status(503).json({
        success: false,
        message: platformSettings.maintenanceMode
          ? "Registration is temporarily unavailable while the platform is under maintenance."
          : "New account registration is temporarily disabled."
      });
    }
    const firstName = normalizeText(req.body.firstName);
    const lastName = normalizeText(req.body.lastName);
    const username = normalizeText(req.body.username).toLowerCase();
    const email = normalizeText(req.body.email).toLowerCase();
    const phone = normalizeText(req.body.phone);
    const sponsorUsername = normalizeText(
      req.body.sponsorUsername || ""
    ).toLowerCase();
    const password = req.body.password;
    const termsAccepted = req.body.termsAccepted;
    const selectedService = normalizeText(req.body.selectedService || "").toLowerCase();
    const allowedServices = [
      "transcription",
      "note-taking",
      "data-entry",
      "academic-writing"
    ];

    if (selectedService && !allowedServices.includes(selectedService)) {
      return res.status(400).json({
        success: false,
        message: "Choose a valid PrimeTask service."
      });
    }

    if (
      !firstName ||
      !lastName ||
      !username ||
      !email ||
      !phone ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Complete all required fields."
      });
    }

    if (firstName.length > 60 || lastName.length > 60) {
      return res.status(400).json({
        success: false,
        message: "Names must not exceed 60 characters."
      });
    }

    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      return res.status(400).json({
        success: false,
        message:
          "Username must contain 3–30 characters using letters, numbers, or underscores."
      });
    }

    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address."
      });
    }

    if (phone.length < 7 || phone.length > 25) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid phone number."
      });
    }

    if (password.length < 6 || password.length > 72) {
      return res.status(400).json({
        success: false,
        message: "Password must contain 6–72 characters."
      });
    }

    if (termsAccepted !== true) {
      return res.status(400).json({
        success: false,
        message: "You must accept the terms and privacy policy."
      });
    }

    let sponsor = null;

    if (sponsorUsername) {
      if (!/^[a-z0-9_]{3,30}$/.test(sponsorUsername)) {
        return res.status(400).json({
          success: false,
          message: "The sponsor username in this link is invalid."
        });
      }

      sponsor = await User.findOne({
        username: sponsorUsername,
        status: { $in: ["active", "inactive"] }
      }).select("_id username");

      if (!sponsor) {
        return res.status(400).json({
          success: false,
          message: "That sponsor username does not belong to an active account."
        });
      }
    }

    const existingUser = await User.findOne({
      $or: [{ email }, { username }]
    }).lean();

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "That email or username is already registered."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = await User.create({
      firstName,
      lastName,
      username,
      email,
      phone,
      passwordHash,
      marketingEmailOptIn: req.body.marketingEmailOptIn === true,
      marketingEmailOptInAt: req.body.marketingEmailOptIn === true ? new Date() : null,
      inAppNotificationSubscription: createInAppNotificationSubscription(),
      selectedService: selectedService || null,
      referredBy: sponsor ? sponsor._id : null
    });

    return res.status(201).json({
      success: true,
      message: "Account created. You can now sign in.",
      user: publicUser(user)
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "That email or username is already registered."
      });
    }

    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: "Some registration details are invalid."
      });
    }

    console.error("Registration error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Registration failed. Please try again later."
    });
  }
});

/*
 * POST /api/auth/login
 */
router.post("/login", async (req, res) => {
  res.set("Cache-Control", "no-store");

  try {
    const portal = normalizeText(req.body?.portal).toLowerCase();
    const operatorLogin = portal === "operator";
    const identifier = normalizeText(
      operatorLogin ? req.body?.email : req.body?.identifier
    ).toLowerCase();
    const password = req.body.password;
    // All account sessions are server-revocable and have no time-based expiry.

    if (
      !identifier ||
      (operatorLogin && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)) ||
      typeof password !== "string" ||
      password.length > 72
    ) {
      return res.status(400).json({
        success: false,
        message: operatorLogin
          ? "Enter your administrator email and password."
          : "Enter your username or email and password."
      });
    }

    const user = await User.findOne(operatorLogin
      ? { email: identifier }
      : { $or: [{ email: identifier }, { username: identifier }] }
    ).select("+passwordHash");

    if (!user) {
      await recordAuthSecurityEvent(req, {
        eventType: "login_failed",
        severity: "warning",
        outcome: "denied",
        message: "Login rejected."
      });

      return res.status(401).json({
        success: false,
        message: "Invalid login details."
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.passwordHash
    );

    if (!passwordMatches) {
      await recordAuthSecurityEvent(req, {
        eventType: "login_failed",
        severity: "warning",
        outcome: "denied",
        userId: user._id,
        message: "Login rejected."
      });

      return res.status(401).json({
        success: false,
        message: "Invalid login details."
      });
    }

    if (operatorLogin && !matchesOperatorCredentials(user, {
      email: identifier
    })) {
      await recordAuthSecurityEvent(req, {
        eventType: "login_failed",
        severity: "warning",
        outcome: "denied",
        userId: user._id,
        message: "Operator login rejected because the account is not authorized."
      });
      return res.status(401).json({ success: false, message: "Invalid operator login details." });
    }

    if (user.status !== "active") {
      const message = user.status === "suspended"
        ? "This account has been suspended."
        : "This account is inactive and requires activation.";

      await recordAuthSecurityEvent(req, {
        eventType: "login_failed",
        severity: "warning",
        outcome: "denied",
        userId: user._id,
        message: "Login rejected because the account is not active."
      });

      return res.status(403).json({
        success: false,
        message
      });
    }

    let deviceAccess;

    try {
      deviceAccess = await deviceAccessService.authorizeLoginDevice(
        req,
        res,
        user
      );
    } catch (deviceError) {
      console.error("Device authorization failed:", {
        name: deviceError?.name,
        code: deviceError?.code,
        message: deviceError?.message
      });
      return res.status(503).json({
        success: false,
        message: "Device security verification is temporarily unavailable."
      });
    }

    if (!deviceAccess.allowed) {
      return res.status(deviceAccess.status || 403).json({
        success: false,
        code: deviceAccess.code || "DEVICE_ACCESS_DENIED",
        message: deviceAccess.message || "This browser is not authorized."
      });
    }

    user.lastLoginAt = new Date();
    await user.save();

    const eventRecorded = await recordAuthSecurityEvent(req, {
      eventType: "login_success",
      severity: "info",
      outcome: "success",
      userId: user._id,
      message: "User login successful."
    });

    if (!eventRecorded) {
      return res.status(503).json({
        success: false,
        message: "Sign-in is temporarily unavailable. Please try again."
      });
    }

    const tokenId = crypto.randomUUID();
    await UserSession.create({
      userId: user._id,
      tokenId,
      deviceId: deviceAccess.deviceId,
      ipAddress: req.ip || null,
      userAgent: String(req.get("user-agent") || "").slice(0, 1000) || null
    });
    const device = await Device.findById(deviceAccess.deviceId).select("deviceLabel platform browser").lean();
    await createAccountNotification({
      recipientId: user._id,
      type: "account_security",
      title: "New Login Detected",
      body: `A new login to your PrimeTask account was detected from ${device?.deviceLabel || device?.browser || "an authorized device"}. Location: unavailable.`,
      category: "security",
      url: "/dashboard/profile.html",
      dedupeKey: `login:${tokenId}`,
      priority: "high",
      metadata: { deviceId: String(deviceAccess.deviceId), deviceName: device?.deviceLabel || device?.browser || "Authorized device", location: null, sessionId: tokenId },
      session: null
    });
    const token = createToken(user, {
      tokenId,
      deviceId: deviceAccess.deviceId
    });

    setSessionCookie(req, res, token);

    const redirectUrl = operatorLogin
      ? (user.role === "notes_operator"
        ? "/dashboard/services/note-taking/admin/"
        : "/dashboard/admin/Keith/keith")
      : "/dashboard/index.html";

    return res.json({
      success: true,
      message: "Login successful.",
      user: publicUser(user),
      redirectUrl
    });
  } catch (error) {
    console.error("Login error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Login failed. Please try again later."
    });
  }
});

/*
 * POST /api/auth/logout
 */
router.post("/logout", async (req, res) => {
  res.set("Cache-Control", "no-store");

  const token = req.cookies?.[COOKIE_NAME];

  if (token) {
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET, {
        issuer: "primetask-workspace",
        audience: "primetask-workspace-users"
      });

      if (payload.jti) {
        await UserSession.updateOne(
          { userId: payload.sub, tokenId: payload.jti, revokedAt: null },
          { $set: { revokedAt: new Date(), revokedReason: "User sign-out" } }
        );
      }

      await recordAuthSecurityEvent(req, {
        eventType: "logout",
        severity: "info",
        outcome: "success",
        userId: payload.sub,
        message: "User signed out."
      });
    } catch (error) {
      // Invalid or expired sessions must still be cleared.
      if (error.name !== "JsonWebTokenError" && error.name !== "TokenExpiredError" && error.name !== "NotBeforeError") {
        console.error("Session revocation on logout failed:", error.message);
        return res.status(503).json({ success: false, message: "Sign-out could not be confirmed. Please retry." });
      }
    }
  }

    res.clearCookie(COOKIE_NAME, cookieOptions(req));
    require("../services/deviceCredentialService").clearDeviceCookie(res, req);

  return res.json({
    success: true,
    message: "You have been signed out."
  });
});

/*
 * GET /api/auth/me
 */
router.get("/me", requireAuth, async (req, res) => {
  try {
    return res.json({
      success: true,
      user: publicUser(req.user)
    });
  } catch (error) {
    console.error("Session check error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to verify your session."
    });
  }
});

module.exports = router;
