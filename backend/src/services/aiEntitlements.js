"use strict";

const PLANS = new Set(["free", "personal", "professional", "business", "enterprise"]);
const Entitlement = require("../models/AIEntitlement");
const Usage = require("../models/AIUsage");
const Project = require("../models/AIProject");
const File = require("../models/AIFile");
const Account = require("../models/AIAccount");

function positiveLimit(value) {
  if (value === null || value === undefined || value === "") return 0;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new TypeError("Plan limits must be non-negative safe integers.");
  return n;
}
function loadPlans() {
  let raw = {};
  if (process.env.AI_PLANS_JSON) {
    try { raw = JSON.parse(process.env.AI_PLANS_JSON); }
    catch { throw new Error("AI_PLANS_JSON must contain valid JSON."); }
  }
  return Object.fromEntries([...PLANS].map(id => {
    const plan = raw[id] || {};
    if (id !== "free" && plan.enabled !== true) return [id, { id, enabled: false }];
    return [id, {
      id, enabled: plan.enabled !== false,
      monthlyRequestAllowance: positiveLimit(plan.monthlyRequestAllowance),
      monthlyTokenAllowance: positiveLimit(plan.monthlyTokenAllowance),
      models: Array.isArray(plan.models) ? plan.models.filter(x => typeof x === "string") : [],
      divisions: Array.isArray(plan.divisions) ? plan.divisions.filter(x => typeof x === "string") : [],
      fileStorageBytes: positiveLimit(plan.fileStorageBytes), projectLimit: positiveLimit(plan.projectLimit),
      maxRequestsPerMinute: positiveLimit(plan.maxRequestsPerMinute), restrictions: Array.isArray(plan.restrictions) ? plan.restrictions.filter(x => typeof x === "string") : []
    }];
  }));
}

async function getEntitlement(workspaceUserId) {
  let entitlement = await Entitlement.findOne({ workspaceUserId, status: "active", $or: [{ endsAt: null }, { endsAt: { $gt: new Date() } }] }).lean();
  if (!entitlement) {
    try { entitlement = await Entitlement.findOneAndUpdate({ workspaceUserId }, { $setOnInsert: { planId: "free", status: "active", source: "default" } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean(); }
    catch (error) { if (error.code !== 11000) throw error; entitlement = await Entitlement.findOne({ workspaceUserId }).lean(); }
  }
  if (entitlement?.endsAt && new Date(entitlement.endsAt) <= new Date()) return { ...entitlement, planId: "free", status: "active", source: "default", expired: true };
  return entitlement;
}

async function checkGeneration({ workspaceUserId, accountId, division, model, provider, inputTokens = 0 }) {
  const entitlement = await getEntitlement(workspaceUserId);
  const plan = loadPlans()[entitlement?.planId || "free"];
  if (!plan?.enabled || entitlement?.status !== "active") return { allowed: false, code: "AI_ENTITLEMENT_INACTIVE", message: "AI access is unavailable for this account." };
  if (plan.models.length && !plan.models.includes(model)) return { allowed: false, code: "AI_MODEL_NOT_ENTITLED", message: "The selected model is not available under this AI plan." };
  if (plan.divisions.length && !plan.divisions.includes(division)) return { allowed: false, code: "AI_DIVISION_NOT_ENTITLED", message: "This AI division is not available under this plan." };
  const now = new Date(); const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [totals, modelCount, providerCount, divisionCount, limits, modelTokens, providerTokens, divisionTokens, accountRequests] = await Promise.all([
    Usage.aggregate([{ $match: { accountId, requestedAt: { $gte: monthStart }, status: "succeeded" } }, { $group: { _id: null, requests: { $sum: 1 }, tokens: { $sum: { $add: ["$inputTokens", "$outputTokens"] } } } }]),
    Usage.countDocuments({ accountId, model, requestedAt: { $gte: monthStart }, status: "succeeded" }),
    Usage.countDocuments({ accountId, provider, requestedAt: { $gte: monthStart }, status: "succeeded" }),
    Usage.countDocuments({ accountId, division, requestedAt: { $gte: monthStart }, status: "succeeded" }),
    loadUsageLimits(),
    tokenTotal({ accountId, model, monthStart }), tokenTotal({ accountId, provider, monthStart }), tokenTotal({ accountId, division, monthStart }),
    Usage.countDocuments({ accountId, requestedAt: { $gte: monthStart }, status: "succeeded" })
  ]);
  const usage = totals[0] || { requests: 0, tokens: 0 };
  const limitsFor = key => limits[key] || {};
  const exceeded = (limit, value) => Number.isSafeInteger(Number(limit)) && Number(limit) > 0 && value >= Number(limit);
  const accountLimits = limitsFor("account"); const modelLimits = limitsFor("model")[model] || {}; const providerLimits = limitsFor("provider")[provider] || {}; const divisionLimits = limitsFor("division")[division] || {};
  const checks = [
    [exceeded(plan.monthlyRequestAllowance, usage.requests), "AI_MONTHLY_REQUEST_LIMIT", "Monthly AI request allowance reached."],
    [exceeded(plan.monthlyTokenAllowance, usage.tokens + inputTokens), "AI_MONTHLY_TOKEN_LIMIT", "Monthly AI token allowance reached."],
    [exceeded(accountLimits.monthlyRequests, accountRequests), "AI_ACCOUNT_REQUEST_LIMIT", "Account AI request limit reached."],
    [exceeded(accountLimits.monthlyTokens, usage.tokens + inputTokens), "AI_ACCOUNT_TOKEN_LIMIT", "Account AI token limit reached."],
    [exceeded(modelLimits.monthlyRequests, modelCount), "AI_MODEL_REQUEST_LIMIT", "Model request limit reached."],
    [exceeded(modelLimits.monthlyTokens, modelTokens + inputTokens), "AI_MODEL_TOKEN_LIMIT", "Model token limit reached."],
    [exceeded(providerLimits.monthlyRequests, providerCount), "AI_PROVIDER_REQUEST_LIMIT", "Provider request limit reached."],
    [exceeded(providerLimits.monthlyTokens, providerTokens + inputTokens), "AI_PROVIDER_TOKEN_LIMIT", "Provider token limit reached."],
    [exceeded(divisionLimits.monthlyRequests, divisionCount), "AI_DIVISION_REQUEST_LIMIT", "Division request limit reached."],
    [exceeded(divisionLimits.monthlyTokens, divisionTokens + inputTokens), "AI_DIVISION_TOKEN_LIMIT", "Division token limit reached."]
  ];
  const blocked = checks.find(([hit]) => hit);
  if (blocked) return { allowed: false, code: blocked[1], message: blocked[2], planId: entitlement.planId };
  return { allowed: true, planId: entitlement.planId, plan, entitlement };
}

async function tokenTotal({ accountId, monthStart, model, provider, division }) {
  const filter = { accountId, requestedAt: { $gte: monthStart }, status: "succeeded" };
  if (model) filter.model = model;
  if (provider) filter.provider = provider;
  if (division) filter.division = division;
  const [result] = await Usage.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: { $add: ["$inputTokens", "$outputTokens"] } } } }]);
  return result?.total || 0;
}

async function loadUsageLimits() {
  const Model = require("../models/AIUsageLimit");
  const documents = await Model.find({}).lean();
  const configured = (() => { try { return JSON.parse(process.env.AI_USAGE_LIMITS_JSON || "{}"); } catch { throw new Error("AI_USAGE_LIMITS_JSON must contain valid JSON."); } })();
  const result = { account: configured.account || {}, model: { ...(configured.model || {}) }, provider: { ...(configured.provider || {}) }, division: { ...(configured.division || {}) } };
  for (const item of documents) result[item.scope][item.key] = { monthlyRequests: item.monthlyRequests, monthlyTokens: item.monthlyTokens };
  return result;
}

async function checkProjectAndStorage({ accountId, fileSize = 0 }) {
  const account = await Account.findById(accountId).select("workspaceUserId").lean();
  if (!account) return { allowed: false, code: "AI_ACCOUNT_NOT_FOUND" };
  const ent = await getEntitlement(account.workspaceUserId); const plan = loadPlans()[ent?.planId || "free"];
  if (plan.projectLimit && await Project.countDocuments({ accountId, archivedAt: null }) >= plan.projectLimit) return { allowed: false, code: "AI_PROJECT_LIMIT", message: "Project allowance reached." };
  if (plan.fileStorageBytes && fileSize) {
    const [used] = await File.aggregate([{ $match: { accountId } }, { $group: { _id: null, total: { $sum: "$size" } } }]);
    if ((used?.total || 0) + fileSize > plan.fileStorageBytes) return { allowed: false, code: "AI_STORAGE_LIMIT", message: "File storage allowance reached." };
  }
  return { allowed: true, plan };
}

module.exports = { PLANS: [...PLANS], loadPlans, getEntitlement, checkGeneration, checkProjectAndStorage, loadUsageLimits };