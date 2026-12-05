"use strict";
const crypto = require("node:crypto");
const ExcelJS = require("exceljs");
const yauzl = require("yauzl");
const { spawn } = require("node:child_process");

const TYPES = {
  ".txt": { mime: "text/plain", format: "text" }, ".md": { mime: "text/markdown", format: "text" },
  ".csv": { mime: "text/csv", format: "csv" }, ".xlsx": { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", format: "xlsx" },
  ".pdf": { mime: "application/pdf", format: "pdf" }, ".docx": { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", format: "docx" },
  ".pptx": { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", format: "pptx" },
  ".doc": { mime: "application/msword", format: "doc" }, ".xls": { mime: "application/vnd.ms-excel", format: "xls" },
  ".png": { mime: "image/png", format: "image" }, ".jpg": { mime: "image/jpeg", format: "image" }, ".jpeg": { mime: "image/jpeg", format: "image" }
};
const extOf = name => String(name || "").toLowerCase().match(/\.[a-z0-9]+$/)?.[0] || "";
function validate(buffer, name) {
  const ext = extOf(name), type = TYPES[ext];
  if (!type) throw Object.assign(new Error("File format is not approved."), { code: "FILE_TYPE_UNSUPPORTED" });
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw Object.assign(new Error("Empty or invalid file."), { code: "FILE_INVALID" });
  const b = buffer;
  const valid = type.format === "text" || type.format === "csv" ? !b.includes(0) : type.format === "xlsx" || type.format === "docx" || type.format === "pptx" ? b.subarray(0, 4).toString("hex") === "504b0304" : type.format === "pdf" ? b.subarray(0, 5).toString() === "%PDF-" : type.format === "image" ? (ext === ".png" ? b.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) : type.format === "doc" || type.format === "xls" ? b.subarray(0, 2).toString("hex") === "d0cf" : false;
  if (!valid) throw Object.assign(new Error("File contents do not match the declared format."), { code: "FILE_CONTENT_MISMATCH" });
  return { ...type, extension: ext, sha256: crypto.createHash("sha256").update(buffer).digest("hex") };
}
function unzipEntries(buffer, wantedPrefix, wantedRegex) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, decodeStrings: true }, (error, zip) => {
      if (error) return reject(error);
      const results = [];
      zip.on("error", reject);
      zip.on("entry", entry => {
        if (entry.fileName.startsWith("/") || entry.fileName.split("/").includes("..")) { zip.close(); return reject(new Error("Unsafe archive path.")); }
        if (!entry.fileName.startsWith(wantedPrefix) || !wantedRegex.test(entry.fileName)) return zip.readEntry();
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError) return reject(streamError);
          const chunks=[]; let bytes=0;
          stream.on("data", chunk => { bytes+=chunk.length; if(bytes>4*1024*1024){stream.destroy(new Error("Document entry exceeds processing limit."));return;} chunks.push(chunk); });
          stream.on("error", reject); stream.on("end", () => { results.push({ name: entry.fileName, text: Buffer.concat(chunks).toString("utf8") }); zip.readEntry(); });
        });
      });
      zip.on("end", () => resolve(results)); zip.readEntry();
    });
  });
}
function convertLegacy(buffer, format) {
  const command = process.env.AI_DOCUMENT_CONVERTER || "";
  if (!command) throw Object.assign(new Error(`Legacy ${format.toUpperCase()} extraction requires AI_DOCUMENT_CONVERTER (LibreOffice-compatible CLI).`), { code: "DOCUMENT_CONVERTER_UNAVAILABLE" });
  return new Promise((resolve, reject) => {
    const child = spawn(command, ["--headless", "--convert-to", "txt:Text", "--outdir", "/dev/stdout", "-"] , { stdio: ["pipe", "pipe", "ignore"], shell: false, timeout: Number(process.env.AI_DOCUMENT_PROCESS_TIMEOUT_MS || 15000) });
    const chunks=[]; let size=0;
    child.stdout.on("data", part => { size += part.length; if (size > 1_000_000) child.kill("SIGKILL"); else chunks.push(part); });
    child.on("error", reject);
    child.on("close", code => code === 0 ? resolve(Buffer.concat(chunks).toString("utf8").slice(0, 1_000_000)) : reject(Object.assign(new Error("Legacy document conversion failed."), { code: "DOCUMENT_CONVERSION_FAILED" })));
    child.stdin.end(buffer);
  });
}
async function extract(buffer, name) {
  const type = validate(buffer, name);
  if (type.format === "text" || type.format === "csv") return { ...type, text: buffer.toString("utf8").slice(0, 1000000), status: "supported" };
  if (type.format === "xlsx") {
    const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(buffer);
    const rows=[];
    workbook.eachSheet(sheet => { rows.push(`Sheet: ${sheet.name}`); sheet.eachRow({ includeEmpty: false }, row => rows.push(row.values.slice(1).map(value => typeof value === "object" ? value.text || value.result || "" : value).join("\t"))); });
    return { ...type, text: rows.join("\n").slice(0, 1000000), status: "supported" };
  }
  if (type.format === "docx") {
    const entries = await unzipEntries(buffer, "word/", /word\/document\.xml$/);
    if (!entries.length) throw new Error("DOCX main document was not found.");
    const text = entries[0].text.replace(/<w:tab\b[^>]*\/>/g,"\t").replace(/<w:br\b[^>]*\/>/g,"\n").replace(/<\/w:p>/g,"\n").replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&#39;/g,"'");
    return { ...type, text: text.slice(0, 1000000), status: "supported" };
  }
  if (type.format === "pptx") {
    const entries = await unzipEntries(buffer, "ppt/slides/", /ppt\/slides\/slide\d+\.xml$/);
    const text = entries.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(entry=>entry.text.replace(/<a:br\b[^>]*\/>/g,"\n").replace(/<\/a:p>/g,"\n").replace(/<[^>]+>/g," ")).join("\n");
    return { ...type, text: text.slice(0, 1000000), status: "supported" };
  }
  if (type.format === "pdf") {
    if (!process.env.AI_PDF_TEXT_EXTRACTOR) return { ...type, text: "", status: "unsupported" };
    const text = await convertLegacy(buffer, "pdf");
    return { ...type, text, status: text ? "supported" : "unsupported" };
  }
  if (type.format === "doc" || type.format === "xls") {
    const text = await convertLegacy(buffer, type.format);
    return { ...type, text, status: text ? "supported" : "unsupported" };
  }
  if (type.format === "image") {
    if (!process.env.AI_OCR_ENDPOINT || !process.env.AI_OCR_API_KEY) return { ...type, text: "", status: "unsupported" };
    const response = await fetch(process.env.AI_OCR_ENDPOINT, { method: "POST", headers: { Authorization: `Bearer ${process.env.AI_OCR_API_KEY}`, "Content-Type": type.mime }, body: buffer, signal: AbortSignal.timeout(Number(process.env.AI_OCR_TIMEOUT_MS || 15000)) });
    if (!response.ok) throw Object.assign(new Error("Configured OCR service failed."), { code: "OCR_PROVIDER_ERROR" });
    const result = await response.json();
    const text = typeof result.text === "string" ? result.text.slice(0, 1_000_000) : "";
    return { ...type, text, status: text ? "supported" : "unsupported" };
  }
  return { ...type, text: "", status: "unsupported" };
}
module.exports = { TYPES, validate, extract };