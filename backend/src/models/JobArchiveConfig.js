"use strict";

const mongoose = require("mongoose");

const categoryDurationSchema = new mongoose.Schema({
  service: { type: String, required: true, trim: true, maxlength: 80 },
  category: { type: String, required: true, trim: true, maxlength: 120 },
  durationMinutes: { type: Number, required: true, min: 1, max: 525600, validate: Number.isSafeInteger }
}, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, immutable: true, default: "job-availability" },
  globalDefaultDurationMinutes: { type: Number, required: true, min: 1, max: 525600, validate: Number.isSafeInteger, default: 1440 },
  categoryDurations: { type: [categoryDurationSchema], default: [] },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true, versionKey: false });

module.exports = mongoose.models.JobArchiveConfig || mongoose.model("JobArchiveConfig", schema);