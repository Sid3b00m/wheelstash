export const BADGE_LABELS = {
  STH: "Super Treasure Hunt", TH: "Treasure Hunt", CHASE: "Chase",
  RLC: "Red Line Club", ERROR: "Error / Variant", HIGH: "High value",
};
export const badgeLabel = (c) => BADGE_LABELS[c] || c;
export const BADGE_SHORT = { STH: "STH", TH: "TH", CHASE: "Chase", RLC: "RLC", ERROR: "Error", HIGH: "High value" };

export const carImage = (car) =>
  car.imageUrl || (car.rarityMatches || []).find((m) => m.imageUrl)?.imageUrl || "";

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("Could not read that file."));
    r.readAsDataURL(file);
  });
}

// Downscale a photo to maxEdge px JPEG so uploads from phone cameras stay small.
export async function fileToResizedDataUrl(file, maxEdge = 1600, quality = 0.85) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("Could not open that photo."));
    });
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error("Could not read that photo.");
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function formatRefresh(refresh) {
  const st = refresh?.state;
  if (!st?.lastRunAt) return "Last auto-refresh: never";
  const when = new Date(st.lastRunAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  return `Last auto-refresh: ${when}${st.lastRunIsoWeek ? ` · ${st.lastRunIsoWeek}` : ""}`;
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  d.cancel = () => clearTimeout(t);
  return d;
}
