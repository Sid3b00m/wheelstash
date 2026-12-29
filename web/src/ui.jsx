import { useEffect, useRef, useState } from "preact/hooks";
import { dialog, toastMsg } from "./state.js";
import { api } from "./api.js";
import { badgeLabel, BADGE_SHORT } from "./util.js";

const P = {
  collection: "M4 6h16M4 12h16M4 18h10",
  hunt: "M12 2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17l-6.1 3.4 1.5-6.8L2.2 9l6.9-.7L12 2z",
  rarity: "M12 3l9 5-9 13L3 8l9-5z",
  settings: "M12 8a4 4 0 100 8 4 4 0 000-8zm8 4l2-1-2-4-2 .5a8 8 0 00-2-1.2L15.5 4h-4L11 6.3A8 8 0 009 7.5L7 7 5 11l2 1a8 8 0 000 2l-2 1 2 4 2-.5a8 8 0 002 1.2l.5 2.3h4l.5-2.3a8 8 0 002-1.2l2 .5 2-4-2-1a8 8 0 000-2z",
  scan: "M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3M4 12h16",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  filter: "M4 5h16l-6 8v6l-4-2v-4L4 5z",
  back: "M15 5l-7 7 7 7",
  users: "M16 11a3 3 0 100-6 3 3 0 000 6zM8 11a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5",
  check: "M5 12l5 5 9-10",
};
export function Icon({ name, size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || ""} />
    </svg>
  );
}

// Wiki photos for list entries that have none of their own; looked up a few at a time.
export function useWikiPhotos(items) {
  const [photos, setPhotos] = useState({});
  const sig = items.filter((i) => !i.imageUrl).map((i) => i.id).join(",");
  useEffect(() => {
    let live = true;
    const todo = items.filter((i) => !i.imageUrl && photos[i.id] === undefined);
    (async () => {
      for (let n = 0; n < todo.length && live; n += 8) {
        const chunk = todo.slice(n, n + 8);
        try {
          const r = await api("/api/releases/photos", { method: "POST", body: JSON.stringify({ items: chunk.map((i) => ({ key: i.id, name: i.name, year: i.year, color: i.color, toyNumber: i.toyNumber })) }) });
          if (live) setPhotos((p) => ({ ...p, ...r.photos }));
        } catch (_) { if (live) setPhotos((p) => ({ ...p, ...Object.fromEntries(chunk.map((i) => [i.id, ""])) })); }
      }
    })();
    return () => { live = false; };
  }, [sig]);
  return (i) => i.imageUrl || photos[i.id] || "";
}

export function Thumb({ url, name, lg }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  const cls = `thumb${lg ? " lg" : ""}`;
  if (!url || broken) return <div class={`${cls} thumb-ph`} aria-hidden="true">{(name || "?").slice(0, 2).toUpperCase()}</div>;
  return <div class={cls}><img referrerpolicy="no-referrer" src={url} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} /></div>;
}

export function Badges({ list, full }) {
  if (!list || !list.length) return null;
  return <span class="badges">{list.map((c) => <span key={c} class={`badge ${c}`}>{full ? badgeLabel(c) : (BADGE_SHORT[c] || c)}</span>)}</span>;
}

// Bottom sheet on phones, centered modal on desktop. Escape / scrim tap / Back button close it.
// Programmatic history.back() calls (from a closing sheet) must not close the sheet that opened next.
let swallowPops = 0;

export function Sheet({ title, onClose, children, footer, full, dirty }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement;
    document.body.style.overflow = "hidden";
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); closeRef.current?.(); } };
    window.addEventListener("keydown", key);
    // Android/browser Back closes the sheet instead of leaving the app
    history.pushState({ sheet: true }, "");
    let popped = false;
    const pop = () => { if (swallowPops > 0) { swallowPops--; return; } popped = true; closeRef.current?.(); };
    window.addEventListener("popstate", pop);
    const first = ref.current?.querySelector("[data-autofocus]");
    if (first) first.focus();
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", key);
      window.removeEventListener("popstate", pop);
      if (!popped && history.state && history.state.sheet) { swallowPops++; history.back(); }
      if (prev && prev.focus) prev.focus();
    };
  }, []);
  return (
    <div class="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !dirty) onClose?.(); }}>
      <div class={`sheet${full ? " full" : ""}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div class="sheet-head">
          <h2>{title}</h2>
          <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}><Icon name="close" /></button>
        </div>
        <div class="sheet-body">{children}</div>
        {footer ? <div class="sheet-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

// Replaces window.confirm / window.prompt, which are awkward on phones and blocked in installed PWAs.
export function DialogHost() {
  const d = dialog.value;
  const [text, setText] = useState("");
  useEffect(() => { if (d && d.type === "prompt") setText(d.value || ""); }, [d]);
  if (!d) return null;
  const done = (v) => { dialog.value = null; d.resolve(v); };
  return (
    <div class="scrim center" style="z-index:90" onMouseDown={(e) => { if (e.target === e.currentTarget) done(d.type === "prompt" ? null : false); }}>
      <form class="dlg" role="alertdialog" aria-modal="true" aria-label={d.title} onSubmit={(e) => { e.preventDefault(); done(d.type === "prompt" ? text : true); }}>
        <h3>{d.title}</h3>
        {d.message ? <p>{d.message}</p> : null}
        {d.type === "prompt" ? <input class="input" data-autofocus value={text} placeholder={d.placeholder} maxLength={80} onInput={(e) => setText(e.currentTarget.value)} autoFocus /> : null}
        <div class="row">
          <button type="button" class="btn ghost" onClick={() => done(d.type === "prompt" ? null : false)}>Cancel</button>
          <button type="submit" class={`btn ${d.danger ? "danger" : "primary"}`} autoFocus={d.type !== "prompt"}>{d.confirmLabel}</button>
        </div>
      </form>
    </div>
  );
}

export function Toast() {
  const t = toastMsg.value;
  if (!t) return null;
  return <div class={`toast ${t.kind}`} role="status" aria-live="polite">{t.text}</div>;
}
