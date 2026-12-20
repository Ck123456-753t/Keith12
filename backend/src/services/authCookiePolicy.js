"use strict";

const DEFAULT_PRODUCTION_COOKIE_DOMAIN = ".primetaskworkspace.com";
const PORTAL_ROOT_DOMAIN = "primetaskworkspace.com";
const PORTAL_HOSTS = new Set([
  "primetaskworkspace.com",
  "www.primetaskworkspace.com",
  "operator.primetaskworkspace.com"
]);
// Renewed on authenticated requests, so this rolling browser-cookie lifetime
// does not impose server-side expiration on an active session.
const PERSISTENT_SESSION_COOKIE_MAX_AGE = 400 * 24 * 60 * 60 * 1000;

function requestOriginHost(req) {
  // Use the host through which the browser reached the API. Vercel's external
  // rewrite preserves the browser URL and forwards its host; a direct API
  // request instead exposes the Render host and must not get a portal domain.
  const forwardedHost = String(
    req?.get?.("x-forwarded-host") || req?.headers?.["x-forwarded-host"] || ""
  ).split(",")[0].trim();
  const requestHost = String(
    req?.get?.("host") || req?.headers?.host || ""
  ).split(",")[0].trim();
  const host = forwardedHost || requestHost;

  if (!host) return "";

  try {
    return new URL(`https://${host}`).hostname.toLowerCase();
  } catch {
    return "";
  }
}

function isPrimeTaskPortalHost(hostname) {
  return PORTAL_HOSTS.has(String(hostname || "").toLowerCase());
}

function cookieDomainForRequest(req, env = process.env) {
  if (env.NODE_ENV !== "production") return undefined;

  const hostname = requestOriginHost(req);
  if (!PORTAL_HOSTS.has(hostname)) return undefined;

  const configured = String(
    env.PTW_COOKIE_DOMAIN || DEFAULT_PRODUCTION_COOKIE_DOMAIN
  ).trim().toLowerCase();
  const domain = configured.replace(/^\./, "");

  if (domain !== PORTAL_ROOT_DOMAIN) return undefined;

  if (!/^(?:[a-z0-9]+(?:-[a-z0-9]+)?\.)*[a-z0-9]+(?:-[a-z0-9]+)?$/.test(domain)) {
    return undefined;
  }

  if (hostname !== domain && !hostname.endsWith(`.${domain}`)) {
    return undefined;
  }

  return `.${domain}`;
}

function cookieOptions(req, { maxAge, env = process.env } = {}) {
  const production = env.NODE_ENV === "production";
  const options = {
    httpOnly: true,
    secure: production,
    sameSite: "lax",
    path: "/"
  };
  const domain = cookieDomainForRequest(req, env);

  if (domain) options.domain = domain;
  if (Number.isFinite(maxAge)) options.maxAge = maxAge;

  return options;
}

module.exports = {
  DEFAULT_PRODUCTION_COOKIE_DOMAIN,
  PORTAL_ROOT_DOMAIN,
  PORTAL_HOSTS,
  PERSISTENT_SESSION_COOKIE_MAX_AGE,
  isPrimeTaskPortalHost,
  cookieDomainForRequest,
  cookieOptions
};