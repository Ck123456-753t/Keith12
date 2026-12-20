"use strict";

const jwt = require("jsonwebtoken");
const User = require("../models/User");
const FounderSession = require("../models/FounderSession");
const deviceAccessService = require("../services/deviceAccessService");
const {
  cookieOptions,
  PERSISTENT_SESSION_COOKIE_MAX_AGE
} = require("../services/authCookiePolicy");

const COOKIE_NAME = "ptw_founder_session";

function createRequireFounderAuth({ UserModel = User, SessionModel = FounderSession, deviceService = deviceAccessService } = {}) {
  return async function requireFounderAuth(req, res, next) {
    try {
      const token = req.cookies?.[COOKIE_NAME];
      if (!token) return res.status(401).json({ success: false, message: "Founder sign-in is required." });

      const payload = jwt.verify(token, process.env.JWT_SECRET, {
        issuer: "primetask-founder-hq",
        audience: "primetask-founder-hq"
      });
      const user = await UserModel.findById(payload.sub)
        .select("_id role status firstName lastName username email phone profilePictureUrl createdAt sessionVersion");

      // The database role, not token claims or an operational-admin role, is authoritative.
      if (!user || user.role !== "founder" || user.status !== "active" ||
          Number(payload.sv || 0) !== Number(user.sessionVersion || 0)) {
        return res.status(403).json({ success: false, message: "Founder access is not authorized." });
      }

      if (!payload.jti) return res.status(401).json({ success: false, message: "Founder session is invalid." });
      const isLogout = req.method === "POST" && req.originalUrl?.split("?")[0].endsWith("/auth/logout");
      const sessionRecord = isLogout
        ? null
        : await SessionModel.findOne({
            founderId: user._id,
            tokenId: payload.jti,
            revokedAt: null
          }).select("_id lastSeenAt");
      if (!isLogout && !sessionRecord) return res.status(401).json({ success: false, message: "Founder session is revoked." });
      if (isLogout) {
        req.user = user;
        req.authenticated = true;
        return next();
      }
      if (!sessionRecord.lastSeenAt || Date.now() - new Date(sessionRecord.lastSeenAt).getTime() > 5 * 60 * 1000) {
        await SessionModel.updateOne(
          { _id: sessionRecord._id, revokedAt: null },
          { $set: { lastSeenAt: new Date() } }
        );
      }

      const device = await deviceService.authorizeRequestDevice(req, user, res);
      if (!device?.allowed) {
        return res.status(device?.status || 403).json({
          success: false,
          code: device?.code || "DEVICE_ACCESS_DENIED",
          message: device?.message || "This browser is not authorized."
        });
      }

      res.cookie(COOKIE_NAME, token, cookieOptions(req, {
        maxAge: PERSISTENT_SESSION_COOKIE_MAX_AGE
      }));

      req.user = user;
      req.authenticated = true;
      return next();
    } catch (error) {
      if (["JsonWebTokenError", "TokenExpiredError", "NotBeforeError"].includes(error?.name)) {
        return res.status(401).json({ success: false, message: "Founder session is invalid." });
      }
      console.error("Founder authentication verification failed:", error?.message);
      return res.status(503).json({ success: false, message: "Founder access verification is temporarily unavailable." });
    }
  };
}

function csrfProtection(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const cookie = req.cookies?.ptw_founder_csrf;
  const header = req.get("x-founder-csrf");
  if (typeof cookie !== "string" || typeof header !== "string" || cookie.length < 32 || cookie !== header) {
    return res.status(403).json({ success: false, message: "Founder CSRF verification failed." });
  }
  return next();
}

module.exports = { COOKIE_NAME, createRequireFounderAuth, csrfProtection };