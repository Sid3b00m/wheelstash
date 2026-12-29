import { useEffect, useState } from "preact/hooks";
import { api } from "../api.js";
import { Badges } from "../ui.jsx";

const words = (s) => String(s || "").toLowerCase().match(/[a-z]{3,}/g) || [];
const castingOf = (c) => String(c.casting || c.name || "").replace(/[\s|]+$/, "");

// Every release of the matched casting(s), with photo and color. Falls back to the plain matches.
export function Releases({ cands, seen, onPick }) {
  const names = [...new Set(cands.map(castingOf).filter(Boolean))].slice(0, 3);
  const key = names.join("|");
  const [data, setData] = useState(null);
  const [limit, setLimit] = useState(20);
  useEffect(() => {
    let live = true;
    setData(null);
    Promise.all(names.map((n) => api(`/api/releases?casting=${encodeURIComponent(n)}`)
      .then((r) => r.releases || []).catch(() => []))).then((lists) => live && setData(lists));
    return () => { live = false; };
  }, [key]);

  const want = words(seen?.color);
  const toy = String(seen?.toyNumber || "").toUpperCase();
  const rows = [];
  names.forEach((name, i) => {
    const list = data?.[i] || [];
    if (list.length) list.forEach((r) => rows.push({ ...r, name, casting: name }));
    else cands.filter((c) => castingOf(c) === name).forEach((c) => rows.push({ ...c, rarity: (c.rarityBadges || []).find((b) => b === "TH" || b === "STH") || "" }));
  });
  const score = (r) => (toy && r.toyNumber === toy ? 100 : 0) + want.filter((w) => words(r.color).includes(w)).length * 2 + (words(r.color)[0] === want[0] ? 1 : 0);
  rows.sort((a, b) => score(b) - score(a) || (b.year || 0) - (a.year || 0));

  if (!data) return <p class="hint" style="margin:0"><span class="spinner" /> Loading releases…</p>;
  return <>
    <p class="hint" style="margin:0">{rows.length} releases, closest color first. Photos from the Hot Wheels Wiki.</p>
    {rows.slice(0, limit).map((r, i) => (
      <button type="button" class="hit release" key={i} onClick={() => onPick(r)}>
        {r.imageUrl ? <img referrerpolicy="no-referrer" loading="lazy" alt="" src={r.imageUrl} /> : <span class="nophoto">No photo</span>}
        <span class="info">
          <strong>{r.name}</strong>
          <span>{r.color || "Color not listed"}</span>
          <span class="muted">{[r.year, r.series, r.toyNumber].filter(Boolean).join(" · ")}</span>
          {r.rarity ? <Badges list={[r.rarity]} /> : null}
        </span>
      </button>
    ))}
    {rows.length > limit ? <button type="button" class="btn" onClick={() => setLimit(limit + 40)}>Show more ({rows.length - limit})</button> : null}
  </>;
}
