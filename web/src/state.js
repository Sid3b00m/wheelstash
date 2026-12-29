import { signal } from "@preact/signals";
import { api } from "./api.js";

const THEME_KEY = "hw-tracker-theme";
const USER_KEY = "hw-tracker-user-id";

export const theme = signal(document.documentElement.dataset.theme === "light" ? "light" : "dark");
export function setTheme(next) {
  const t = next === "light" ? "light" : "dark";
  theme.value = t;
  document.documentElement.dataset.theme = t;
  localStorage.setItem(THEME_KEY, t);
  const m = document.querySelector('meta[name="theme-color"]');
  if (m) m.content = t === "light" ? "#f4f6f9" : "#0f1722";
}

export const view = signal("collection"); // collection | hunt | rarity | settings
export const users = signal([]);
export const currentUserId = signal(null);
export const cars = signal([]);
export const stats = signal({});
export const carsLoading = signal(true);
export const loadError = signal("");
export const filters = signal({ q: "", rarity: "", sort: "series:asc" });
export const rarity = signal({ items: [], categories: [], source: {} });
export const hunt = signal(null);
export const huntBusy = signal(false);
export const conditions = signal([]);
export const refresh = signal(null);

// UI surfaces
export const carSheet = signal(null);      // { car, options, key }
export const raritySheet = signal(null);   // { item, key }
export const scanOpen = signal(false);
export const usersSheet = signal(false);
export const filterSheet = signal(false);
export const toastMsg = signal(null);      // { text, kind, id }
export const dialog = signal(null);        // confirm / prompt host

let toastTimer;
export function toast(text, kind = "info") {
  toastMsg.value = { text, kind, id: Date.now() };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastMsg.value = null; }, kind === "error" ? 6000 : kind === "ok" ? 4500 : 2800);
}

export function askConfirm({ title, message, confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => { dialog.value = { type: "confirm", title, message, confirmLabel, danger, resolve }; });
}
export function askText({ title, message = "", value = "", confirmLabel = "Save", placeholder = "" }) {
  return new Promise((resolve) => { dialog.value = { type: "prompt", title, message, value, confirmLabel, placeholder, resolve }; });
}

export const currentUser = () => users.value.find((u) => u.id === currentUserId.value) || null;

export function userQuery(extra = "") {
  const params = new URLSearchParams(extra);
  if (currentUserId.value) params.set("userId", String(currentUserId.value));
  const qs = params.toString();
  return qs ? `?${qs}` : "";
}

export function setCurrentUser(id) {
  const num = Number(id);
  const exists = users.value.some((u) => u.id === num);
  currentUserId.value = exists ? num : (users.value[0] ? users.value[0].id : null);
  if (currentUserId.value) localStorage.setItem(USER_KEY, String(currentUserId.value));
}

export async function loadUsers() {
  const data = await api("/api/users");
  users.value = data.items || [];
  const saved = Number(localStorage.getItem(USER_KEY));
  setCurrentUser(users.value.some((u) => u.id === saved) ? saved : users.value[0]?.id);
}

let carsSeq = 0;
export async function loadCars() {
  const seq = ++carsSeq;
  const f = filters.value;
  const [sort, dir] = f.sort.split(":");
  const params = new URLSearchParams({ q: f.q.trim(), rarity: f.rarity, sort, dir });
  if (currentUserId.value) params.set("userId", String(currentUserId.value));
  const data = await api(`/api/cars?${params}`);
  if (seq !== carsSeq) return; // a newer request superseded this one
  cars.value = data.items;
  stats.value = data.stats || {};
  if (data.refresh) refresh.value = data.refresh;
  carsLoading.value = false;
}

export async function loadRarity() {
  rarity.value = await api("/api/rarity");
}

export async function loadHunt() {
  const data = await api(`/api/hunt${userQuery()}`);
  hunt.value = data;
  if (data.refresh) refresh.value = data.refresh;
}

export async function reloadAll() {
  await Promise.all([loadCars(), loadHunt()]);
}

export async function init() {
  const meta = await api("/api/meta");
  conditions.value = meta.conditions || [];
  refresh.value = meta.refresh || null;
  if (meta.users) users.value = meta.users;
  await loadUsers();
  await Promise.all([loadCars(), loadRarity(), loadHunt()]);
}

export function openCarSheet(car, options = {}) {
  carSheet.value = { car, options, key: Date.now() + Math.random() };
}
export function openRaritySheet(item) {
  raritySheet.value = { item, key: Date.now() + Math.random() };
}
