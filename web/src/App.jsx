import { useEffect } from "preact/hooks";
import { Icon, DialogHost, Toast } from "./ui.jsx";
import { view, users, currentUser, usersSheet, init, loadError, carsLoading } from "./state.js";
import { Collection, FilterSheet } from "./components/Collection.jsx";
import { Hunt } from "./components/Hunt.jsx";
import { Rarity } from "./components/Rarity.jsx";
import { SettingsView, UsersSheet } from "./components/Settings.jsx";
import { CarSheet } from "./components/CarSheet.jsx";
import { RaritySheet } from "./components/RaritySheet.jsx";
import { Scan } from "./components/Scan.jsx";

const TABS = [["collection", "Collection", "collection"], ["hunt", "Hunt", "hunt"], ["rarity", "Rarity", "rarity"], ["settings", "Settings", "settings"]];

export function App() {
  useEffect(() => {
    init().catch((e) => { loadError.value = e.message; carsLoading.value = false; });
  }, []);
  const v = view.value;
  const u = currentUser();
  return (
    <div class="app">
      <header class="topbar">
        <img class="brand-logo" src="/icon-192.png" alt="" />
        <span class="brand">Wheelstash</span>
        <span class="spacer" />
        {users.value.length > 1 ? (
          <button type="button" class="user-pill" onClick={() => { usersSheet.value = true; }} aria-label={`Collector: ${u?.name || ""}. Tap to switch.`}>
            <Icon name="users" size={18} /><span>{u?.name || "…"}</span>
          </button>
        ) : null}
        <nav class="tabbar" aria-label="Main">
          {TABS.map(([id, label, icon]) => (
            <button key={id} type="button" aria-current={v === id ? "page" : undefined} onClick={() => { view.value = id; window.scrollTo(0, 0); }}>
              <Icon name={icon} /> <span>{label}</span>
            </button>
          ))}
        </nav>
      </header>
      <main>
        {v === "collection" ? <Collection /> : null}
        {v === "hunt" ? <Hunt /> : null}
        {v === "rarity" ? <Rarity /> : null}
        {v === "settings" ? <SettingsView /> : null}
        <p class="foot">Not affiliated with Mattel.</p>
      </main>
      <FilterSheet /><UsersSheet /><CarSheet /><RaritySheet /><Scan />
      <DialogHost /><Toast />
    </div>
  );
}
