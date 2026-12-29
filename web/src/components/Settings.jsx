import { api } from "../api.js";
import { Sheet, Icon } from "../ui.jsx";
import { users, currentUserId, setCurrentUser, usersSheet, loadUsers, reloadAll, userQuery, theme, setTheme, refresh, toast, askConfirm, askText, currentUser, filters, carsLoading } from "../state.js";
import { formatRefresh } from "../util.js";

export function SettingsView() {
  const u = currentUser();
  async function add() {
    const name = await askText({ title: "New collector", placeholder: "Name", confirmLabel: "Add" });
    if (name == null || !name.trim()) return;
    try {
      const user = await api("/api/users", { method: "POST", body: JSON.stringify({ name }) });
      await loadUsers(); setCurrentUser(user.id); carsLoading.value = true; await reloadAll(); toast(`Added ${name.trim()}`, "ok");
    } catch (e) { toast(e.message, "error"); }
  }
  async function rename() {
    if (!u) return;
    const name = await askText({ title: "Rename collector", value: u.name, confirmLabel: "Rename" });
    if (name == null || !name.trim()) return;
    try { await api(`/api/users/${u.id}`, { method: "PUT", body: JSON.stringify({ name }) }); await loadUsers(); toast("Renamed", "ok"); }
    catch (e) { toast(e.message, "error"); }
  }
  async function del() {
    if (!u) return;
    if (users.value.length <= 1) { toast("You can't delete the last collector.", "error"); return; }
    if (!(await askConfirm({ title: `Delete ${u.name}?`, message: "This deletes their entire collection and can't be undone.", confirmLabel: "Delete everything", danger: true }))) return;
    try { await api(`/api/users/${u.id}`, { method: "DELETE" }); await loadUsers(); carsLoading.value = true; await reloadAll(); toast("Deleted", "ok"); }
    catch (e) { toast(e.message, "error"); }
  }
  const qs = userQuery();
  return (
    <>
      <div class="page-head"><h1>Settings</h1></div>
      <div class="section-title">Collector</div>
      <div class="menu-list">
        {users.value.map((x) => (
          <button key={x.id} type="button" class="menu-item" aria-current={x.id === currentUserId.value} onClick={async () => { setCurrentUser(x.id); carsLoading.value = true; await reloadAll(); }}>
            <Icon name={x.id === currentUserId.value ? "check" : "users"} size={20} /> {x.name}
          </button>
        ))}
        <button type="button" class="menu-item" onClick={add}><Icon name="plus" size={20} /> Add collector</button>
        <button type="button" class="menu-item" onClick={rename}>Rename {u ? `“${u.name}”` : ""}</button>
        <button type="button" class="menu-item danger" onClick={del} disabled={users.value.length <= 1}>Delete {u ? `“${u.name}”` : "collector"}…</button>
      </div>
      <div class="section-title">Appearance</div>
      <div class="menu-list">
        <button type="button" class="menu-item" aria-current={theme.value === "dark"} onClick={() => setTheme("dark")}>Dark</button>
        <button type="button" class="menu-item" aria-current={theme.value === "light"} onClick={() => setTheme("light")}>Light</button>
      </div>
      <div class="section-title">Your data</div>
      <div class="menu-list">
        <a class="menu-item" href={`/api/export.csv${qs}`} download>Export collection (CSV)</a>
        <a class="menu-item" href={`/api/export.json${qs}`} download>Export collection (JSON)</a>
      </div>
      <div class="section-title">About</div>
      <p class="hint">{formatRefresh(refresh.value)}<br />Catalog data from the <a href="https://hotwheels.fandom.com" target="_blank" rel="noopener" style="color:var(--accent)">Hot Wheels Wiki</a> (CC BY-SA 3.0).<br />Wheelstash is not affiliated with Mattel. <a href="/legacy/" style="color:var(--accent)">Classic view</a></p>
    </>
  );
}

// Compact collector switcher opened from the header pill
export function UsersSheet() {
  if (!usersSheet.value) return null;
  const close = () => { usersSheet.value = false; };
  return (
    <Sheet title="Switch collector" onClose={close}>
      <div class="menu-list">
        {users.value.map((x) => (
          <button key={x.id} type="button" class="menu-item" aria-current={x.id === currentUserId.value}
            onClick={async () => { setCurrentUser(x.id); close(); carsLoading.value = true; await reloadAll(); }}>
            <Icon name={x.id === currentUserId.value ? "check" : "users"} size={20} /> {x.name}
          </button>
        ))}
      </div>
    </Sheet>
  );
}
