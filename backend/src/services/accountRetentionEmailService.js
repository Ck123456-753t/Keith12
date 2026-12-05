"use strict";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
}

async function sendRetentionEmail({ kind, user, deletionDate }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const publicSiteUrl = process.env.PUBLIC_SITE_URL;
  if (!apiKey || !from || !publicSiteUrl) throw new Error("Resend or public-site email configuration is missing.");
  const base = new URL(publicSiteUrl);
  if (!["http:", "https:"].includes(base.protocol) || (process.env.NODE_ENV === "production" && base.protocol !== "https:")) throw new Error("PUBLIC_SITE_URL must be a valid HTTPS URL in production.");
  const activationUrl = new URL("/dashboard/membership", base).toString();
  const name = `${user.firstName || ""} ${user.lastName || ""}`.trim() || "there";
  const registrationDate = new Date(user.createdAt).toISOString().slice(0, 10);
  const deletion = new Date(deletionDate).toISOString().slice(0, 10);
  const final = kind === "final";
  const subject = final
    ? "Final Notice: Your PrimeTask Workspace Account Has Been Deleted"
    : "Important: Your PrimeTask Workspace Account Is Scheduled for Deletion";
  const text = final
    ? `Dear ${name},\n\nThis is to inform you that your PrimeTask Workspace account has been deleted in accordance with our 45-Day Inactive Membership Account Retention Policy.\n\nOur records indicated that your account had no qualifying active membership within the 45-day membership activation period. You were previously notified about the scheduled deletion on Day 20. As no qualifying active membership was activated before the retention deadline, your account has now been deleted.\n\nACCOUNT DETAILS\nAccount holder: ${name}\nRegistered email: ${user.email}\nRegistration date: ${registrationDate}\nDeletion date: ${deletion}\nReason: No active membership within 45 days.\n\nYour access to PrimeTask Workspace services has been discontinued. Any financial records or outstanding obligations that must legally or operationally be retained will be handled in accordance with applicable retention requirements.\n\nThank you for your interest in PrimeTask Workspace.\n\nPrimeTask Workspace\nCreating Opportunities and Delivering Excellence\nWork, Earn & Grow.`
    : `Dear ${name},\n\nWe hope you are doing well.\n\nOur records indicate that your PrimeTask Workspace account does not currently have an active membership. PrimeTask Workspace operates on a membership-based participation model. To maintain an active account and continue accessing our workspace services, users are required to obtain an eligible membership.\n\nYOUR ACCOUNT IS SCHEDULED FOR AUTOMATIC DELETION AFTER 45 DAYS WITHOUT AN ACTIVE MEMBERSHIP.\n\nIf you do not activate an eligible membership within this period, your account will be automatically deleted in accordance with our account retention policy.\n\nWHAT YOU NEED TO KNOW:\n- Your account remains available during the 45-day period.\n- You can activate an eligible membership before the deletion deadline.\n- If no qualifying membership is activated, your account will be automatically deleted.\n- Once deleted, access to your account and associated services will be discontinued, subject to applicable data retention obligations.\n\nACCOUNT DETAILS:\nAccount holder: ${name}\nRegistered email: ${user.email}\nRegistration date: ${registrationDate}\nMembership status: No active membership\nScheduled deletion date: ${deletion}\n\nIf you have already activated a membership, please disregard this notification.\n\nActivate membership: ${activationUrl}\n\nThank you for your interest in PrimeTask Workspace.\n\nPrimeTask Workspace\nCreating Opportunities and Delivering Excellence\nWork, Earn & Grow.`;
  const greeting = `Dear ${escapeHtml(name)},`;
  const body = final
    ? `<p>This is to inform you that your PrimeTask Workspace account has been deleted in accordance with our 45-Day Inactive Membership Account Retention Policy.</p><p>Our records indicated that your account had no qualifying active membership within the 45-day membership activation period. You were previously notified on Day 20. As no qualifying membership was activated before the deadline, your account has now been deleted.</p><h2>Account details</h2><p>Account holder: ${escapeHtml(name)}<br>Registered email: ${escapeHtml(user.email)}<br>Registration date: ${registrationDate}<br>Deletion date: ${deletion}<br>Reason: No active membership within 45 days.</p><p>Your access to PrimeTask Workspace services has been discontinued. Financial records or outstanding obligations that must be retained will be handled in accordance with applicable requirements.</p>`
    : `<p>We hope you are doing well.</p><p>Our records indicate that your PrimeTask Workspace account does not currently have an active membership. PrimeTask Workspace operates on a membership-based participation model. To maintain an active account and continue accessing our workspace services, users are required to obtain an eligible membership.</p><p style="padding:18px;background:#fff7ed;border-left:4px solid #f59e0b;font-weight:bold">YOUR ACCOUNT IS SCHEDULED FOR AUTOMATIC DELETION AFTER 45 DAYS WITHOUT AN ACTIVE MEMBERSHIP.</p><p>Your account remains available during this period. Activate an eligible membership before the deadline to keep your account.</p><h2>Account details</h2><p>Account holder: ${escapeHtml(name)}<br>Registered email: ${escapeHtml(user.email)}<br>Registration date: ${registrationDate}<br>Membership status: No active membership<br>Scheduled deletion date: ${deletion}</p><p style="text-align:center;margin:28px"><a href="${escapeHtml(activationUrl)}" style="display:inline-block;padding:14px 22px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px;font-weight:bold">Activate membership</a></p><p>If you have already activated a membership, please disregard this notification.</p>`;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json",
      "Idempotency-Key": `ptw-retention-${String(user._id)}-${kind}`
    },
    body: JSON.stringify({ from, to: [user.email], subject, text, html: `<div style="margin:0;padding:32px 16px;background:#f1f5f9;font-family:Arial,sans-serif;color:#172033"><div style="max-width:620px;margin:auto;background:white;border:1px solid #dbe3ee;border-radius:12px;overflow:hidden"><header style="padding:24px 30px;background:#0b1426;color:white"><div style="color:#60a5fa;font-size:12px;letter-spacing:2px;font-weight:bold">PRIMETASK WORKSPACE</div></header><main style="padding:28px 30px;line-height:1.65"><p>${greeting}</p>${body}<p>Thank you for your interest in PrimeTask Workspace.</p><p style="margin-top:28px;color:#64748b;font-size:13px">PrimeTask Workspace<br>Creating Opportunities and Delivering Excellence<br>Work, Earn &amp; Grow.</p></main></div></div>` })
  });
  if (!response.ok) throw new Error(`Resend rejected retention email (HTTP ${response.status}): ${(await response.text().catch(() => "")).slice(0, 300)}`);
  return true;
}

module.exports = { sendRetentionEmail };