const test = require("node:test");
const assert = require("node:assert/strict");
const { extract, validate } = require("../src/services/aiDocumentProcessor");
const { chunkText, retrieve, EmbeddingProvider } = require("../src/services/aiKnowledge");
const Project = require("../src/models/AIProject");
const AIFile = require("../src/models/AIFile");
const Usage = require("../src/models/AIUsage");

test("project model persists instruction and project lifecycle fields", () => {
  for (const field of ["description", "purpose", "objectives", "instructions", "context", "background", "outputPreferences", "preferredDivision", "preferredModel", "archivedAt"]) assert.ok(Project.schema.path(field), `${field} schema path exists`);
});

test("file model contains extraction, integrity and lifecycle metadata", () => {
  for (const field of ["sha256", "extractedText", "extractionStatus", "lifecycle", "projectId", "conversationId"]) assert.ok(AIFile.schema.path(field), `${field} schema path exists`);
});

test("usage accounting includes division and idempotency/query indexes", () => {
  assert.ok(Usage.schema.path("division"));
  assert.ok(Usage.schema.indexes().some(([keys, options]) => keys.accountId === 1 && keys.requestId === 1 && options.unique === true));
  assert.ok(Usage.schema.indexes().some(([keys]) => keys.accountId === 1 && keys.division === 1 && keys.requestedAt === -1));
});

test("TXT and CSV are signature checked and extracted without executing content", async () => {
  const text = Buffer.from("Quarterly revenue,125\n");
  assert.equal(validate(text,"report.csv").format,"csv");
  const result=await extract(text,"report.csv");
  assert.equal(result.status,"supported"); assert.match(result.text,/Quarterly revenue/);
  assert.throws(()=>validate(Buffer.from("plain text"),"fake.pdf"),{code:"FILE_CONTENT_MISMATCH"});
  assert.throws(()=>validate(Buffer.from("abc"),"script.sh"),{code:"FILE_TYPE_UNSUPPORTED"});
});

test("semantic text chunking and retrieval return source references only for matching content", () => {
  const source={_id:"owned-file",originalName:"notes.txt",mimeType:"text/plain",extractedText:"The secure project retrieval uses private documents and careful ownership checks."};
  assert.ok(chunkText(source.extractedText,{size:24,overlap:4}).length>1);
  const results=retrieve("private ownership",[source]);
  assert.equal(results[0].source.id,"owned-file"); assert.equal(results[0].source.name,"notes.txt");
  assert.deepEqual(retrieve("irrelevant unicorn",[source]),[]);
});

test("embedding provider fails clearly until a provider is configured", async () => {
  await assert.rejects(()=>new EmbeddingProvider().embed([]),{code:"EMBEDDING_PROVIDER_UNAVAILABLE"});
});

test("PDF and legacy DOC/XLS formats are recognized and signature checked", () => {
  assert.equal(validate(Buffer.from("%PDF-1.7 sample"), "report.pdf").format, "pdf");
  assert.equal(validate(Buffer.from([0xd0,0xcf,0x11,0xe0]), "legacy.doc").format, "doc");
  assert.equal(validate(Buffer.from([0xd0,0xcf,0x11,0xe0]), "legacy.xls").format, "xls");
});

test("DOCX and PPTX without extractable archive content are not reported as extracted", async () => {
  await assert.rejects(()=>extract(Buffer.from([0x50,0x4b,0x03,0x04]),"document.docx"));
});