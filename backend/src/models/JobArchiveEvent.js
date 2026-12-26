"use strict";

const mongoose = require("mongoose");

const schema = new mongoose.Schema({
  jobType: { type: String, required: true, enum: ["academic-writing", "data-entry", "note-taking", "transcription"], immutable: true, index: true },
  jobId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true, index: true },
  eventType: { type: String, required: true, enum: ["published", "archived", "unarchived", "deadline_updated"], immutable: true },
  previousStatus: { type: String, default: null, immutable: true },
  newStatus: { type: String, default: null, immutable: true },
  reason: { type: String, required: true, trim: true, maxlength: 500, immutable: true },
  source: { type: String, required: true, enum: ["automatic", "manual", "system"], immutable: true },
  actorUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null, immutable: true },
  previousDeadline: { type: Date, default: null, immutable: true },
  newDeadline: { type: Date, default: null, immutable: true }
}, { timestamps: true, versionKey: false, strict: "throw" });

schema.index({ jobType: 1, jobId: 1, createdAt: -1 });
schema.index({ eventType: 1, source: 1, createdAt: -1 });

module.exports = mongoose.models.JobArchiveEvent || mongoose.model("JobArchiveEvent", schema);