import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api.js";
import { Icon, Thumb, Badges, Sheet } from "../ui.jsx";
import { cars, stats, carsLoading, filters, loadCars, openCarSheet, scanOpen, filterSheet, loadError, toast } from "../state.js";
import { carImage, debounce } from "../util.js";
import { lookupPayload, prefillFromLookup } from "./Scan.jsx";

const RARITY_CHIPS = [["", "All"], ["RARE", "Rare"], ["STH", "STH"], ["TH", "TH"], ["CHASE", "Chase"], ["RLC", "RLC"], ["ERROR", "Error"], ["HIGH", "High value"]];
const SORTS = [
  ["series:asc", "Series (number order)"], ["name:asc", "Name A–Z"], ["name:desc", "Name Z–A"],
  ["year:desc", "Year newest"], ["year:asc", "Year oldest"], ["quantity:desc", "Quantity"], ["storage:asc", "Storage"],
];

async function openCar(id) {
  try { openCarSheet(await api(`/api/cars/${id}`)); } catch (e) { toast(e.message, "error"); }
}

function CarCard({ car }) {
  const col = car.collectorNumber || car.effectiveCollectorNumber || "";
  const meta = [car.year, car.color, car.toyNumber, col].filter(Boolean).join(" · ");
  const value = (car.rarityMatches || []).map((m) => m.valueEstimate).filter(Boolean)[0];
  return (
    <button type="button" class="car" onClick={() => openCar(car.id)} aria-label={`Edit ${car.name}`}>
      <Thumb url={carImage(car)} name={car.name} />
      <span class="body">
        <span class="name">{car.name}</span>
        {meta ? <span class="meta">{meta}</span> : null}
        {car.storageLocation ? <span class="meta">📦 {car.storageLocation}</span> : null}
        <Badges list={car.rarityBadges} />
        {value ? <span class="meta">{value} est.</span> : null}
      </span>
      {Number(car.quantity) > 1 ? <span class="qty" aria-label={`Quantity ${car.quantity}`}>×{car.quantity}</span> : null}
    </button>
  );
}

function groupCars(list, bySeries) {
  if (!bySeries) return [{ label: "", items: list }];
  const groups = [];
  for (const car of list) {
    const label = car.seriesGroup || "No series";
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.items.push(car);
    else groups.push({ label, items: [car] });
  }
  return groups;
}

function countText(items) {
  const pieces = items.reduce((n, c) => n + (Number(c.quantity) || 1), 0);
  const cars = `${items.length} ${items.length === 1 ? "car" : "cars"}`;
  return items.length === pieces ? cars : `${cars} · ${pieces} pcs`;
}

function DesktopTable({ groups }) {
  return (
    <div class="dt-table">
      <table class="grid">
        <thead><tr><th /><th>Name</th><th>Series</th><th>Year</th><th>Color</th><th>Condition</th><th>Qty</th><th>Storage</th><th>Toy #</th><th>Rarity</th></tr></thead>
        <tbody>
          {groups.flatMap((g) => [
            g.label ? <tr class="group" key={`g-${g.label}`}><td colSpan={10}>{g.label} <span class="muted">· {countText(g.items)}</span></td></tr> : null,
            ...g.items.map((c) => (
              <tr class="row" key={c.id} onClick={() => openCar(c.id)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") openCar(c.id); }}>
                <td><Thumb url={carImage(c)} name={c.name} /></td>
                <td><strong>{c.name}</strong>{c.casting && c.casting !== c.name ? <div class="muted">{c.casting}</div> : null}</td>
                <td>{c.series}</td><td>{c.year ?? ""}</td><td>{c.color}</td><td>{c.condition}</td><td>{c.quantity}</td><td>{c.storageLocation}</td>
                <td>{c.toyNumber}{(c.collectorNumber || c.effectiveCollectorNumber) ? <div class="muted">{c.collectorNumber || c.effectiveCollectorNumber}</div> : null}</td>
                <td><Badges list={c.rarityBadges} /></td>
              </tr>
            )),
          ])}
        </tbody>
      </table>
    </div>
  );
}

export function FilterSheet() {
  if (!filterSheet.value) return null;
  const f = filters.value;
  const close = () => { filterSheet.value = false; };
  return (
    <Sheet title="Sort & filter" onClose={close}
      footer={<button type="button" class="btn primary" onClick={close}>Done</button>}>
      <label class="field">Sort by
        <select value={f.sort} onChange={(e) => { filters.value = { ...f, sort: e.currentTarget.value }; loadCars(); }}>
          {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <div class="section-title">Rarity</div>
      <div class="chips" style="flex-wrap:wrap">
        {RARITY_CHIPS.map(([v, l]) => <button key={v} type="button" class="chip" aria-pressed={f.rarity === v} onClick={() => { filters.value = { ...f, rarity: v }; loadCars(); }}>{l}</button>)}
      </div>
    </Sheet>
  );
}

export function Collection() {
  const f = filters.value;
  const [q, setQ] = useState(f.q);
  const [num, setNum] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const run = useRef(debounce(() => loadCars().catch(() => {}), 250)).current;
  useEffect(() => () => run.cancel(), []);
  const onSearch = (e) => { const v = e.currentTarget.value; setQ(v); filters.value = { ...filters.value, q: v }; run(); };
  const sort = f.sort.split(":")[0];
  const groups = groupCars(cars.value, sort === "series");
  const empty = !carsLoading.value && !cars.value.length;
  const filtered = Boolean(f.q || f.rarity);
  const s = stats.value;
  const activeFilters = (f.rarity ? 1 : 0) + (f.sort !== "series:asc" ? 1 : 0);

  async function lookupNumber(e) {
    e.preventDefault();
    const text = num.trim();
    if (!text || lookupBusy) return;
    setLookupBusy(true);
    try { prefillFromLookup(await lookupPayload({ query: text, text })); setNum(""); }
    catch (x) { toast(x.message, "error"); }
    finally { setLookupBusy(false); }
  }

  return (
    <>
      <div class="searchbar">
        <input class="input" type="search" enterKeyHint="search" placeholder="Search name, series, toy #…" aria-label="Search collection" value={q} onInput={onSearch} />
        <button type="button" class="icon-btn" aria-label={`Sort and filter${activeFilters ? ` (${activeFilters} active)` : ""}`} onClick={() => { filterSheet.value = true; }} style={activeFilters ? "border-color:var(--accent);color:var(--accent)" : ""}><Icon name="filter" /></button>
      </div>
      <div class="chips" role="group" aria-label="Rarity filter">
        {RARITY_CHIPS.map(([v, l]) => <button key={v} type="button" class="chip" aria-pressed={f.rarity === v} onClick={() => { filters.value = { ...f, rarity: v }; loadCars(); }}>{l}</button>)}
      </div>
      {!empty ? <div class="statstrip"><span><b>{s.entries ?? 0}</b> cars</span><span><b>{s.pieces ?? 0}</b> pieces</span><span><b>{s.rare ?? 0}</b> rare</span></div> : null}

      <div class="fabs">
        <button type="button" class="fab secondary" onClick={() => openCarSheet(null)}><Icon name="plus" size={20} /> Add manually</button>
        <button type="button" class="fab" onClick={() => { scanOpen.value = true; }}><Icon name="scan" size={22} /> Scan</button>
      </div>

      <form class="searchbar" style="position:static;padding:0 0 10px" onSubmit={lookupNumber}>
        <label class="sr-only" for="numIn">Add by car number</label>
        <input id="numIn" class="input" placeholder="Add by toy # or 13/250" autoCapitalize="characters" autoComplete="off" spellCheck={false} value={num} maxLength={40} onInput={(e) => setNum(e.currentTarget.value)} />
        <button type="submit" class="btn" disabled={lookupBusy || !num.trim()}>{lookupBusy ? "…" : "Look up"}</button>
      </form>

      {carsLoading.value ? <div class="carlist">{[0, 1, 2, 3].map((i) => <div class="skeleton" key={i} />)}</div> : null}
      {loadError.value ? <p class="form-error" role="alert">Could not load the app: {loadError.value}</p> : null}
      {empty ? (
        <div class="empty">
          <h3>{filtered ? "No cars match" : "No cars yet"}</h3>
          <p>{filtered ? "Try a different search or clear the filter." : "Tap Scan to identify a car with your camera, or add one manually."}</p>
          {filtered ? <button type="button" class="btn" onClick={() => { setQ(""); filters.value = { ...f, q: "", rarity: "" }; loadCars(); }}>Clear filters</button> : null}
        </div>
      ) : null}

      <div class="mobile-only">
        {groups.map((g, gi) => (
          <section key={`${g.label}-${gi}`}>
            {g.label ? <div class="series-head"><strong>{g.label}</strong><span>{countText(g.items)}</span></div> : null}
            <div class="carlist">{g.items.map((c) => <CarCard key={c.id} car={c} />)}</div>
          </section>
        ))}
      </div>
      {!empty && !carsLoading.value ? <DesktopTable groups={groups} /> : null}
    </>
  );
}
