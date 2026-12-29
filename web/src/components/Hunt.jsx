import { Thumb, Badges, useWikiPhotos } from "../ui.jsx";
import { hunt, huntBusy, userQuery, refresh, toast } from "../state.js";
import { api } from "../api.js";
import { formatRefresh } from "../util.js";

export function Hunt() {
  const h = hunt.value;
  async function doRefresh() {
    huntBusy.value = true;
    try {
      const data = await api(`/api/hunt/refresh${userQuery()}`, { method: "POST", body: "{}" });
      hunt.value = data; if (data.refresh) refresh.value = data.refresh;
      toast("Hunt list refreshed", "ok");
    } catch (e) { toast(e.message, "error"); }
    finally { huntBusy.value = false; }
  }
  const s = h?.summary || {};
  const photoOf = useWikiPhotos(h?.items || []);
  return (
    <>
      <div class="page-head">
        <h1>{h ? `Hunt list · ${h.isoWeek}` : "Hunt list"}</h1>
        <button type="button" class="btn primary sm" onClick={doRefresh} disabled={huntBusy.value}>{huntBusy.value ? "Refreshing…" : "Refresh"}</button>
      </div>
      {h ? <p class="hint">{s.total || 0} cars to watch: {s.sth || 0} Super Treasure Hunts, {s.th || 0} Treasure Hunts, {s.chase || 0} chases. Unowned current-year TH/STH first, then leftover prior-year STH. STH: Spectraflame paint, Real Riders and a gold flame on the card. TH: circle-flame logo.</p> : null}
      {h && !h.items?.length ? <div class="empty"><h3>Nothing to hunt</h3><p>Either the rarity list is empty or you already own the recent targets.</p></div> : null}
      <div class="hunt-grid">
        {(h?.items || []).map((item, i) => (
          <article class={`hunt-card${item.owned ? " owned" : ""}`} key={item.id || i}>
            <Thumb url={photoOf(item)} name={item.name} lg />
            <div>
              <Badges list={[item.category]} />{item.owned ? <span class="badge owned">Owned</span> : null}
              <h3>{item.name}</h3>
              <p>{[item.year, item.color, item.series].filter(Boolean).join(" · ")}</p>
              {item.toyNumber || item.collectorNumber ? <p>{item.toyNumber ? `Toy # ${item.toyNumber}` : ""}{item.collectorNumber ? ` · ${item.collectorNumber}` : ""}</p> : null}
              {item.valueEstimate ? <p>{item.valueEstimate} estimate</p> : null}
            </div>
          </article>
        ))}
      </div>
      <p class="hint">{formatRefresh(refresh.value)}</p>
    </>
  );
}
