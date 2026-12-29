import { useEffect, useRef, useState } from "preact/hooks";
import { api } from "../api.js";
import { Sheet, Badges } from "../ui.jsx";
import { scanOpen, currentUserId, openCarSheet, toast } from "../state.js";
import { badgeLabel } from "../util.js";
import { ensureScanLibs, drawToCanvas, canvasToDataUrl, fileToScanDataUrl, detectBarcodes, recognizeText, openCamera, listCameras, tuneTrack, setZoom, refocus, getSavedCamera, saveCamera } from "../scanlib.js";

const MAX_PHOTOS = 4;
const LOOSE_STEPS = [
  { key: "top", label: "Top or side of the car" },
  { key: "base", label: "Underside (flip it over: the base text is the key)" },
];
const MODE_KEY = "hw-scan-mode";
const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function candidateBanner(result, picked) {
  const badges = (picked?.rarityBadges || result.prefill?.rarityBadges || [])
    .map((c) => `<span class="badge ${esc(c)}">${esc(badgeLabel(c))}</span>`).join(" ");
  const owned = result.alreadyOwned && result.alreadyOwned[0];
  const parts = [];
  if (owned) parts.push(`Already in this collection (qty ${esc(owned.quantity)}). Saving will set the quantity to ${esc(owned.suggestedQuantity)}.`);
  if (badges) parts.push(badges);
  if (!owned && !badges && result.prefill?.toyNumber) parts.push("No rarity match yet — check the fields before saving.");
  return parts.join(" ");
}

function aiBanner(ai) {
  if (!ai) return "";
  const pct = Math.round((ai.confidence || 0) * 100);
  const read = [ai.name, ai.year, ai.color, ai.series, ai.toyNumber, ai.collectorNumber].filter(Boolean).join(" · ");
  const photos = ai.photos > 1 ? `, ${ai.photos} photos` : "";
  const warn = ai.lowConfidence ? (ai.mode === "loose" ? ` <strong>Low confidence:</strong> add a sharp photo of the underside (the base).` : ` <strong>Low confidence:</strong> try a clearer photo or add the back of the card.`) : "";
  const loose = ai.mode === "loose" && ai.year ? ` Base copyright year ${esc(ai.year)} is the casting year, not the release year.` : "";
  const confirmed = ai.dbConfirmed ? " Matched in the catalog by toy/collector number." : "";
  return `<div><strong>AI suggestion</strong> (${pct}% sure${photos}, ${((ai.latencyMs || 0) / 1000).toFixed(1)}s): ${esc(read || "nothing readable")}.${confirmed}${loose}${warn} Check every field before saving.</div>`;
}

// Open the car form from a lookup result (same behavior as the classic UI).
export function prefillFromLookup(result, { candidate, imageUrl = "", asNew = false, extraBanner = "" } = {}) {
  const owned = result.alreadyOwned && result.alreadyOwned[0];
  const base = candidate || result.prefill || {};
  const isData = imageUrl && String(imageUrl).startsWith("data:");
  if (owned && !asNew) {
    openCarSheet({
      ...owned, quantity: owned.suggestedQuantity,
      collectorNumber: base.collectorNumber || owned.collectorNumber || "",
      upc: base.upc || owned.upc || result.query?.upc || "",
      imageUrl: owned.imageUrl || (imageUrl && !isData ? imageUrl : ""),
    }, { title: "Add another?", banner: [extraBanner, candidateBanner(result, owned)].filter(Boolean).join(" "), pendingPhoto: isData ? imageUrl : "" });
    return;
  }
  openCarSheet({
    name: base.name || "", series: base.series || "", year: base.year || "", color: base.color || "",
    toyNumber: base.toyNumber || "", collectorNumber: base.collectorNumber || "",
    upc: base.upc || result.query?.upc || "", casting: base.casting || "",
    imageUrl: imageUrl && !isData ? imageUrl : "", quantity: 1,
  }, { title: "Add car", banner: [extraBanner, candidateBanner({ ...result, alreadyOwned: [] }, base)].filter(Boolean).join(" "), pendingPhoto: isData ? imageUrl : "" });
}

export function lookupPayload(payload) {
  return api("/api/scan/lookup", { method: "POST", body: JSON.stringify({ ...payload, userId: currentUserId.value }) });
}

export function Scan() {
  if (!scanOpen.value) return null;
  return <ScanSheet />;
}

function ScanSheet() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const busyRef = useRef(false);
  const progRef = useRef(null);
  const [live, setLive] = useState(false);
  const [photos, setPhotos] = useState([]);
  const [status, setStatus] = useState("Starting camera…");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [ai, setAi] = useState({ enabled: false });
  const [result, setResult] = useState(null);
  const [snap, setSnap] = useState("");
  const [cams, setCams] = useState([]);
  const [camId, setCamId] = useState(getSavedCamera());
  const [zoom, setZoomState] = useState(null);
  const [mode, setModeState] = useState(() => { try { return localStorage.getItem(MODE_KEY) === "card" ? "card" : "loose"; } catch (_) { return "loose"; } });
  const loose = mode === "loose";
  const setMode = (m) => { setModeState(m); try { localStorage.setItem(MODE_KEY, m); } catch (_) { /* private mode */ } setResult(null); setNotice(""); setStatus(m === "loose" ? looseHint(photosRef.current.length) : "Point at the card. Barcodes are read automatically; or add shots and tap Identify."); };
  const photosRef = useRef(photos); photosRef.current = photos;
  const modeRef = useRef(mode); modeRef.current = mode;

  function looseHint(n) {
    if (n === 0) return "Loose car: take a shot of the top or side first.";
    if (n === 1) return "Now flip it over and shoot the underside. The base text names the casting.";
    return `${n} photos ready. Tap Identify, or add another angle.`;
  }
  const close = () => { stopCamera(); stopProg(); scanOpen.value = false; };
  const setBusyBoth = (b) => { busyRef.current = b; setBusy(b); };

  function stopCamera() {
    clearInterval(timerRef.current); timerRef.current = null;
    if (streamRef.current) { streamRef.current.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
    setLive(false);
  }
  function stopProg() { clearInterval(progRef.current); progRef.current = null; }

  async function refreshAi() {
    try { const s = await api("/api/scan/ai/status"); setAi(s); return s; }
    catch (_) { const s = { enabled: false }; setAi(s); return s; }
  }
  const warm = () => api("/api/scan/ai/warmup", { method: "POST", body: "{}" }).catch(() => {});

  async function switchCamera(id) {
    setCamId(id); saveCamera(id);
    stopCamera();
    await startCamera(id);
  }
  async function pickZoom(v) {
    setZoomState((z) => ({ ...z, value: v }));
    await setZoom(streamRef.current, v);
    refocus(streamRef.current);
  }
  async function onRefocus() { const ok = await refocus(streamRef.current); setStatus(ok ? "Refocusing…" : "This browser doesn't allow focus control. Try another lens, or use Take a photo."); }
  async function onZoom(e) {
    const v = Number(e.currentTarget.value);
    setZoomState((z) => ({ ...z, value: v }));
    await setZoom(streamRef.current, v);
  }

  async function startCamera(forceId) {
    setSnap(""); setResult(null);
    try {
      const wanted = typeof forceId === "string" ? forceId : camId;
      const stream = await openCamera(wanted);
      streamRef.current = stream;
      const v = videoRef.current;
      if (!v) { stream.getTracks().forEach((t) => t.stop()); return; }
      v.srcObject = stream;
      try { await v.play(); } catch (_) { /* needs tap */ }
      setLive(true);
      tuneTrack(stream).then((t) => setZoomState(t.zoom));
      listCameras().then((list) => { setCams(list); const cur = stream.getVideoTracks()[0]?.getSettings().deviceId; if (cur && !wanted) setCamId(cur); });
      setStatus(loose ? looseHint(photosRef.current.length) : "Point at the card. Barcodes are read automatically; or add shots and tap Identify.");
      timerRef.current = setInterval(async () => {
        if (busyRef.current || !streamRef.current || !videoRef.current || modeRef.current === "loose") return;
        const c = drawToCanvas(videoRef.current);
        if (!c) return;
        try { if ((await detectBarcodes(c)).length) await processSource(videoRef.current, true); } catch (_) { /* keep previewing */ }
      }, 700);
    } catch (e) { setLive(false); setStatus(e.message); }
  }

  useEffect(() => {
    refreshAi().then((s) => { if (s && s.enabled) warm(); });
    ensureScanLibs().catch(() => {});
    startCamera();
    return () => { stopCamera(); stopProg(); };
  }, []);

  function addPhoto(dataUrl) {
    if (photosRef.current.length >= MAX_PHOTOS) { setStatus(`Up to ${MAX_PHOTOS} photos per car. Remove one to add another.`); return false; }
    const next = [...photosRef.current, dataUrl];
    setPhotos(next); photosRef.current = next;
    setStatus(modeRef.current === "loose" ? looseHint(next.length) : `${next.length} photo${next.length === 1 ? "" : "s"} ready. Add more (front and back help), or tap Identify.`);
    return true;
  }
  function addShot() {
    if (!live || !videoRef.current) return;
    const c = drawToCanvas(videoRef.current, 1280);
    if (c) addPhoto(canvasToDataUrl(c));
  }
  async function onFiles(e) {
    const files = Array.from(e.currentTarget.files || []);
    e.currentTarget.value = "";
    try {
      stopCamera();
      for (const f of files) { const url = await fileToScanDataUrl(f); setSnap(url); if (!addPhoto(url)) break; }
      const s = ai.enabled !== undefined && ai.phase !== undefined ? ai : await refreshAi();
      if (s && s.enabled) warm();
    } catch (x) { setStatus(x.message); }
  }
  function removePhoto(i) {
    const next = photosRef.current.filter((_, k) => k !== i);
    setPhotos(next); photosRef.current = next;
    setSnap(next[next.length - 1] || "");
  }

  async function processSource(source, fromLive) {
    if (busyRef.current) return;
    setBusyBoth(true); setResult(null); setNotice("");
    try {
      await ensureScanLibs();
      const canvas = drawToCanvas(source);
      if (!canvas) { setStatus("Could not read that image. Try another photo."); return; }
      const dataUrl = canvasToDataUrl(canvas);
      setSnap(dataUrl);
      if (fromLive) stopCamera();
      setStatus("Looking for a barcode…");
      const codes = await detectBarcodes(canvas);
      const upc = codes[0] || "";
      setStatus(upc ? `Found barcode ${upc}. Reading text…` : "Reading text…");
      let text = "";
      try { text = await recognizeText(canvas, setStatus); } catch (x) { setStatus(`Text recognition failed (${x.message}). Using barcode only.`); }
      setStatus("Matching…");
      const res = await lookupPayload({ upc, text, query: [upc, text].filter(Boolean).join("\n") });
      const summary = [];
      if (upc) summary.push(`Barcode ${upc}`);
      if (res.prefill?.toyNumber) summary.push(`Toy # ${res.prefill.toyNumber}`);
      if (res.prefill?.isRare) summary.push((res.prefill.rarityBadges || []).map(badgeLabel).join(", "));
      if (!res.candidates.length && !res.alreadyOwned.length) summary.push("No automatic match — review the form before saving.");
      setStatus(summary.join(" · ") || "Done. Pick a match or open the form.");
      setResult({ ...res, _img: dataUrl });
    } catch (x) { setStatus(x.message); }
    finally { setBusyBoth(false); }
  }

  function startProg(fallback) {
    stopProg();
    const t0 = Date.now();
    const tick = async () => {
      const secs = Math.max(0, Math.round((Date.now() - t0) / 1000));
      let text = fallback;
      try {
        const st = await api("/api/scan/ai/status");
        setAi(st);
        if (st.phase === "warming") text = "Waking up the AI model (first scan can take about a minute)…";
        else if (st.phase === "analyzing") text = "Analyzing photo…";
        else if (st.phase === "restarting") text = "Restarting the AI model…";
      } catch (_) { /* keep fallback */ }
      setStatus(`${text} ${secs}s`);
    };
    tick(); progRef.current = setInterval(tick, 1000);
  }

  async function identify() {
    if (busyRef.current) return;
    setBusyBoth(true); setResult(null); setNotice("");
    try {
      const images = [...photosRef.current];
      if (live && videoRef.current) {
        const c = drawToCanvas(videoRef.current, 1280);
        if (c) images.push(canvasToDataUrl(c));
      }
      if (!images.length) { setStatus("Take or choose a photo first."); return; }
      setSnap(images[images.length - 1]);
      stopCamera();
      const loaded = Boolean(ai && ai.loaded);
      startProg(loaded ? "Analyzing photo…" : "Waking up the AI model (first scan can take about a minute)…");
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), loaded ? 100000 : 165000);
      let res;
      try {
        res = await api("/api/scan/ai", { method: "POST", body: JSON.stringify({ images, mode: modeRef.current, userId: currentUserId.value }), signal: ctrl.signal });
      } catch (err) {
        stopProg();
        const msg = err.name === "AbortError" ? "The AI took too long and the scan was stopped. The model may still be waking up." : (err.message || "The AI identify failed.");
        setNotice(`AI identify failed: ${msg} Nothing was saved. Try again, or use Scan barcode / text, or type the car number.`);
        setPhotos(images); photosRef.current = images;
        return;
      } finally { clearTimeout(timer); stopProg(); }
      const info = res.ai || {};
      setStatus(`AI: ${info.name || "unknown car"} (${Math.round((info.confidence || 0) * 100)}% sure).`);
      const img = images[0];
      if (modeRef.current === "loose" && !(info.dbConfirmed && !(res.alreadyOwned || []).length) && (res.candidates || []).length) {
        // Loose car: show the releases of that casting so the user picks the right one (nothing is auto-picked).
        stopCamera(); setSnap(img); setResult({ ...res, _img: img, _ai: info });
        setStatus(`Read "${info.name || "unknown"}"${info.toyNumber ? ` · ${info.toyNumber}` : ""}. Pick the release that matches your car.`);
        return;
      }
      close();
      prefillFromLookup(res, { imageUrl: img, extraBanner: aiBanner(info) });
    } catch (x) { setNotice(x.message || "The AI identify failed."); }
    finally { setBusyBoth(false); stopProg(); }
  }

  async function restartAi() {
    if (busyRef.current) return;
    setBusyBoth(true); setNotice(""); startProg("Restarting the AI model…");
    try {
      const st = await api("/api/scan/ai/restart", { method: "POST", body: "{}" });
      setAi(st); stopProg();
      if (st.loaded) setStatus("AI model is ready. You can identify again.");
      else setNotice("Restart finished, but the AI model is not loaded yet. Try again, or use Scan barcode / text.");
    } catch (x) { stopProg(); setNotice(`Restart AI failed: ${x.message || "unknown error"}.`); }
    finally { setBusyBoth(false); stopProg(); }
  }

  function scanFrame() {
    if (live && videoRef.current) return processSource(videoRef.current, true);
    const img = new Image();
    img.onload = () => processSource(img, false);
    img.src = snap || photosRef.current[photosRef.current.length - 1] || "";
  }

  function pick(opts) { close(); prefillFromLookup(result, { imageUrl: result._img, extraBanner: result._ai ? aiBanner(result._ai) : "", ...opts }); }

  const hasImage = Boolean(snap || photos.length);
  const owned = result?.alreadyOwned || [];
  const cands = result?.candidates || [];
  return (
    <Sheet title="Scan a car" onClose={close} full
      footer={result ? <>
        <button type="button" class="btn" onClick={() => { setResult(null); setPhotos([]); setSnap(""); }}>Scan again</button>
        {loose && cands.length > 1 && !owned.length ? null : <button type="button" class="btn primary" onClick={() => (owned.length ? pick({}) : cands.length ? pick({ candidate: cands[0], asNew: true }) : pick({ asNew: true }))}>
          {owned.length ? "Add one more" : cands.length ? `Add ${cands[0].name || "top match"}` : "Add this car"}
        </button>}
      </> : <>
        {ai.enabled ? <button type="button" class="btn primary" disabled={busy || (!live && !photos.length)} onClick={identify}>
          {busy ? "Working…" : loose && photos.length === 1 ? "Identify (add the base for best results)" : photos.length > 1 ? `Identify (${photos.length} photos)` : "Identify with AI"}
        </button> : <button type="button" class="btn primary" disabled={busy || !(live || hasImage)} onClick={scanFrame}>Read barcode / text</button>}
      </>}>
      <div class="seg" role="tablist" aria-label="What are you scanning?">
        <button type="button" role="tab" aria-selected={!loose} class={!loose ? "on" : ""} onClick={() => setMode("card")}>Card</button>
        <button type="button" role="tab" aria-selected={loose} class={loose ? "on" : ""} onClick={() => setMode("loose")}>Loose car</button>
      </div>
      {loose ? <p class="hint" style="margin-top:0">Step {Math.min(photos.length + 1, LOOSE_STEPS.length)} of {LOOSE_STEPS.length}: {LOOSE_STEPS[Math.min(photos.length, LOOSE_STEPS.length - 1)].label}</p> : null}
      <div class="scan-stage">
        <video ref={videoRef} autoplay muted playsInline class={live ? "" : "hidden"} />
        {!live && snap ? <img src={snap} alt="Captured photo" /> : null}
        {!live && !snap ? <p class="muted" style="padding:16px;text-align:center">Camera is off. Take or choose a photo below.</p> : null}
        {live ? <div class={`scan-guide${loose ? " loose" : ""}`} aria-hidden="true" /> : null}
        {live ? (
          <div class="cam-ctl">
            {cams.length > 1 ? (
              <select value={camId} onChange={(e) => switchCamera(e.currentTarget.value)} aria-label="Camera lens">
                {cams.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            ) : null}
            {zoom ? [0.5, 1, 2, 3, 5, 10].filter((v) => v >= zoom.min - 0.01 && v <= zoom.max + 0.01).map((v) => (
              <button type="button" key={v} class={`zbtn${Math.abs(zoom.value - v) < 0.15 ? " on" : ""}`} onClick={() => pickZoom(v)} aria-label={`Zoom ${v}x`}>{v}×</button>
            )) : null}
            <button type="button" class="zbtn" onClick={onRefocus} aria-label="Refocus">Focus</button>
          </div>
        ) : null}
      </div>
      {photos.length ? (
        <div class="tray" aria-label="Photos of this car">
          {photos.map((u, i) => (
            <span class="shot" key={i}><img src={u} alt={`Photo ${i + 1}`} /><button type="button" class="x" aria-label={`Remove photo ${i + 1}`} onClick={() => removePhoto(i)}>×</button></span>
          ))}
        </div>
      ) : null}
      <div class="status-line" aria-live="polite">{busy ? <span class="spinner" /> : null}<span>{status}</span></div>
      {notice ? <div class="alert error" role="alert">{notice}<div style="display:flex;gap:8px;margin-top:10px"><button type="button" class="btn sm" onClick={identify}>Try again</button><button type="button" class="btn sm" onClick={restartAi}>Restart AI</button></div></div> : null}

      <div class="form-grid" style="grid-template-columns:1fr 1fr">
        {live ? <button type="button" class="btn" onClick={addShot} disabled={busy || photos.length >= MAX_PHOTOS}>Add this shot</button> : <button type="button" class="btn" onClick={startCamera} disabled={busy}>Use camera</button>}
        <label class="btn">Take / choose<input type="file" accept="image/*" multiple hidden onChange={onFiles} /></label>
        {ai.enabled && !loose ? <button type="button" class="btn ghost" onClick={scanFrame} disabled={busy || !(live || hasImage)} style="grid-column:1/-1">{loose ? "Read text from this photo instead" : "Read barcode / text instead"}</button> : null}
      </div>

      {result ? (
        <div class="form-grid" aria-label="Matches" ref={(el) => el && el.scrollIntoView({ block: "nearest" })}>
          <p class="hint" style="margin:0"><strong>Identified.</strong> {cands.length > 1 ? "Pick the release that matches your car. " : "Tap the match to add it. "}Nothing is saved until you press Save on the next screen.</p>
          {result._ai && (result._ai.color || result._ai.series) ? <p class="seen"><strong>Your car (as seen):</strong> {[result._ai.color, result._ai.series].filter(Boolean).join(" · ")}</p> : null}
          {cands.length > 1 ? <p class="hint" style="margin:0">The catalog has no photos or colors. Tell releases apart by <strong>series</strong> (printed on the card or in the car's graphics) and year; a <strong>(2nd Color)</strong> entry is the same car in a different color. If unsure, pick the closest and fix the color on the next screen.</p> : null}
          {owned.map((car) => (
            <button type="button" class="hit" key={`o${car.id}`} onClick={() => pick({})}>
              <strong>{car.name}</strong>
              <span class="muted">Already owned · qty {car.quantity} → {car.suggestedQuantity} <Badges list={car.rarityBadges} /></span>
              <span class="muted">Review and confirm to add one more. Nothing is saved yet.</span>
            </button>
          ))}
          {cands.map((c, i) => (
            <button type="button" class="hit" key={`c${i}`} onClick={() => pick({ candidate: c, asNew: true })}>
              <strong>{c.name || "Match"}{c.variant ? ` (${c.variant})` : ""}</strong>
              <span class="muted">{[c.year, c.color, c.series, c.toyNumber].filter(Boolean).join(" · ")} <Badges list={c.rarityBadges} /></span>
              <span class="hit-go">Tap to add →</span>
            </button>
          ))}
          {loose && cands.length ? (
            <button type="button" class="hit" onClick={() => pick({ asNew: true })}>
              <strong>None of these: use what was read</strong>
              <span class="muted">Fills the form from the photo; set the year and color yourself.</span>
            </button>
          ) : null}
          {!owned.length && !cands.length ? (
            <button type="button" class="hit" onClick={() => pick({ asNew: true })}>
              <strong>Use what was read</strong>
              <span class="muted">{[result.prefill?.toyNumber, result.prefill?.upc, result.query?.raw].filter(Boolean).join(" · ") || "No match found — fill the form manually."}</span>
            </button>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
