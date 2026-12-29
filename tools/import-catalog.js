#!/usr/bin/env node
// Builds storage/catalog.json from the Hot Wheels Wiki yearly "List of YYYY Hot Wheels" tables.
// Source text is CC BY-SA 3.0 (https://hotwheels.fandom.com). Data only; no images are copied.
// Usage: node tools/import-catalog.js [--from 1968] [--to 2026] [--out path] [--dry]
const fs = require("fs");
const path = require("path");

const API = "https://hotwheels.fandom.com/api.php";
const UA = "wheelstash-catalog-importer/1.0 (self-hosted collection tracker)";

function clean(s) {
  return String(s || "")
    .replace(/<br[^>]*>/gi, " | ")
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, "$2")
    .replace(/\[\[([^\]]*)\]\]/g, "$1")
    .replace(/'''?/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

// strip a leading "attr=value |" cell-attribute prefix (a single pipe that is not part of a [[link|text]])
function stripAttrs(cell) {
  // "attr=value ... |content": drop the attribute prefix up to the first single pipe outside a [[link]]
  if (!/^\s*[a-z-]+\s*=/i.test(cell)) return cell;
  const i = cell.search(/\|(?!\|)/);
  const link = cell.indexOf("[[");
  if (i < 0 || (link >= 0 && link < i)) return cell;
  return cell.slice(i + 1);
}

function parseTables(wikitext) {
  const tables = [];
  const re = /\{\|[\s\S]*?\n\|\}/g;
  let m;
  while ((m = re.exec(wikitext))) tables.push(m[0]);
  return tables;
}

function parseTable(tbl) {
  const rows = ("\n" + tbl.replace(/^\{\|[^\n]*\n?/, "")).split(/\n\|-[^\n]*\n?/).filter((r) => r.trim());
  const out = [];
  for (const row of rows) {
    const cells = [];
    const isHeader = /^\s*!/m.test(row);
    for (const line of row.split(/\n(?=[|!])/).filter((l) => l.trim())) {
      const t = line.replace(/^\s*[|!]/, "");
      if (/^\}/.test(t)) continue;
      const parts = (isHeader ? t.split("!!") : t.split("||")).map(stripAttrs);
      for (const p of parts) cells.push(p);
    }
    if (cells.length) out.push({ header: isHeader, cells });
  }
  return out;
}

function mapHeader(cells) {
  const idx = {};
  cells.forEach((c, i) => {
    const t = clean(c).toLowerCase();
    if (/^toy/.test(t)) idx.toy = i;
    else if (/^col/.test(t)) idx.col = i;
    else if (/model|name|casting/.test(t) && idx.name === undefined) idx.name = i;
    else if (/^series\s*#|series no|series number/.test(t)) idx.seriesNum = i;
    else if (/^series/.test(t)) idx.series = i;
    else if (/^color|^colour/.test(t)) idx.color = i;
  });
  return idx;
}

function parsePage(wikitext, year) {
  const items = [];
  for (const tbl of parseTables(wikitext)) {
    const rows = parseTable(tbl);
    const head = rows.find((r) => r.header);
    if (!head) continue;
    const idx = mapHeader(head.cells);
    if (idx.name === undefined || (idx.toy === undefined && idx.col === undefined)) continue;
    for (const r of rows) {
      if (r.header) continue;
      const get = (k) => (idx[k] === undefined ? "" : clean(r.cells[idx[k]]));
      let name = get("name");
      if (!name) continue;
      const variant = (name.match(/\(([^)]*(?:color|variant|wheels|version|edition)[^)]*)\)\s*$/i) || [])[1] || "";
      const casting = name.replace(/\s*\([^)]*\)\s*$/, "").trim();
      const seriesCell = idx.series === undefined ? "" : clean(r.cells[idx.series]);
      const [series, ...tags] = seriesCell.split("|").map((x) => x.trim()).filter(Boolean);
      const toy = get("toy").toUpperCase().replace(/[^A-Z0-9]/g, "");
      const colRaw = get("col");
      const colNum = (colRaw.match(/\d{1,3}/) || [""])[0];
      items.push({
        toyNumber: toy,
        collectorNumber: "",
        colNum: colNum ? Number(colNum) : null,
        name,
        casting,
        variant,
        series: series || "",
        seriesNum: get("seriesNum"),
        color: get("color"),
        tags: tags.join("; "),
        year,
      });
    }
  }
  return items;
}

async function api(params, tries = 3) {
  const url = `${API}?${new URLSearchParams({ format: "json", ...params })}`;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(60000) });
      if (res.ok) return await res.json();
      if (res.status === 404) return null;
    } catch (_) { /* retry */ }
    await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
  }
  return null;
}

async function importCatalog({ from = 1968, to = new Date().getFullYear() + 1, log = () => {} } = {}) {
  const items = [];
  const perYear = {};
  for (let year = from; year <= to; year++) {
    const data = await api({ action: "parse", page: `List_of_${year}_Hot_Wheels`, prop: "wikitext", redirects: "1" });
    const wt = data && data.parse && data.parse.wikitext && data.parse.wikitext["*"];
    if (!wt) { log(`${year}: no page`); continue; }
    const rows = parsePage(wt, year);
    perYear[year] = rows.length;
    log(`${year}: ${rows.length} rows`);
    items.push(...rows);
    await new Promise((r) => setTimeout(r, 400));
  }
  return { items, perYear };
}

function write(outPath, items, perYear) {
  const seen = new Set();
  const uniq = items.filter((x) => {
    const k = `${x.year}|${x.toyNumber}|${x.name}|${x.series}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const payload = {
    source: {
      name: "Hot Wheels Wiki - List of YYYY Hot Wheels",
      url: "https://hotwheels.fandom.com",
      license: "CC BY-SA 3.0",
      importedAt: new Date().toISOString(),
    },
    count: uniq.length,
    perYear,
    items: uniq,
  };
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmp = `${outPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload));
  fs.renameSync(tmp, outPath);
  return payload;
}

module.exports = { importCatalog, parsePage, write, clean };

if (require.main === module) {
  const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > -1 ? process.argv[i + 1] : d; };
  const dataDir = process.env.DATA_DIR || path.join(__dirname, "..", "storage");
  const out = arg("out", path.join(dataDir, "catalog.json"));
  importCatalog({ from: Number(arg("from", 1968)), to: Number(arg("to", new Date().getFullYear() + 1)), log: (m) => console.log(m) })
    .then(({ items, perYear }) => {
      if (items.length < 500) { console.error(`Refusing to write: only ${items.length} rows (network or format problem).`); process.exit(2); }
      if (process.argv.includes("--dry")) { console.log(`dry run: ${items.length} rows`); return; }
      const p = write(out, items, perYear);
      console.log(`wrote ${p.count} rows to ${out}`);
    })
    .catch((e) => { console.error(e); process.exit(1); });
}
