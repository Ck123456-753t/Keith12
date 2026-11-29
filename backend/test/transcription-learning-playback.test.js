"use strict";

const { test, before, after, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET =
  process.env.PTW_TEST_JWT_SECRET || "ptw-v3-learning-test-secret-only";

const User = require("../src/models/User");
const deviceAccessService = require("../src/services/deviceAccessService");
const TranscriptionLesson = require("../src/models/TranscriptionLesson");
const cloudinary = require("cloudinary").v2;
const transcriptionLearningRoutes = require("../src/routes/transcriptionLearning");

const originalUserFindById = User.findById;
const originalAuthorizeRequestDevice = deviceAccessService.authorizeRequestDevice;
const originalLessonFindOne = TranscriptionLesson.findOne;
const originalCloudinaryResource = cloudinary.api.resource;
const originalPrivateDownloadUrl = cloudinary.utils.private_download_url;
const originalCloudinaryEnv = {
  CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET
};

const userId = "507f1f77bcf86cd799439011";
const lessonId = "507f1f77bcf86cd799439013";
const publicId =
  "primetask-workspace/transcription/learning/videos/507f1f77-bcf8-6cd7-9943-9011507f1f77";

let server;
let baseUrl;
let resourceLookups = 0;
let signedUrlOptions;

function cookieFor(role = "user") {
  const token = jwt.sign({ sub: userId, role }, process.env.JWT_SECRET, {
    expiresIn: "5m",
    issuer: "primetask-workspace",
    audience: "primetask-workspace-users"
  });

  return `ptw_session=${token}`;
}

before(async () => {
  process.env.CLOUDINARY_CLOUD_NAME = "ptw-test-cloud";
  process.env.CLOUDINARY_API_KEY = "ptw-test-key";
  process.env.CLOUDINARY_API_SECRET = "ptw-test-secret";

  deviceAccessService.authorizeRequestDevice = async () => ({
    allowed: true,
    deviceId: "507f1f77bcf86cd799439012"
  });
  User.findById = () => ({
    select: async () => ({
      _id: userId,
      role: "user",
      status: "active",
      sessionVersion: 0
    })
  });

  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/transcription/learning", transcriptionLearningRoutes);
  server = app.listen(0, "127.0.0.1");

  await new Promise((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

afterEach(() => {
  resourceLookups = 0;
  signedUrlOptions = null;
  TranscriptionLesson.findOne = originalLessonFindOne;
  cloudinary.api.resource = originalCloudinaryResource;
  cloudinary.utils.private_download_url = originalPrivateDownloadUrl;
});

after(async () => {
  User.findById = originalUserFindById;
  deviceAccessService.authorizeRequestDevice = originalAuthorizeRequestDevice;
  TranscriptionLesson.findOne = originalLessonFindOne;
  cloudinary.api.resource = originalCloudinaryResource;
  cloudinary.utils.private_download_url = originalPrivateDownloadUrl;

  for (const [key, value] of Object.entries(originalCloudinaryEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  if (server) await new Promise(resolve => server.close(resolve));
});

test("playback signs the upload-verified asset without a metadata lookup and allows full viewing", async () => {
  TranscriptionLesson.findOne = query => {
    assert.deepEqual(query, {
      _id: lessonId,
      published: true,
      videoType: "uploaded"
    });

    return {
      select: async fields => {
        assert.equal(fields, "video");
        return {
          video: {
            publicId,
            resourceType: "video",
            format: "mp4",
            bytes: 2048,
            durationSeconds: 43.25
          }
        };
      }
    };
  };

  cloudinary.api.resource = async () => {
    resourceLookups += 1;
    throw new Error("Playback must not make a Cloudinary API lookup.");
  };
  cloudinary.utils.private_download_url = (requestedPublicId, format, options) => {
    assert.equal(requestedPublicId, publicId);
    assert.equal(format, "mp4");
    signedUrlOptions = options;
    return "https://api.cloudinary.com/v1_1/ptw-test-cloud/video/download?signature=test";
  };

  const response = await fetch(
    `${baseUrl}/api/transcription/learning/${lessonId}/video/playback`,
    { headers: { Cookie: cookieFor() } }
  );
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.success, true);
  assert.equal(body.playbackUrl, "https://api.cloudinary.com/v1_1/ptw-test-cloud/video/download?signature=test");
  assert.equal(body.expiresInSeconds, 944);
  assert.equal(body.durationSeconds, 43.25);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(resourceLookups, 0);
  assert.equal(signedUrlOptions.resource_type, "video");
  assert.equal(signedUrlOptions.type, "authenticated");
  assert.ok(signedUrlOptions.expires_at >= Math.floor(Date.now() / 1000) + 944);
});

test("playback rejects malformed stored video metadata before signing", async () => {
  TranscriptionLesson.findOne = () => ({
    select: async () => ({
      video: {
        publicId,
        resourceType: "video",
        format: "mp4",
        bytes: 0,
        durationSeconds: 43.25
      }
    })
  });
  cloudinary.utils.private_download_url = () => {
    throw new Error("Invalid video metadata must not be signed.");
  };

  const response = await fetch(
    `${baseUrl}/api/transcription/learning/${lessonId}/video/playback`,
    { headers: { Cookie: cookieFor() } }
  );
  const body = await response.json();

  assert.equal(response.status, 422);
  assert.equal(body.message, "Video reference failed security validation.");
});
