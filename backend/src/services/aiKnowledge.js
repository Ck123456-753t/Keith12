"use strict";
function chunkText(text, { size = 1200, overlap = 150 } = {}) {
  const source = String(text || ""); const chunks=[];
  for (let start=0; start<source.length; start+=size-overlap) {
    const content=source.slice(start,start+size).trim(); if(content) chunks.push({ content, start, end: Math.min(source.length,start+size) });
  }
  return chunks;
}
// Embedding provider contract for a future configured semantic backend.
class EmbeddingProvider {
  async embed() { throw Object.assign(new Error("No embedding provider is configured."), { code: "EMBEDDING_PROVIDER_UNAVAILABLE" }); }
}
class OpenAIEmbeddingProvider extends EmbeddingProvider {
  constructor({ apiKey = process.env.AI_EMBEDDING_API_KEY || process.env.AI_OPENAI_API_KEY, baseUrl = process.env.AI_EMBEDDING_BASE_URL || process.env.AI_OPENAI_BASE_URL || "https://api.openai.com/v1", model = process.env.AI_EMBEDDING_MODEL } = {}) {
    super(); this.apiKey = apiKey; this.baseUrl = baseUrl.replace(/\/$/, ""); this.model = model;
  }
  async embed(texts) {
    if (!this.apiKey || !this.model) throw Object.assign(new Error("Embedding model/provider is not configured."), { code: "EMBEDDING_PROVIDER_UNAVAILABLE" });
    if (!Array.isArray(texts) || texts.some(text => typeof text !== "string" || text.length > 10000)) throw new TypeError("Embedding input must be an array of strings up to 10,000 characters.");
    const response = await fetch(`${this.baseUrl}/embeddings`, { method: "POST", headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: this.model, input: texts }), signal: AbortSignal.timeout(Number(process.env.AI_EMBEDDING_TIMEOUT_MS || 15000)) });
    if (!response.ok) throw Object.assign(new Error("Embedding provider request failed."), { code: "EMBEDDING_PROVIDER_ERROR" });
    const payload = await response.json();
    const vectors = (payload.data || []).sort((a,b) => a.index-b.index).map(row => row.embedding);
    if (vectors.length !== texts.length || vectors.some(vector => !Array.isArray(vector) || vector.some(value => !Number.isFinite(value)))) throw Object.assign(new Error("Embedding provider returned invalid vectors."), { code: "EMBEDDING_RESPONSE_INVALID" });
    return vectors;
  }
}
function retrieve(query, documents, limit = 5) {
  const terms=String(query||"").toLowerCase().match(/[\p{L}\p{N}]{2,}/gu)||[];
  const results=[];
  for(const doc of documents) for(const chunk of chunkText(doc.extractedText)) {
    const lower=chunk.content.toLowerCase(); const score=terms.reduce((sum,term)=>sum+(lower.includes(term)?1:0),0);
    if(score) results.push({ score, source: { id:String(doc._id), name:doc.originalName, mimeType:doc.mimeType, chunkStart:chunk.start, chunkEnd:chunk.end }, content:chunk.content });
  }
  return results.sort((a,b)=>b.score-a.score).slice(0,limit);
}
module.exports = { chunkText, retrieve, EmbeddingProvider, OpenAIEmbeddingProvider };