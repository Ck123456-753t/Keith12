"use strict";

const crypto = require("node:crypto");
const { LocalPrivateStorage } = require("./aiFileStorage");

class S3PrivateStorage {
  constructor({ client, bucket, prefix = "primetask-ai" }) { this.client = client; this.bucket = bucket; this.prefix = prefix.replace(/^\/+|\/+$/g, ""); }
  static fromEnvironment() {
    const { S3Client } = require("@aws-sdk/client-s3");
    return new S3PrivateStorage({ client: new S3Client({ region: process.env.AI_S3_REGION, ...(process.env.AI_S3_ENDPOINT ? { endpoint: process.env.AI_S3_ENDPOINT, forcePathStyle: process.env.AI_S3_FORCE_PATH_STYLE === "true" } : {}) }), bucket: process.env.AI_S3_BUCKET, prefix: process.env.AI_S3_PREFIX });
  }
  async initialize() { if (!this.bucket) throw new Error("AI_S3_BUCKET is required for S3 storage."); }
  key() { return crypto.randomBytes(24).toString("hex"); }
  objectKey(key) { if (!/^[a-f0-9]{32,64}$/.test(String(key))) throw new Error("Invalid private storage key."); return `${this.prefix}/${key}`; }
  async write(key, buffer, contentType) {
    const { PutObjectCommand } = require("@aws-sdk/client-s3");
    await this.initialize();
    await this.client.send(new PutObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key), Body: buffer, ContentType: contentType, ServerSideEncryption: "AES256", Metadata: { privacy: "private" } }));
  }
  async read(key) {
    const { GetObjectCommand } = require("@aws-sdk/client-s3");
    const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) }));
    return Buffer.from(await response.Body.transformToByteArray());
  }
  async delete(key) { const { DeleteObjectCommand } = require("@aws-sdk/client-s3"); await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) })); }
  async exists(key) {
    const { HeadObjectCommand } = require("@aws-sdk/client-s3");
    try { await this.client.send(new HeadObjectCommand({ Bucket: this.bucket, Key: this.objectKey(key) })); return true; }
    catch (error) { if (error.name === "NotFound" || error.$metadata?.httpStatusCode === 404) return false; throw error; }
  }
  async healthCheck() { await this.initialize(); return { available: true, provider: "s3" }; }
}

function createStorageFromEnvironment(env = process.env) {
  if (env.AI_STORAGE_PROVIDER === "s3") {
    if (!env.AI_S3_BUCKET || !env.AI_S3_REGION) throw new Error("AI_S3_BUCKET and AI_S3_REGION are required for S3 storage.");
    return S3PrivateStorage.fromEnvironment();
  }
  if (env.NODE_ENV === "production" && env.AI_STORAGE_PROVIDER !== "local") throw new Error("Production requires AI_STORAGE_PROVIDER=s3 or an explicitly configured durable storage adapter; local storage cannot be assumed persistent.");
  return new LocalPrivateStorage(env.AI_FILE_STORAGE_DIR);
}

let storage;
try { storage = createStorageFromEnvironment(); }
catch (error) { storage = new LocalPrivateStorage(process.env.AI_FILE_STORAGE_DIR); storage.configurationError = error.message; }

module.exports = { S3PrivateStorage, createStorageFromEnvironment, storage };