"use strict";

const { sendEmail } = require("./emailDeliveryService");

const CONFIGURATION_ERROR_CODE = "RETENTION_EMAIL_CONFIGURATION_MISSING";

function configurationError(message) {
  const error = new Error(message);
  error.code = CONFIGURATION_ERROR_CODE;
  error.retryable = true;
  error.configuration = true;
  return error;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

async function sendRetentionEmail({ kind, user, deletionDate }) {
  const publicSiteUrl = process.env.PUBLIC_SITE_URL;
  if (!publicSiteUrl) throw configurationError("PUBLIC_SITE_URL must be configured for retention email delivery.");
  let base;
  try {
    base = new URL(publicSiteUrl);
  } catch {
    throw configurationError("PUBLIC_SITE_URL must be a valid URL.");
  }
  if (!["http:", "https:"].includes(base.protocol) || (process.env.NODE_ENV === "production" && base.protocol !== "https:")) {
    throw configurationError("PUBLIC_SITE_URL must be a valid HTTPS URL in production.");
  }
  const activationUrl = new URL("/dashboard/membership", base).toString();
  const name = `${user.firstName || ""} ${user.lastName || ""}`.trim() || "there";
  const registrationDate = new Date(user.createdAt).toISOString().slice(0, 10);
  const deletion = new Date(deletionDate).toISOString().slice(0, 10);
  const final = kind === "final";
  const subject = final
    ? "Final Notice: Your PrimeTask Workspace Account Retention Process Is Underway"
    : "Important: Your PrimeTask Workspace Account Is Scheduled for Deletion";
  const text = final
    ? `Dear ${name},\n\nThis is a final account-retention notice. Your account has reached the 45-day inactive-membership retention deadline, and the retention process is now being executed. This notice is sent before deactivation and anonymization; your account has not yet been deactivated when this message is issued.\n\nAn active membership or unresolved financial obligations and balances covered by our retention protections exclude an account from deactivation.\n\nACCOUNT DETAILS\nAccount holder: ${name}\nRegistered email: ${user.email}\nRegistration date: ${registrationDate}\nScheduled deactivation and anonymization date: ${deletion}\nReason: No active membership within 45 days.\n\nIf you believe you have an active membership or unresolved financial obligation, please contact PrimeTask Workspace support promptly.\n\nThank you for your interest in PrimeTask Workspace.\n\nPrimeTask Workspace\nCreating Opportunities and Delivering Excellence\nWork, Earn & Grow.`
    : `Dear ${name},\n\nWe hope you are doing well.\n\nOur records indicate that your PrimeTask Workspace account does not currently have an active membership. Your account is scheduled for deactivation and anonymization on ${deletion}, 45 days after registration, if no eligible active membership is obtained before that deadline.\n\nActivating an eligible membership before the scheduled date prevents the retention process. Accounts with unresolved financial obligations or balances covered by our retention protections are excluded from deactivation until those obligations are resolved.\n\nWHAT YOU NEED TO KNOW:\n- Your account remains available until the scheduled deadline, subject to applicable protections.\n- Activate an eligible membership before the deadline to prevent the retention process.\n- Accounts with unresolved financial obligations or protected balances are not deactivated by this process.\n\nACCOUNT DETAILS:\nAccount holder: ${name}\nRegistered email: ${user.email}\nRegistration date: ${registrationDate}\nMembership status: No active membership\nScheduled deactivation and anonymization date: ${deletion}\n\nIf you have already activated a membership, please disregard this notification.\n\nActivate membership: ${activationUrl}\n\nThank you for your interest in PrimeTask Workspace.\n\nPrimeTask Workspace\nCreating Opportunities and Delivering Excellence\nWork, Earn & Grow.`;
  const greeting = `Dear ${escapeHtml(name)},`;
  const body = final
    ? `<p>This is a final account-retention notice. Your account has reached the 45-day inactive-membership retention deadline, and the retention process is now being executed. This notice is sent before deactivation and anonymization; your account has not yet been deactivated when this message is issued.</p><p>An active membership or unresolved financial obligations and balances covered by our retention protections exclude an account from deactivation.</p><h2>Account details</h2><p>Account holder: ${escapeHtml(name)}<br>Registered email: ${escapeHtml(user.email)}<br>Registration date: ${registrationDate}<br>Scheduled deactivation and anonymization date: ${deletion}<br>Reason: No active membership within 45 days.</p><p>If you believe you have an active membership or unresolved financial obligation, please contact PrimeTask Workspace support promptly.</p>`
    : `<p>We hope you are doing well.</p><p>Our records indicate that your PrimeTask Workspace account does not currently have an active membership. Your account is scheduled for deactivation and anonymization on <strong>${deletion}</strong>, 45 days after registration, if no eligible active membership is obtained before that deadline.</p><p style="padding:18px;background:#fff7ed;border-left:4px solid #f59e0b;font-weight:bold">Activating an eligible membership before the scheduled date prevents the retention process.</p><p>Accounts with unresolved financial obligations or balances covered by our retention protections are excluded from deactivation until those obligations are resolved.</p><h2>Account details</h2><p>Account holder: ${escapeHtml(name)}<br>Registered email: ${escapeHtml(user.email)}<br>Registration date: ${registrationDate}<br>Membership status: No active membership<br>Scheduled deactivation and anonymization date: ${deletion}</p><p style="text-align:center;margin:28px"><a href="${escapeHtml(activationUrl)}" style="display:inline-block;padding:14px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Activate membership</a></p><p>If you have already activated a membership, please disregard this notification.</p>`;
  try {
    return await sendEmail({
      to: user.email,
      subject,
      text,
      html: `<div style="margin:0;padding:32px 16px;background:#f1f5f9;font-family:Arial,sans-serif;color:#172033"><div style="max-width:620px;margin:auto;background:white;border:1px solid #dbe3ee;border-radius:12px;overflow:hidden"><header style="padding:24px 30px;background:#0b1426;color:white"><div style="color:#60a5fa;font-size:12px;letter-spacing:2px;font-weight:bold">PRIMETASK WORKSPACE</div></header><main style="padding:28px 30px;line-height:1.65"><p>${greeting}</p>${body}<p>Thank you for your interest in PrimeTask Workspace.</p><p style="margin-top:28px;color:#64748b;font-size:13px">PrimeTask Workspace<br>Creating Opportunities and Delivering Excellence<br>Work, Earn &amp; Grow.</p></main></div></div>`,
      idempotencyKey: `ptw-retention-${String(user._id)}-${kind}`
    });
  } catch (error) {
    if (error?.configuration || error?.code === "EMAIL_DELIVERY_CONFIGURATION_MISSING") {
      throw configurationError(error.message);
    }
    throw error;
  }
}

module.exports = {
  sendRetentionEmail,
  CONFIGURATION_ERROR_CODE
};