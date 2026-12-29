"use strict";
// Per-casting release list (color, series, toy number, photo link, Treasure Hunt flag) from the
// Hot Wheels Wiki casting page. Text is cached on disk; photos are only linked, never copied.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { clean } = require("../tools/import-catalog");

const API = "https://hotwheels.fandom.com/api.php";
const UA = "wheelstash/1.0 (self-hosted collection tracker)";
const TTL_MS = 30 * 86400000;

// Split a table row into raw cells; continuation lines stay with their cell.
function splitCells(row) {
  const cells = [];
  let cur = null;
  for (const line of row.split("\n")) {
    if (/^\s*\|\}/.test(line)) break;
    const m = line.match(/^\s*([|!])(.*)$/);
    if (m) {
      if (cur !== null) cells.push(cur);
      const parts = m[2].split(m[1] === "!" ? /!!|\|\|/ : /\|\|/);
      cells.push(...parts.slice(0, -1));
      cur = parts[parts.length - 1];
    } else if (cur !== null) cur += "\n" + line;
  }
  if (cur !== null) cells.push(cur);
  return cells.map((c) => {
    const a = c.match(/^((?:\s*[a-z-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s|\[]+))+\s*)\|(?!\|)([\s\S]*)$/i);
    const attrs = a ? a[1] : "";
    return {
      text: a ? a[2] : c,
      rows: Number((attrs.match(/rowspan\s*=\s*"?(\d+)/i) || [])[1] || 1),
      cols: Number((attrs.match(/colspan\s*=\s*"?(\d+)/i) || [])[1] || 1),
    };
  });
}

// Expand rowspan/colspan into a rectangular grid of strings.
function grid(table) {
  const rows = ("\n" + table.replace(/^\{\|[^\n]*\n?/, "")).split(/\n\s*\|-[^\n]*/).filter((r) => r.trim());
  const carry = [];
  const out = [];
  for (const row of rows) {
    const cells = splitCells(row);
    if (!cells.length) continue;
    const line = [];
    let col = 0;
    const fill = () => { while (carry[col] && carry[col].left > 0) { line[col] = carry[col].text; carry[col].left--; col++; } };
    for (const c of cells) {
      for (let k = 0; k < c.cols; k++) {
        fill();
        line[col] = c.text;
        if (c.rows > 1) carry[col] = { text: c.text, left: c.rows - 1 };
        col++;
      }
    }
    fill();
    out.push({ header: /^\s*!/m.test(row), cells: line });
  }
  return out;
}

function rarityOf(series, notes) {
  if (/super\s+treasure\s*hunt|trea\$ure\s+hunt\$|\$th\b/i.test(series)) return "STH";
  // In notes, only count a statement about this release, not "also has a Super Treasure Hunt version".
  const own = notes.split(/\||\.\s+/).map((s) => s.trim())
    .filter((s) => !/\b(not|also|see|unlike|based on|same as|like the|version of|similar)\b/i.test(s));
  if (own.some((s) => /^\W*(20\d\d\s+)?super\s+treasure\s*hunt/i.test(s) || /trea\$ure\s+hunt\$/i.test(s))) return "STH";
  if (/treasure\s*hunt/i.test(series) || own.some((s) => /^\W*(20\d\d\s+)?(regular\s+)?treasure\s*hunt/i.test(s))) return "TH";
  return "";
}

function parseReleases(wikitext) {
  const out = [];
  for (const table of wikitext.match(/\{\|[\s\S]*?\n\s*\|\}/g) || []) {
    const rows = grid(table);
    const head = rows.find((r) => r.header);
    if (!head) continue;
    const names = head.cells.map((c) => clean(c || "").toLowerCase());
    const find = (re, not) => names.findIndex((n) => re.test(n) && !(not && not.test(n)));
    const idx = {
      year: find(/^year/), series: find(/^series/), color: find(/colou?r/, /base|window|interior|wheel|rim/),
      tampo: find(/tampo|deco|sticker/), wheels: find(/wheel/), toy: find(/^toy/), notes: find(/note/), photo: find(/photo|image|pic/),
    };
    if (idx.year < 0 || idx.color < 0) continue;
    for (const r of rows) {
      if (r.header) continue;
      const raw = (k) => (idx[k] < 0 ? "" : String(r.cells[idx[k]] || ""));
      const get = (k) => clean(raw(k));
      const year = Number((get("year").match(/(19|20)\d\d/) || [])[0]) || null;
      const color = get("color").replace(/\s*\|\s*/g, " ").trim();
      if (!year && !color) continue;
      let file = (raw("photo").match(/\[\[\s*(?:File|Image)\s*:\s*([^|\]]+)/i) || [])[1] || "";
      if (/not.?available|placeholder|no.?(image|photo)/i.test(file)) file = "";
      const series = get("series").replace(/\s*\|\s*/g, " · ");
      out.push({
        year, color, series,
        tampo: get("tampo").replace(/\s*\|\s*/g, " "),
        wheels: get("wheels"),
        toyNumber: (get("toy").toUpperCase().match(/\b[A-Z0-9]{4,6}\b/) || [""])[0],
        rarity: rarityOf(series, get("notes")),
        file: file.trim(),
      });
    }
  }
  return out;
}

async function api(params) {
  const res = await fetch(`${API}?${new URLSearchParams({ format: "json", ...params })}`, {
    headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`wiki returned ${res.status}`);
  return res.json();
}

async function photoUrls(files) {
  const urls = new Map();
  for (let i = 0; i < files.length; i += 40) {
    const q = (await api({ action: "query", titles: files.slice(i, i + 40).map((f) => `File:${f}`).join("|"), prop: "imageinfo", iiprop: "url", iiurlwidth: "240" })).query || {};
    const back = new Map((q.normalized || []).map((n) => [n.to, n.from]));
    for (const p of Object.values(q.pages || {})) {
      const info = p.imageinfo && p.imageinfo[0];
      if (info) urls.set((back.get(p.title) || p.title).replace(/^File:/, ""), info.thumburl || info.url);
    }
  }
  return urls;
}

async function getReleases(dataDir, casting) {
  const name = String(casting || "").replace(/[\s|]+$/, "").trim();
  if (!name || name.length > 120 || /[#<>\[\]{}|\n]/.test(name)) return [];
  const dir = path.join(dataDir, "releases");
  const file = path.join(dir, `${crypto.createHash("sha1").update(name.toLowerCase()).digest("hex")}.json`);
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, "utf8")); } catch (_) { /* not cached */ }
  if (cached && Date.now() - cached.at < TTL_MS) return cached.releases;
  try {
    const page = async (title) => (await api({ action: "parse", page: title, prop: "wikitext", redirects: "1" })).parse?.wikitext?.["*"] || "";
    const text = await page(name);
    const releases = parseReleases(text);
    // A shared name ("Custom Cougar") is a choose-which-casting page: merge the castings it links to.
    if (!releases.length && /\{\{\s*disambig/i.test(text)) {
      const links = [...text.matchAll(/^\*\s*\[\[([^\]|#]+)/gm)].map((m) => m[1].trim()).slice(0, 3);
      for (const title of links) releases.push(...parseReleases(await page(title)));
    }
    const urls = await photoUrls([...new Set(releases.map((r) => r.file).filter(Boolean))]);
    for (const r of releases) { r.imageUrl = urls.get(r.file) || ""; delete r.file; }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ at: Date.now(), name, releases }));
    return releases;
  } catch (err) {
    console.warn(`releases for "${name}" failed: ${err.message}`);
    return cached ? cached.releases : [];
  }
}

// Photo for one rarity/hunt entry: exact toy number, else same year + same color. Never a guess.
async function findPhoto(dataDir, item) {
  const list = (await getReleases(dataDir, item.name)).filter((r) => r.imageUrl);
  const toy = String(item.toyNumber || "").toUpperCase();
  let hit = toy && list.find((r) => r.toyNumber === toy);
  if (!hit && item.year && item.color) {
    const c = String(item.color).toLowerCase();
    hit = list.find((r) => r.year === Number(item.year) && r.color.toLowerCase() === c);
  }
  return hit ? hit.imageUrl : "";
}

module.exports = { parseReleases, rarityOf, getReleases, findPhoto };
