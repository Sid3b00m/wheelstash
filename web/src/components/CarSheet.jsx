import { useEffect, useState } from "preact/hooks";
import { api } from "../api.js";
import { Sheet, Thumb } from "../ui.jsx";
import { carSheet, conditions, currentUserId, loadCars, loadHunt, toast, askConfirm } from "../state.js";
import { readFileAsDataUrl, fileToResizedDataUrl } from "../util.js";

function Field({ label, children, cls = "" }) {
  return <label class={`field ${cls}`}>{label}{children}</label>;
}

export function CarSheet() {
  const s = carSheet.value;
  if (!s) return null;
  return <CarForm key={s.key} car={s.car} options={s.options} />;
}

function CarForm({ car, options }) {
  const editing = Boolean(car?.id);
  const existing = car?.imageUrl || car?.ownImageUrl || "";
  const [f, setF] = useState({
    name: car?.name || "", series: car?.series || "", year: car?.year || "", color: car?.color || "",
    condition: car?.condition || "", quantity: car?.quantity || 1, storageLocation: car?.storageLocation || "",
    toyNumber: car?.toyNumber || "", collectorNumber: car?.collectorNumber || "", upc: car?.upc || "",
    casting: car?.casting || "", notes: car?.notes || "", rarity: car?.rarity || "",
  });
  const [imageUrl, setImageUrl] = useState(existing.startsWith("http") || existing.startsWith("/") ? existing : "");
  const [pending, setPending] = useState(options.pendingPhoto || car?.pendingPhoto || "");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(editing);
  const [dirty, setDirty] = useState(false);
  const set = (k) => (e) => { setDirty(true); setF((p) => ({ ...p, [k]: e.currentTarget.value })); };
  const close = () => { carSheet.value = null; };
  const preview = pending || imageUrl;

  // Flag a Treasure Hunt from the toy number, however the car was added.
  useEffect(() => {
    const toy = f.toyNumber.trim().toUpperCase();
    const casting = f.casting || f.name;
    if (f.rarity || toy.length < 5 || !casting) return;
    const t = setTimeout(() => {
      api(`/api/releases?casting=${encodeURIComponent(casting)}`).then((r) => {
        const hit = (r.releases || []).find((x) => x.toyNumber === toy && x.rarity);
        if (hit) setF((p) => (p.rarity ? p : { ...p, rarity: hit.rarity }));
      }).catch(() => {});
    }, 600);
    return () => clearTimeout(t);
  }, [f.toyNumber, f.casting, f.name]);

  async function pickFile(e) {
    const file = e.currentTarget.files && e.currentTarget.files[0];
    e.currentTarget.value = "";
    if (!file) return;
    try { setPending(await fileToResizedDataUrl(file)); setImageUrl(""); setDirty(true); }
    catch (x) { setErr(x.message); }
  }

  async function save(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr("");
    try {
      let img = imageUrl.trim();
      if (pending && pending.startsWith("data:")) {
        const saved = await api("/api/uploads", { method: "POST", body: JSON.stringify({ dataUrl: pending }) });
        img = saved.url || "";
      }
      const payload = { ...f, imageUrl: img, ownImageUrl: img, userId: currentUserId.value };
      if (editing) await api(`/api/cars/${car.id}`, { method: "PUT", body: JSON.stringify(payload) });
      else await api("/api/cars", { method: "POST", body: JSON.stringify(payload) });
      toast(editing ? "✓ Saved" : `✓ Added ${f.name || "car"} to your collection`, "ok");
      close();
      await Promise.all([loadCars(), loadHunt()]);
    } catch (x) { setErr(x.message); setBusy(false); }
  }

  async function remove() {
    if (!(await askConfirm({ title: "Delete this car?", message: `"${f.name}" will be removed from this collection.`, confirmLabel: "Delete", danger: true }))) return;
    try {
      await api(`/api/cars/${car.id}`, { method: "DELETE" });
      toast("Deleted", "ok"); close();
      await Promise.all([loadCars(), loadHunt()]);
    } catch (x) { setErr(x.message); }
  }

  const title = options.title || (editing ? "Edit car" : "Add car");
  return (
    <Sheet title={title} onClose={close} full dirty={dirty}
      footer={<>
        {editing ? <button type="button" class="btn danger" style="flex:0 0 auto" onClick={remove}>Delete</button> : <button type="button" class="btn ghost" onClick={close}>Cancel</button>}
        <button type="submit" form="carForm" class="btn primary" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </>}>
      <form id="carForm" class="form-grid cols" onSubmit={save}>
        {options.banner ? <div class="alert span" dangerouslySetInnerHTML={{ __html: options.banner }} /> : null}
        <Field label="Name *" cls="span"><input required maxLength={160} value={f.name} onInput={set("name")} autoCapitalize="words" /></Field>
        <Field label="Series"><input maxLength={160} value={f.series} onInput={set("series")} /></Field>
        <div class="two">
          <Field label="Year"><input type="number" inputMode="numeric" min="1968" max="2035" value={f.year} onInput={set("year")} /></Field>
          <Field label="Quantity"><input type="number" inputMode="numeric" min="1" max="9999" required value={f.quantity} onInput={set("quantity")} /></Field>
        </div>
        <Field label="Color"><input maxLength={80} value={f.color} onInput={set("color")} /></Field>
        <Field label="Toy number"><input maxLength={40} placeholder="e.g. JJM15" autoCapitalize="characters" autoCorrect="off" spellCheck={false} value={f.toyNumber} onInput={set("toyNumber")} /></Field>
        {f.rarity ? <p class="alert span" role="status"><strong>Rare find:</strong> {f.rarity === "STH" ? "Super Treasure Hunt" : "Treasure Hunt"}</p> : null}
        <Field label="Rarity" cls="span">
          <select value={f.rarity} onChange={set("rarity")}>
            <option value="">Regular</option>
            <option value="TH">Treasure Hunt</option>
            <option value="STH">Super Treasure Hunt</option>
          </select>
        </Field>
        <div class="span photo-row">
          <Thumb url={preview} name={f.name || "car"} lg />
          <div class="photo-actions">
            <label class="btn">Take / choose photo<input type="file" accept="image/*" capture="environment" hidden onChange={pickFile} /></label>
            {preview ? <button type="button" class="btn ghost sm" onClick={() => { setPending(""); setImageUrl(""); setDirty(true); }}>Remove photo</button> : null}
          </div>
        </div>
        <button type="button" class="btn ghost span" aria-expanded={more} onClick={() => setMore(!more)}>{more ? "Hide details" : "More details"}</button>
        {more ? <>
          <Field label="Condition">
            <select value={f.condition} onChange={set("condition")}>
              <option value="" />
              {conditions.value.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </Field>
          <Field label="Storage location"><input maxLength={160} placeholder="Bin, shelf, display…" value={f.storageLocation} onInput={set("storageLocation")} /></Field>
          <Field label="Collector #"><input maxLength={40} placeholder="e.g. 13/250" value={f.collectorNumber} onInput={set("collectorNumber")} /></Field>
          <Field label="UPC / barcode"><input maxLength={20} inputMode="numeric" value={f.upc} onInput={set("upc")} /></Field>
          <Field label="Casting"><input maxLength={160} placeholder="If different from the name" value={f.casting} onInput={set("casting")} /></Field>
          <Field label="Photo URL"><input maxLength={500} placeholder="https://…" value={imageUrl} onInput={(e) => { setPending(""); setImageUrl(e.currentTarget.value); setDirty(true); }} inputMode="url" /></Field>
          <Field label="Notes" cls="span"><textarea rows={3} maxLength={2000} value={f.notes} onInput={set("notes")} /></Field>
        </> : null}
        {err ? <p class="form-error span" role="alert">{err}</p> : null}
      </form>
    </Sheet>
  );
}
