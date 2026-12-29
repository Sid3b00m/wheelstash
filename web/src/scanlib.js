// Camera/barcode/OCR helpers. ZXing and Tesseract are vendored under /vendor and loaded on demand.
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ([...document.scripts].some((s) => s.getAttribute("src") === src)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}
export async function ensureScanLibs() {
  await loadScript("/vendor/zxing/index.min.js");
  await loadScript("/vendor/tesseract/tesseract.min.js");
}

let work;
export function drawToCanvas(source, max = 1600) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  if (!w || !h) return null;
  work = work || document.createElement("canvas");
  const scale = Math.min(1, max / Math.max(w, h));
  work.width = Math.round(w * scale);
  work.height = Math.round(h * scale);
  work.getContext("2d").drawImage(source, 0, 0, work.width, work.height);
  return work;
}
export const canvasToDataUrl = (c, q = 0.85) => c.toDataURL("image/jpeg", q);

export async function fileToScanDataUrl(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error("Could not open that photo.")); });
    const c = drawToCanvas(img, 1280);
    if (!c) throw new Error("Could not read that photo.");
    return canvasToDataUrl(c);
  } finally { URL.revokeObjectURL(url); }
}

export async function detectBarcodes(canvas) {
  const found = [];
  if ("BarcodeDetector" in window) {
    try {
      const det = new window.BarcodeDetector({ formats: ["upc_a", "upc_e", "ean_13", "ean_8", "code_128", "code_39"] });
      for (const c of (await det.detect(canvas)) || []) if (c.rawValue) found.push(c.rawValue);
    } catch (_) { /* fall back to ZXing */ }
  }
  if (!found.length && window.ZXing) {
    try {
      const Z = window.ZXing;
      const hints = new Map();
      if (Z.DecodeHintType && Z.BarcodeFormat) {
        hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E, Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.CODE_128]);
        hints.set(Z.DecodeHintType.TRY_HARDER, true);
      }
      const reader = new Z.BrowserMultiFormatReader(hints);
      const img = new Image();
      img.src = canvasToDataUrl(canvas);
      await img.decode();
      const r = await reader.decodeFromImageElement(img);
      const t = r?.getText ? r.getText() : r?.text;
      if (t) found.push(t);
    } catch (_) { /* no barcode in this frame */ }
  }
  return [...new Set(found)];
}

let tess;
export async function recognizeText(canvas, onStatus) {
  if (!tess) {
    tess = (async () => {
      onStatus?.("Loading text recognition…");
      return window.Tesseract.createWorker("eng", 1, {
        workerPath: "/vendor/tesseract/worker.min.js",
        corePath: "/vendor/tesseract/tesseract-core-lstm.wasm.js",
        langPath: "/vendor/tesseract",
        gzip: true,
        workerBlobURL: false,
        logger: (m) => {
          if (!onStatus || !m) return;
          if (m.status === "recognizing text" && m.progress != null) onStatus(`Reading text… ${Math.round(m.progress * 100)}%`);
        },
      });
    })();
    tess.catch(() => { tess = null; });
  }
  const worker = await tess;
  const { data } = await worker.recognize(canvas);
  return (data && data.text) || "";
}

export async function openCamera() {
  if (!window.isSecureContext) throw new Error("Camera access needs HTTPS. Use Take a photo instead.");
  if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera. Use Take a photo instead.");
  const attempts = [
    { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false },
    { video: { facingMode: "environment" }, audio: false },
    { video: true, audio: false },
  ];
  let last;
  for (const c of attempts) {
    try { return await navigator.mediaDevices.getUserMedia(c); } catch (e) { last = e; }
  }
  throw new Error(last?.name === "NotAllowedError" ? "Camera permission was denied. Allow it in your browser settings, or use Take a photo." : (last?.message || "Could not open the camera."));
}
