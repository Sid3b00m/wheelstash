import { useState } from "preact/hooks";
import { Thumb, Badges, Icon, useWikiPhotos } from "../ui.jsx";
import { rarity, openRaritySheet } from "../state.js";
import { BADGE_LABELS } from "../util.js";

export function Rarity() {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const r = rarity.value;
  const needle = q.trim().toLowerCase();
  const items = (r.items || []).filter((it) => {
    if (cat && it.category !== cat) return false;
    if (!needle) return true;
    return [it.name, it.series, it.color, it.toyNumber, it.collectorNumber, it.notes, String(it.year || "")].join(" ").toLowerCase().includes(needle);
  });
  const src = r.source || {};
  const photoOf = useWikiPhotos(items);
  return (
    <>
      <div class="page-head">
        <h1>Rarity list</h1>
        <button type="button" class="btn primary sm" onClick={() => openRaritySheet(null)}><Icon name="plus" size={18} /> Add</button>
      </div>
      <div class="searchbar" style="position:static">
        <input class="input" type="search" placeholder="Search rarity list…" aria-label="Search rarity list" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      </div>
      <div class="chips" role="group" aria-label="Category">
        <button type="button" class="chip" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>
        {Object.entries(BADGE_LABELS).map(([k, v]) => <button key={k} type="button" class="chip" aria-pressed={cat === k} onClick={() => setCat(k)}>{v}</button>)}
      </div>
      <p class="hint">{src.notes || "Values marked with * are estimates, not live market prices."}</p>
      {(src.sources || []).length ? <details class="hint"><summary style="min-height:44px;display:flex;align-items:center">Sources</summary><div class="menu-list">{(src.sources || []).map((s, i) => <a key={i} class="menu-item" href={s.url} target="_blank" rel="noopener" style="color:var(--accent)">{s.title}</a>)}</div></details> : null}
      <div class="carlist cards">
        {items.map((it) => (
          <button type="button" class="car" key={it.id} onClick={() => openRaritySheet(it)} aria-label={`Edit ${it.name}`}>
            <Thumb url={photoOf(it)} name={it.name} />
            <span class="body">
              <span class="name">{it.name}</span>
              <span class="meta">{[it.year, it.color, it.toyNumber, it.series].filter(Boolean).join(" · ")}</span>
              <Badges list={[it.category]} />
              {it.valueEstimate ? <span class="meta">{it.valueEstimate}{it.valueIsEstimate !== false ? " *" : ""}{it.huntEligible ? " · on hunt list" : ""}</span> : null}
            </span>
          </button>
        ))}
      </div>
      {!items.length ? <div class="empty"><h3>No entries</h3><p>Nothing matches your search.</p></div> : null}
    </>
  );
}
