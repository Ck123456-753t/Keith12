export const RETENTION_NOTICE = "Your conversations are automatically deleted after 3 days of inactivity.";
export function expiryLabel(expiresAt, now = Date.now()) {
  const expires = Date.parse(expiresAt);
  if (!Number.isFinite(expires)) return "Expiry not provided by server";
  const remaining = expires - now;
  if (remaining <= 0) return "Expired — awaiting server removal";
  const hours = Math.floor(remaining / 3600000);
  return hours < 1 ? "Expires in less than an hour" : `Expires in ${hours} hour${hours === 1 ? "" : "s"}`;
}
export function isExpired(conversation, now = Date.now()) { const time = Date.parse(conversation?.expiresAt); return Number.isFinite(time) && time <= now; }