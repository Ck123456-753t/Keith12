"use strict";

const templates = {
  wallet_topup_success: {
    title: "Wallet Top-Up Successful",
    body: "Your wallet has been topped up with {currency} {amount}. Your new wallet balance is {currency} {wallet_balance}.",
    category: "payments", url: "/dashboard/wallet.html", priority: "normal"
  },
  wallet_topup_failed: {
    title: "Wallet Top-Up Failed",
    body: "Your wallet top-up of {currency} {amount} was unsuccessful. {failure_reason}. Your available balance remains {currency} {wallet_balance}.",
    category: "payments", url: "/dashboard/wallet.html", priority: "high"
  },
  withdrawal_requested: {
    title: "Withdrawal Request Received",
    body: "Your withdrawal request of {currency} {amount} has been received and is awaiting approval.",
    category: "payments", url: "/dashboard/wallet.html", priority: "normal"
  },
  withdrawal_approved: {
    title: "Withdrawal Approved",
    body: "Your withdrawal of {currency} {amount} has been approved. Your remaining wallet balance is {currency} {wallet_balance}.",
    category: "payments", url: "/dashboard/wallet.html", priority: "normal"
  },
  withdrawal_completed: {
    title: "Withdrawal Successful",
    body: "{currency} {amount} has been successfully sent to your registered payment account.",
    category: "payments", url: "/dashboard/transactions.html", priority: "normal"
  },
  withdrawal_rejected: {
    title: "Withdrawal Rejected",
    body: "Your withdrawal request of {currency} {amount} was rejected. Reason: {reason}.",
    category: "payments", url: "/dashboard/wallet.html", priority: "high"
  },
  transcription_new_job: {
    title: "New Transcription Opportunity",
    body: "A new transcription job is available. Job #{job_id}. Expected earnings: {currency} {amount}.",
    category: "work", url: "/dashboard/services/transcription/available-jobs.html", priority: "normal"
  },
  transcription_assigned: {
    title: "Transcription Job Assigned",
    body: "You have been assigned transcription job #{job_id}, worth {currency} {amount}. Deadline: {deadline}.",
    category: "work", url: "/dashboard/services/transcription/my-jobs.html", priority: "high"
  },
  transcription_approved: {
    title: "Transcription Job Approved 🎉",
    body: "Your transcription job has been successfully reviewed and approved. {currency} {amount} has been credited to your wallet. Your current wallet balance is {currency} {wallet_balance}. Have a great {time_of_day}!",
    category: "work", url: "/dashboard/services/transcription/wallet.html", priority: "normal"
  },
  transcription_rejected: {
    title: "Transcription Needs Revision",
    body: "Your transcription job #{job_id} was rejected. Reason: {reason}. You have one hour to resubmit.",
    category: "work", url: "/dashboard/services/transcription/my-jobs.html", priority: "high"
  },
  notes_new_assignment: {
    title: "New Note-Taking Assignment",
    body: "You have a new note-taking opportunity worth {currency} {amount}. Deadline: {deadline}.",
    category: "work", url: "/dashboard/services/note-taking/dashboard.html", priority: "normal"
  },
  notes_approved: {
    title: "Note-Taking Job Approved 🎉",
    body: "Your note-taking job has been successfully reviewed and approved. {currency} {amount} has been credited to your wallet. Your current wallet balance is {currency} {wallet_balance}. Have a great {time_of_day}!",
    category: "work", url: "/dashboard/services/note-taking/dashboard.html", priority: "normal"
  },
  notes_rejected: {
    title: "Notes Returned for Revision",
    body: "Your notes were rejected. Reason: {reason}. You have one hour to submit corrections.",
    category: "work", url: "/dashboard/services/note-taking/dashboard.html", priority: "high"
  },
  academic_assigned: {
    title: "New Academic Writing Assignment",
    body: "You have received a new assignment worth {currency} {amount}. Deadline: {deadline}.",
    category: "work", url: "/dashboard/services/academic-writing/", priority: "normal"
  },
  academic_submitted: {
    title: "Submission Received",
    body: "Your work #{work_id} has been successfully submitted and is awaiting evaluation.",
    category: "work", url: "/dashboard/services/academic-writing/", priority: "normal"
  },
  academic_approved: {
    title: "Academic Writing Job Approved 🎉",
    body: "Your academic writing job has been successfully reviewed and approved. {currency} {amount} has been credited to your wallet. Your current wallet balance is {currency} {wallet_balance}. Have a great {time_of_day}!",
    category: "work", url: "/dashboard/wallet.html", priority: "normal"
  },
  academic_rejected: {
    title: "Work Rejected - Action Required",
    body: "Your submission was rejected. Reason: {reason}. You have ONE HOUR to correct and resubmit. Deadline: {resubmission_deadline}.",
    category: "work", url: "/dashboard/services/academic-writing/", priority: "critical"
  },
  academic_reminder: {
    title: "Resubmission Deadline Approaching",
    body: "You have {minutes_remaining} minutes remaining to resubmit your rejected work.",
    category: "work", url: "/dashboard/services/academic-writing/", priority: "high"
  },
  academic_expired: {
    title: "Resubmission Window Closed",
    body: "Your one-hour resubmission window has expired. Contact support or an authorized administrator if an extension is required.",
    category: "work", url: "/dashboard/services/academic-writing/", priority: "high"
  },
  message_private: {
    title: "New Message from {sender_name}",
    body: "{sender_name} sent you a message: {message_preview}.",
    category: "messages", url: "/dashboard/chat.html", priority: "normal"
  },
  message_group: {
    title: "New Group Message",
    body: "{sender_name} sent a message in {group_name}.",
    category: "messages", url: "/dashboard/chat.html", priority: "normal"
  },
  message_mention: {
    title: "You Were Mentioned",
    body: "{sender_name} mentioned you in {group_name}.",
    category: "messages", url: "/dashboard/chat.html", priority: "high"
  },
  announcement: {
    title: "New PrimeTask Announcement",
    body: "{announcement_title}. {announcement_summary}.",
    category: "announcements", url: "/dashboard/announcements.html", priority: "normal"
  },
  login_new: {
    title: "New Login Detected",
    body: "A new login to your PrimeTask account was detected from {device_name}. Location: {location}.",
    category: "security", url: "/dashboard/profile.html", priority: "high"
  },
  device_transfer_approved: {
    title: "Device Transfer Approved",
    body: "Your device transfer request has been approved. You can now access your account on the authorized device.",
    category: "security", url: "/dashboard/profile.html", priority: "high"
  },
  task_available: {
    title: "New Task Available",
    body: "A new task has been added to your workspace: {task_title}.",
    category: "work", url: "/dashboard/services/", priority: "normal"
  },
  payment_received: {
    title: "Payment Received",
    body: "You have received {currency} {amount}. Your new wallet balance is {currency} {wallet_balance}.",
    category: "payments", url: "/dashboard/wallet.html", priority: "normal"
  },
  refund_processed: {
    title: "Refund Processed",
    body: "A refund of {currency} {amount} has been processed. Your wallet balance is now {currency} {wallet_balance}.",
    category: "payments", url: "/dashboard/transactions.html", priority: "normal"
  }
};

function escapeTemplateValue(value) {
  return String(value ?? "").replace(/[<>\u0000-\u001f]/g, " ").trim().slice(0, 500);
}

function renderNotificationTemplate(key, values = {}, locale = "en") {
  const template = templates[key];
  if (!template) throw new Error(`Unknown notification template: ${key}`);
  const hour = new Date().getHours();
  const timeOfDay = hour < 12 ? "morning" : hour < 17 ? "afternoon" : "evening";
  const normalized = { currency: "KSh", time_of_day: timeOfDay, ...values };
  const interpolate = text => text.replace(/\{([a-z_]+)\}/gi, (_match, name) =>
    escapeTemplateValue(normalized[name]) || "—"
  );
  return {
    title: interpolate(template.title),
    body: interpolate(template.body),
    category: template.category,
    url: template.url,
    priority: template.priority,
    locale: typeof locale === "string" && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(locale)
      ? locale
      : "en"
  };
}

module.exports = { renderNotificationTemplate, templates };