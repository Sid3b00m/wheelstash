// Thin fetch wrapper. Throws Error with .status and .code from the backend JSON.
export async function api(url, options = {}) {
  let res;
  try {
    res = await fetch(url, {
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options,
    });
  } catch (err) {
    if (err.name === "AbortError") throw err;
    // Cloudflare Access answers an expired session with a cross-origin redirect, which fetch reports as a TypeError.
    const e = new Error(navigator.onLine
      ? "Could not reach Wheelstash. If you were signed out, reload the page."
      : "You are offline.");
    e.code = "NETWORK";
    throw e;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || res.statusText);
    err.status = res.status;
    err.code = data.code || "";
    throw err;
  }
  return data;
}
