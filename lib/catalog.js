"use strict";
// Local Hot Wheels catalog (storage/catalog.json), built from the Hot Wheels Wiki by tools/import-catalog.js.
const fs = require("node:fs");
const path = require("node:path");

const STALE_DAYS = Number(process.env.CATALOG_STALE_DAYS || 30);
let cache = { file: "", mtimeMs: 0, data: null };
let running = null;
const status = { running: false, lastError: "", lastLog: "" };

function catalogPath(dataDir) {
  return path.join(dataDir, "catalog.json");
}

function normToy(v) {
  return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function loadCatalog(dataDir) {
  const file = catalogPath(dataDir);
  let st;
  try { st = fs.statSync(file); } catch (_) { return { items: [], byToy: new Map(), meta: null }; }
  if (cache.file === file && cache.mtimeMs === st.mtimeMs && cache.data) return cache.data;
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    const items = (raw.items || []).map((it, i) => ({ ...it, id: `cat-${it.year}-${it.toyNumber || i}-${i}`, _toy: normToy(it.toyNumber) }));
    const byToy = new Map();
    for (const it of items) {
      if (!it._toy) continue;
      if (!byToy.has(it._toy)) byToy.set(it._toy, []);
      byToy.get(it._toy).push(it);
    }
    const data = { items, byToy, meta: { ...raw.source, count: items.length } };
    cache = { file, mtimeMs: st.mtimeMs, data };
    return data;
  } catch (err) {
    status.lastError = `catalog.json unreadable: ${err.message}`;
    return { items: [], byToy: new Map(), meta: null };
  }
}

function catalogStatus(dataDir) {
  const c = loadCatalog(dataDir);
  const importedAt = c.meta && c.meta.importedAt ? c.meta.importedAt : null;
  const ageDays = importedAt ? (Date.now() - Date.parse(importedAt)) / 86400000 : null;
  return {
    count: c.items.length,
    importedAt,
    ageDays: ageDays == null ? null : Math.round(ageDays * 10) / 10,
    stale: ageDays == null || ageDays > STALE_DAYS,
    source: c.meta ? { name: c.meta.name, url: c.meta.url, license: c.meta.license } : null,
    ...status,
  };
}

// Refresh, keeping the old catalog if the new import looks broken (too few rows, or <80% of the old row count).
function refreshCatalog(dataDir, { log = () => {} } = {}) {
  if (running) return running;
  const { importCatalog, write } = require("../tools/import-catalog");
  status.running = true;
  status.lastError = "";
  running = (async () => {
    try {
      const previous = loadCatalog(dataDir).items.length;
      const { items, perYear } = await importCatalog({ log });
      if (items.length < 2000 || (previous && items.length < previous * 0.8)) {
        throw new Error(`import looked incomplete (${items.length} rows vs ${previous} before); kept old catalog`);
      }
      write(catalogPath(dataDir), items, perYear);
      status.lastLog = `ok: ${items.length} rows at ${new Date().toISOString()}`;
      return catalogStatus(dataDir);
    } catch (err) {
      status.lastError = err.message;
      throw err;
    } finally {
      status.running = false;
      running = null;
    }
  })();
  return running;
}

function ensureFresh(dataDir, log = console.log) {
  const s = catalogStatus(dataDir);
  if (!s.stale || s.running) return Promise.resolve(s);
  log(`Catalog ${s.count ? "is stale" : "is missing"}; refreshing from the Hot Wheels Wiki in the background.`);
  return refreshCatalog(dataDir).then((r) => { log(`Catalog refreshed: ${r.count} rows.`); return r; })
    .catch((e) => { log(`Catalog refresh failed: ${e.message}`); return catalogStatus(dataDir); });
}

module.exports = { catalogPath, loadCatalog, catalogStatus, refreshCatalog, ensureFresh, normToy };
