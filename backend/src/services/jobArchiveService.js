"use strict";

const mongoose = require("mongoose");
const AcademicJob = require("../models/AcademicJob");
const DataEntryOrder = require("../models/DataEntryOrder");
const NotesTask = require("../models/NotesTask");
const TranscriptionJob = require("../models/TranscriptionJob");
const JobArchiveConfig = require("../models/JobArchiveConfig");
const JobArchiveEvent = require("../models/JobArchiveEvent");

const MAX_DURATION_MINUTES = 525600;
const DEFAULT_DURATION_MINUTES = 1440;

const DEFINITIONS = Object.freeze({
  "academic-writing": {
    model: AcademicJob,
    titleField: "title",
    categoryField: "serviceCategory",
    publicStatuses: ["published"],
    assignedFilter: {}
  },
  "data-entry": {
    model: DataEntryOrder,
    titleField: "title",
    categoryField: "category",
    publicStatuses: ["published"],
    assignedFilter: { assignedUserId: null }
  },
  "note-taking": {
    model: NotesTask,
    titleField: "title",
    categoryField: "category",
    publicStatuses: ["available"],
    assignedFilter: { assignedUserId: null }
  },
  transcription: {
    model: TranscriptionJob,
    titleField: "title",
    categoryField: null,
    publicStatuses: ["open"],
    assignedFilter: { assignedUserId: null, everClaimedAt: null }
  }
});

const SERVICE_ALIASES = Object.freeze({
  academic: "academic-writing",
  "academic-writing": "academic-writing",
  data: "data-entry",
  "data-entry": "data-entry",
  notes: "note-taking",
  "note-taking": "note-taking",
  transcription: "transcription"
});

function normalizeService(value) {
  const service = SERVICE_ALIASES[String(value || "").trim().toLowerCase()];
  if (!service || !DEFINITIONS[service]) throw new Error("Unsupported job service.");
  return service;
}

function definitionFor(service) {
  return DEFINITIONS[normalizeService(service)];
}

function validateDurationMinutes(value) {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_DURATION_MINUTES) {
    throw new Error(`Duration must be a whole number between 1 and ${MAX_DURATION_MINUTES} minutes.`);
  }
  return value;
}

function normalizeCategory(value) {
  return typeof value === "string" ? value.trim().slice(0, 120) : "";
}

async function getConfig({ Config = JobArchiveConfig, session } = {}) {
  const query = Config.findOneAndUpdate(
    { key: "job-availability" },
    { $setOnInsert: { globalDefaultDurationMinutes: DEFAULT_DURATION_MINUTES, categoryDurations: [] } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true, runValidators: true, ...(session ? { session } : {}) }
  );
  return query.lean ? query.lean() : query;
}

function durationFor({ service, category, config }) {
  const normalizedService = normalizeService(service);
  const normalizedCategory = normalizeCategory(category);
  const categoryRule = (config?.categoryDurations || []).find(rule =>
    rule.service === normalizedService && rule.category.toLowerCase() === normalizedCategory.toLowerCase()
  );
  return validateDurationMinutes(
    categoryRule?.durationMinutes || config?.globalDefaultDurationMinutes || DEFAULT_DURATION_MINUTES
  );
}

function archiveFields({ service, category, publishedAt, durationMinutes }) {
  const base = publishedAt instanceof Date ? publishedAt : new Date(publishedAt || Date.now());
  const duration = validateDurationMinutes(durationMinutes);
  return {
    archiveStatus: "active",
    archiveAt: new Date(base.getTime() + duration * 60 * 1000),
    archiveDurationMinutes: duration,
    archivedAt: null,
    archiveSource: null,
    archivedBy: null
  };
}

async function initializePublishedArchive({ service, job, publishedAt, category, session } = {}) {
  const normalizedService = normalizeService(service);
  const config = await getConfig({ session });
  const definition = definitionFor(normalizedService);
  const resolvedCategory = category || (definition.categoryField ? job?.[definition.categoryField] : normalizedService);
  const durationMinutes = durationFor({ service: normalizedService, category: resolvedCategory, config });
  const fields = archiveFields({ service: normalizedService, category: resolvedCategory, publishedAt, durationMinutes });
  const query = definition.model.findOneAndUpdate(
    { _id: job?._id || job },
    { $set: fields },
    { returnDocument: "after", runValidators: true, ...(session ? { session } : {}) }
  );
  const updated = query.lean ? await query.lean() : await query;
  if (updated) {
    await createEvent({
      jobType: normalizedService,
      jobId: updated._id,
      eventType: "published",
      previousStatus: "draft",
      newStatus: updated.status,
      reason: "Job published.",
      source: "system",
      actorUserId: updated.createdBy || updated.createdByAdminId || null,
      previousDeadline: null,
      newDeadline: updated.archiveAt || null,
      session
    });
  }
  return updated;
}

function publicAvailabilityFilter(definition, now = new Date()) {
  return {
    archiveStatus: { $ne: "archived" },
    status: { $in: definition.publicStatuses },
    ...definition.assignedFilter,
    $or: [{ archiveAt: null }, { archiveAt: { $exists: false } }, { archiveAt: { $gt: now } }]
  };
}

function dueFilter(definition, now) {
  return {
    archiveStatus: { $ne: "archived" },
    status: { $in: definition.publicStatuses },
    ...definition.assignedFilter,
    archiveAt: { $type: "date", $lte: now }
  };
}

function restoreStatus(service, status) {
  const normalizedService = normalizeService(service);
  if (normalizedService === "academic-writing" && status === "archived") return "published";
  if (normalizedService === "note-taking" && status === "archived") return "available";
  if (normalizedService === "transcription" && status === "archived") return "open";
  return status;
}

async function createEvent({ Event = JobArchiveEvent, session, ...data }) {
  const [event] = await Event.create([data], session ? { session } : undefined);
  return event;
}

async function archiveJob({ service, jobId, source = "manual", actorUserId = null, reason, now = new Date(), session } = {}) {
  const normalizedService = normalizeService(service);
  if (!["manual", "automatic"].includes(source)) throw new Error("Invalid archive source.");
  const definition = definitionFor(normalizedService);
  const query = definition.model.findOneAndUpdate(
    { _id: jobId, ...dueOrManualFilter(definition, source, now) },
    { $set: { archiveStatus: "archived", archivedAt: now, archiveSource: source, archivedBy: actorUserId || null } },
    { returnDocument: "before", runValidators: true, ...(session ? { session } : {}) }
  );
  const previous = query.lean ? await query.lean() : await query;
  if (!previous) return null;
  const archived = {
    ...previous,
    archiveStatus: "archived",
    archivedAt: now,
    archiveSource: source,
    archivedBy: actorUserId || null
  };
  await createEvent({
    jobType: normalizedService,
    jobId: archived._id,
    eventType: "archived",
    previousStatus: previous.status,
    newStatus: archived.status,
    reason: String(reason || (source === "automatic" ? "Archive deadline reached." : "Archived by Founder.")).slice(0, 500),
    source,
    actorUserId: actorUserId || null,
    previousDeadline: previous.archiveAt || null,
    newDeadline: archived.archiveAt || null,
    session
  });
  return archived;
}

function dueOrManualFilter(definition, source, now) {
  const filter = { archiveStatus: { $ne: "archived" }, ...definition.assignedFilter };
  if (source === "automatic") {
    return { ...filter, ...dueFilter(definition, now) };
  }
  return { ...filter, status: { $in: definition.publicStatuses } };
}

async function unarchiveJob({ service, jobId, actorUserId, reason, durationMinutes, now = new Date(), session } = {}) {
  const normalizedService = normalizeService(service);
  const definition = definitionFor(normalizedService);
  const currentQuery = definition.model.findOne({ _id: jobId, archiveStatus: "archived" });
  const current = currentQuery.lean ? await currentQuery.lean() : await currentQuery;
  if (!current) return null;
  const config = await getConfig({ session });
  const category = definition.categoryField ? current[definition.categoryField] : normalizedService;
  const resolvedDuration = durationMinutes == null
    ? (current.archiveDurationMinutes || durationFor({ service: normalizedService, category, config }))
    : validateDurationMinutes(durationMinutes);
  const newStatus = restoreStatus(normalizedService, current.status);
  const newDeadline = new Date(now.getTime() + resolvedDuration * 60 * 1000);
  const query = definition.model.findOneAndUpdate(
    { _id: current._id, archiveStatus: "archived" },
    { $set: { archiveStatus: "active", archiveAt: newDeadline, archiveDurationMinutes: resolvedDuration, archivedAt: null, archiveSource: null, archivedBy: null, status: newStatus }, $unset: normalizedService === "transcription" ? { founderArchivedAt: "", rotationRestoreAt: "" } : {} },
    { returnDocument: "after", runValidators: true, ...(session ? { session } : {}) }
  );
  const restored = query.lean ? await query.lean() : await query;
  if (!restored) return null;
  await createEvent({
    jobType: normalizedService,
    jobId: restored._id,
    eventType: "unarchived",
    previousStatus: current.status,
    newStatus: restored.status,
    reason: String(reason || "Restored by Founder.").slice(0, 500),
    source: "manual",
    actorUserId: actorUserId || null,
    previousDeadline: current.archiveAt || null,
    newDeadline,
    session
  });
  return restored;
}

async function updateDeadline({ service, jobId, durationMinutes, archiveAt, actorUserId, reason, now = new Date(), session } = {}) {
  const normalizedService = normalizeService(service);
  const definition = definitionFor(normalizedService);
  const currentQuery = definition.model.findById(jobId);
  const current = currentQuery.lean ? await currentQuery.lean() : await currentQuery;
  if (!current) return null;
  const publicationDate = current.publishedAt || current.publishAt || current.createdAt || now;
  const resolvedDuration = durationMinutes == null ? null : validateDurationMinutes(durationMinutes);
  let newDeadline = archiveAt ? new Date(archiveAt) : null;
  if (newDeadline && (Number.isNaN(newDeadline.getTime()) || newDeadline <= now)) throw new Error("Archive deadline must be a valid future date.");
  if (!newDeadline && resolvedDuration == null) throw new Error("Provide a future archive deadline or a whole-minute duration.");
  const finalDuration = resolvedDuration == null
    ? Math.max(1, Math.ceil((newDeadline.getTime() - new Date(publicationDate).getTime()) / 60000))
    : resolvedDuration;
  if (!newDeadline) newDeadline = new Date(now.getTime() + finalDuration * 60 * 1000);
  const query = definition.model.findOneAndUpdate(
    { _id: current._id },
    { $set: { archiveAt: newDeadline, archiveDurationMinutes: finalDuration } },
    { returnDocument: "after", runValidators: true, ...(session ? { session } : {}) }
  );
  const updated = query.lean ? await query.lean() : await query;
  if (!updated) return null;
  await createEvent({
    jobType: normalizedService,
    jobId: updated._id,
    eventType: "deadline_updated",
    previousStatus: current.status,
    newStatus: updated.status,
    reason: String(reason || "Archive deadline updated by Founder.").slice(0, 500),
    source: "manual",
    actorUserId: actorUserId || null,
    previousDeadline: current.archiveAt || null,
    newDeadline,
    session
  });
  return updated;
}

function serializeJob(service, job) {
  const definition = definitionFor(service);
  return {
    id: String(job._id),
    service: normalizeService(service),
    title: job[definition.titleField] || "Untitled job",
    category: definition.categoryField ? (job[definition.categoryField] || "General") : "transcription",
    status: job.status,
    archiveStatus: job.archiveStatus === "archived" || job.status === "archived" ? "archived" : "active",
    archiveAt: job.archiveAt || null,
    archivedAt: job.archivedAt || null,
    archiveSource: job.archiveSource || null,
    archiveDurationMinutes: job.archiveDurationMinutes || null,
    assignedUserId: job.assignedUserId ? String(job.assignedUserId) : null,
    publishedAt: job.publishedAt || job.publishAt || job.createdAt || null,
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null
  };
}

async function listJobs({ service, archiveStatus, category, source, search, publishedFrom, publishedTo, archivedFrom, archivedTo, page = 1, limit = 25 } = {}) {
  const services = service ? [normalizeService(service)] : Object.keys(DEFINITIONS);
  const rows = [];
  const pageNumber = Math.max(1, Number(page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(limit) || 25));
  const required = pageNumber * pageSize;
  let total = 0;
  for (const currentService of services) {
    const definition = definitionFor(currentService);
    const filter = {};
    if (archiveStatus === "archived") filter.$or = [{ archiveStatus: "archived" }, { status: "archived" }];
    else if (archiveStatus === "active") filter.archiveStatus = { $ne: "archived" };
    if (category && definition.categoryField) filter[definition.categoryField] = category;
    if (source && ["manual", "automatic"].includes(source)) filter.archiveSource = source;
    if (search) filter[definition.titleField] = { $regex: search.slice(0, 100), $options: "i" };
    const publicationField = currentService === "transcription" ? "publishAt" : "publishedAt";
    if (publishedFrom || publishedTo) filter[publicationField] = dateRange(publishedFrom, publishedTo);
    if (archivedFrom || archivedTo) filter.archivedAt = dateRange(archivedFrom, archivedTo);
    const [docs, count] = await Promise.all([
      definition.model.find(filter).sort({ createdAt: -1, _id: -1 }).limit(required).lean(),
      definition.model.countDocuments(filter)
    ]);
    total += count;
    rows.push(...docs.map(job => serializeJob(currentService, job)));
  }
  rows.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  const start = (pageNumber - 1) * pageSize;
  return { jobs: rows.slice(start, start + pageSize), pagination: { page: pageNumber, limit: pageSize, total, pages: Math.ceil(total / pageSize) } };
}

function dateRange(from, to) {
  const range = {};
  if (from) range.$gte = new Date(from);
  if (to) range.$lte = new Date(to);
  return range;
}

async function dashboardStats({ now = new Date() } = {}) {
  const soon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  const countFor = async (definition, filter = {}) => definition.model.countDocuments(filter);
  const totalJobs = await Promise.all(Object.values(DEFINITIONS).map(definition => countFor(definition)));
  const availableJobs = await Promise.all(Object.values(DEFINITIONS).map(definition => countFor(definition, publicAvailabilityFilter(definition, now))));
  const archivedJobs = await Promise.all(Object.values(DEFINITIONS).map(definition => countFor(definition, { $or: [{ archiveStatus: "archived" }, { status: "archived" }] })));
  const expiringSoon = await Promise.all(Object.values(DEFINITIONS).map(definition => countFor(definition, {
    ...publicAvailabilityFilter(definition, now),
    archiveAt: { $gt: now, $lte: soon }
  })));
  const [manual, automatic, restoredToday] = await Promise.all([
    JobArchiveEvent.countDocuments({ eventType: "archived", source: "manual" }),
    JobArchiveEvent.countDocuments({ eventType: "archived", source: "automatic" }),
    JobArchiveEvent.countDocuments({ eventType: "unarchived", createdAt: { $gte: new Date(now.getFullYear(), now.getMonth(), now.getDate()) } })
  ]);
  return {
    totalJobs: totalJobs.reduce((sum, value) => sum + value, 0),
    availableJobs: availableJobs.reduce((sum, value) => sum + value, 0),
    archivedJobs: archivedJobs.reduce((sum, value) => sum + value, 0),
    expiringSoon: expiringSoon.reduce((sum, value) => sum + value, 0),
    manuallyArchived: manual,
    automaticallyArchived: automatic,
    restoredToday
  };
}

module.exports = {
  DEFINITIONS,
  DEFAULT_DURATION_MINUTES,
  MAX_DURATION_MINUTES,
  normalizeService,
  definitionFor,
  validateDurationMinutes,
  getConfig,
  durationFor,
  archiveFields,
  initializePublishedArchive,
  publicAvailabilityFilter,
  dueFilter,
  archiveJob,
  unarchiveJob,
  updateDeadline,
  serializeJob,
  listJobs,
  dashboardStats,
  createEvent
};