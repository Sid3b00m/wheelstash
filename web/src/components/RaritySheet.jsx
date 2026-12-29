import { useState } from "preact/hooks";
import { api } from "../api.js";
import { Sheet, Thumb } from "../ui.jsx";
import { raritySheet, loadRarity, loadCars, loadHunt, toast, askConfirm } from "../state.js";
import { BADGE_LABELS, fileToResizedDataUrl } from "../util.js";

export function RaritySheet() {
  const s = raritySheet.value;
  if (!s) return null;
  return <RarityForm key={s.key} item={s.item} />;
}

function RarityForm({ item }) {
  const [f, setF] = useState({
    name: item?.name || "", category: item?.category || "STH", year: item?.year || "", color: item?.color || "",
    toyNumber: item?.toyNumber || "", collectorNumber: item?.collectorNumber || "", series: item?.series || "",
    valueEstimate: item?.valueEstimate || "", huntEligible: item ? Boolean(item.huntEligible) : true,
    notes: item?.notes || "", imageUrl: item?.imageUrl || "", imageSource: item?.imageSource || "",
  });
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.currentTarget.value }));
  const close = () => { raritySheet.value = null; };

  async function upload(e) {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = "";
    if (!file) return;
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      const saved = await api("/api/uploads", { method: "POST", body: JSON.stringify({ dataUrl, filename: file.name }) });
      setF((p) => ({ ...p, imageUrl: saved.url, imageSource: "user" }));
    } catch (x) { setErr(x.message); }
  }
  async function save(e) {
    e.preventDefault(); if (busy) return; setBusy(true); setErr("");
    try {
      const payload = { ...f, valueIsEstimate: true };
      if (item?.id) await api(`/api/rarity/${encodeURIComponent(item.id)}`, { method: "PUT", body: JSON.stringify(payload) });
      else await api("/api/rarity", { method: "POST", body: JSON.stringify(payload) });
      toast("Saved", "ok"); close();
      await loadRarity(); await Promise.all([loadCars(), loadHunt()]);
    } catch (x) { setErr(x.message); setBusy(false); }
  }
  async function remove() {
    if (!(await askConfirm({ title: "Delete this rarity entry?", message: f.name, confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/api/rarity/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      toast("Deleted", "ok"); close();
      await loadRarity(); await Promise.all([loadCars(), loadHunt()]);
    } catch (x) { setErr(x.message); }
  }
  return (
    <Sheet title={item ? "Edit rarity entry" : "Add rarity entry"} onClose={close} full
      footer={<>
        {item ? <button type="button" class="btn danger" style="flex:0 0 auto" onClick={remove}>Delete</button> : <button type="button" class="btn ghost" onClick={close}>Cancel</button>}
        <button type="submit" form="rarityForm" class="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </>}>
      <form id="rarityForm" class="form-grid cols" onSubmit={save}>
        <label class="field span">Name *<input required maxLength={160} value={f.name} onInput={set("name")} /></label>
        <label class="field">Category
          <select value={f.category} onChange={set("category")}>{Object.entries(BADGE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </label>
        <label class="field">Year<input type="number" inputMode="numeric" min="1968" max="2035" value={f.year} onInput={set("year")} /></label>
        <label class="field">Color<input maxLength={80} value={f.color} onInput={set("color")} /></label>
        <label class="field">Toy number<input maxLength={40} autoCapitalize="characters" value={f.toyNumber} onInput={set("toyNumber")} /></label>
        <label class="field">Collector #<input maxLength={40} placeholder="e.g. 13/250" value={f.collectorNumber} onInput={set("collectorNumber")} /></label>
        <label class="field">Series<input maxLength={160} value={f.series} onInput={set("series")} /></label>
        <label class="field">Value estimate<input maxLength={80} placeholder="$25–120" value={f.valueEstimate} onInput={set("valueEstimate")} /></label>
        <label class="field check span"><input type="checkbox" checked={f.huntEligible} onChange={(e) => setF((p) => ({ ...p, huntEligible: e.currentTarget.checked }))} /> Include in weekly hunt list</label>
        <label class="field span">Notes<textarea rows={3} maxLength={2000} value={f.notes} onInput={set("notes")} /></label>
        <div class="span photo-row">
          <Thumb url={f.imageUrl} name={f.name} lg />
          <div class="photo-actions">
            <label class="btn">Upload photo<input type="file" accept="image/*" hidden onChange={upload} /></label>
            <input class="input" maxLength={500} placeholder="Photo URL" inputMode="url" value={f.imageUrl} onInput={(e) => setF((p) => ({ ...p, imageUrl: e.currentTarget.value, imageSource: e.currentTarget.value ? "user" : "" }))} />
          </div>
        </div>
        {err ? <p class="form-error span" role="alert">{err}</p> : null}
      </form>
    </Sheet>
  );
}
