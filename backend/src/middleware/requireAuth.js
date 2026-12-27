const jwt = require("jsonwebtoken");
const User = require("../models/User");
const UserSession = require("../models/UserSession");
const deviceAccessService = require("../services/deviceAccessService");
const {
  cookieOptions,
  PERSISTENT_SESSION_COOKIE_MAX_AGE
} = require("../services/authCookiePolicy");

function clearSessionCookie(req, res) {
  res.clearCookie("ptw_session", cookieOptions(req));
}

module.exports = async function requireAuth(req, res, next) {
  res.set("Cache-Control", "no-store");

  // A trusted upstream portal guard may already have authenticated this
  // request. Never replace that database-backed identity with client input.
  if (req.authenticated === true && req.user?._id && req.user?.role) return next();

  const audioDebug = req.baseUrl === "/api/admin/transcription/assets" &&
    req.path === "/audio/signature";
  const audioStartedAt = Date.now();
  if (audioDebug) console.log("[audio-signature-debug] authentication entered");

  try {
    const token = req.cookies?.ptw_session;
    if (audioDebug) {
      console.log("[audio-signature-debug] session cookie present:", Boolean(token));
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Please sign in to continue."
      });
    }

    const payload = jwt.verify(token, process.env.JWT_SECRET, {
      issuer: "primetask-workspace",
      audience: "primetask-workspace-users"
    });

    if (audioDebug) console.log("[audio-signature-debug] MongoDB lookup started");
    const user = await User.findById(payload.sub)
      .select("_id role status firstName lastName username email phone profilePictureUrl sessionVersion");
    if (audioDebug) {
      console.log("[audio-signature-debug] MongoDB lookup finished", {
        elapsedMs: Date.now() - audioStartedAt,
        userFound: Boolean(user),
        active: user?.status === "active"
      });
    }

    if (
      !user ||
      user.status !== "active" ||
      Number(payload.sv || 0) !== Number(user.sessionVersion || 0)
    ) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        success: false,
        message: "Your session is invalid or your account is inactive."
      });
    }

    if (!payload.jti || !payload.did) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        success: false,
        message: "Your session must be renewed. Please sign in again."
      });
    }

    const isLogout = req.method === "POST" && req.path === "/logout";
    const activeSession = isLogout
      ? null
      : await UserSession.findOne({
          userId: user._id,
          tokenId: payload.jti,
          revokedAt: null
        }).select("_id deviceId");

    if (isLogout) {
      req.user = user;
      req.authenticated = true;
      return next();
    }

    if (!activeSession) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        success: false,
        message: "Your session has been revoked. Please sign in again."
      });
    }

    let deviceAccess;

    try {
      deviceAccess = await deviceAccessService.authorizeRequestDevice(req, user, res);
    } catch (deviceError) {
      console.error("Protected-request device verification failed.");
      return res.status(503).json({
        success: false,
        message: "Device security verification is temporarily unavailable."
      });
    }

    if (!deviceAccess.allowed) {
      clearSessionCookie(req, res);
      return res.status(deviceAccess.status || 403).json({
        success: false,
        code: deviceAccess.code || "DEVICE_ACCESS_DENIED",
        message: deviceAccess.message || "This browser is not authorized."
      });
    }

    if (
      String(deviceAccess.deviceId) !== String(activeSession.deviceId) ||
      String(payload.did) !== String(activeSession.deviceId)
    ) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        success: false,
        message: "Your session is not bound to this device. Please sign in again."
      });
    }

    await UserSession.updateOne(
      { _id: activeSession._id, revokedAt: null },
      { $set: { lastSeenAt: new Date() } }
    );
    res.cookie("ptw_session", token, cookieOptions(req, {
      maxAge: PERSISTENT_SESSION_COOKIE_MAX_AGE
    }));

    req.user = user;
    req.authenticated = true;
    req.authSession = activeSession;
    req.deviceId = deviceAccess.deviceId;
    next();
  } catch (error) {
    if (
      error.name === "JsonWebTokenError" ||
      error.name === "TokenExpiredError"
    ) {
      clearSessionCookie(req, res);
      return res.status(401).json({
        success: false,
        message: "Your session has expired. Please sign in again."
      });
    }

    console.error("Authentication middleware error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Authentication could not be verified."
    });
  }
};
