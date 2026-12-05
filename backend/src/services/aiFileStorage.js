"use strict";
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

class LocalPrivateStorage {
  constructor(root = process.env.AI_FILE_STORAGE_DIR || path.resolve(__dirname, "../../../private-ai-files")) { this.root = path.resolve(root); }
  async initialize() { await fs.mkdir(this.root, { recursive: true, mode: 0o700 }); }
  key() { return crypto.randomBytes(24).toString("hex"); }
  resolve(key) {
    // Accept historical Multer UUID keys (32 hex chars) as well as new keys.
    if (!/^[a-f0-9]{32,64}$/.test(String(key))) throw new Error("Invalid private storage key.");
    const target = path.resolve(this.root, key);
    if (!target.startsWith(`${this.root}${path.sep}`)) throw new Error("Invalid private storage path.");
    return target;
  }
  async read(key) { return fs.readFile(this.resolve(key)); }
  async write(key, buffer) { await this.initialize(); await fs.writeFile(this.resolve(key), buffer, { flag: "wx", mode: 0o600 }); }
  async delete(key) { return fs.unlink(this.resolve(key)); }
  async exists(key) { try { await fs.access(this.resolve(key)); return true; } catch (error) { if (error.code === "ENOENT") return false; throw error; } }
}
module.exports = { LocalPrivateStorage, storage: new LocalPrivateStorage() };