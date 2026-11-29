"use strict";
const $ = (s) => document.querySelector(s);
const fmt = (v, d = 0) => v == null ? "–" : Number(v).toLocaleString("ja-JP", { minimumFractionDigits: d, maximumFractionDigits: d });
const YEARS = ["2025", "2030", "2035", "2040"];
const ALL = "利根沼田（5市町村）";
const COL = {
  "歩いて行ける": "#66bb6a", "バスで行って帰れる": "#2e7d32", "デマンドで行ける": "#00897b",
  "バスで行けるが帰れない": "#f9a825", "近くのバスでは病院へ行けない": "#ef6c00", "近くのバスでは行って帰れない": "#ef6c00",
  "時刻表データの無いバス停だけ": "#8e24aa", "歩ける範囲にバス停が無い": "#c62828",
};
const OK = new Set(["歩いて行ける", "バスで行って帰れる", "デマンドで行ける"]);
const st = { town: ALL, year: "2040", dest: "h" };
let MESH = [], TOWN = {}, map, layer;

function bounds(id) {
  const p = +id.slice(0, 2), u = +id.slice(2, 4), q = +id[4], v = +id[5], r = +id[6], w = +id[7];
  const la = (p + q / 8 + r / 80) / 1.5, lo = 100 + u + v / 8 + w / 80;
  return [[la, lo], [la + 1 / 120, lo + 1 / 80]];
}

async function main() {
  [MESH, TOWN] = await Promise.all([fetch("data/meshes.json").then((r) => r.json()), fetch("data/towns.json").then((r) => r.json())]);
  $("#town").innerHTML = Object.keys(TOWN).map((t) => `<option>${t}</option>`).join("");
  $("#years").innerHTML = YEARS.map((y) => `<button data-v="${y}" class="${y === st.year ? "on" : ""}">${y}</button>`).join("");
  $("#town").addEventListener("change", (e) => { st.town = e.target.value; render(true); });
  for (const id of ["#years", "#dest"]) {
    $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      st[id === "#years" ? "year" : "dest"] = b.dataset.v; render(false);
    });
  }
  map = L.map("map", { zoomControl: true, attributionControl: true });
  L.tileLayer("https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png",
    { attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank">地理院タイル</a>', maxZoom: 17 }).addTo(map);
  for (const [n, la, lo, dir] of [["利根中央病院", 36.625557, 139.051462, "left"], ["国立沼田病院", 36.645913, 139.061109, "right"]]) {
    L.circleMarker([la, lo], { radius: 6, color: "#fff", weight: 2, fillColor: "#1565c0", fillOpacity: 1 }).addTo(map)
      .bindTooltip(n, { permanent: true, direction: dir, className: "hosp" });
  }
  render(true);
}

function render(fit) {
  const y = st.year, t = TOWN[st.town][y], t25 = TOWN[st.town]["2025"];
  const noKey = st.dest === "h" ? "lostNoH" : "lostNoC", noA80 = st.dest === "h" ? "a80NoH" : "a80NoC";
  const destJa = st.dest === "h" ? "総合病院" : "いちばん近い医療機関";
  const place = st.town === ALL ? "利根沼田の5市町村" : st.town;
  $("#headline").innerHTML = y === "2025"
    ? `${place}では、65歳以上の通院のうち<b>1日${fmt(t.esc)}回</b>を、家族などの車の送迎が支えています。年を選ぶと、送る人を失う通院が見えます。`
    : `${place}では、${y}年に、家族の送迎に頼る通院のうち<b>1日${fmt(t.lost)}回</b>が、送る人を失う見込みです。そのうち<b>${fmt(t[noKey])}回</b>は、${destJa}へ公共交通で行って帰れない場所から出ます。`;
  $("#stats").innerHTML = [
    ["80歳以上", `${fmt(t25.a80)}→${fmt(t.a80)}<small>人</small>`, false],
    ["送る世代（50〜69歳）÷ 80歳以上", `${t25.ratio.toFixed(2)}→${t.ratio.toFixed(2)}`, false],
    ["家族の送迎に頼る通院", `${fmt(t.esc)}<small>回/日</small>`, false],
    [`送る人を失う通院（${y}年）`, `${fmt(t.lost)}<small>回/日</small>`, y !== "2025"],
    [`うち${destJa}へ公共交通で行き帰りできない所から`, `${fmt(t[noKey])}<small>回/日</small>`, y !== "2025"],
    [`${destJa}へ公共交通で行き帰りできない所に住む80歳以上`, `${fmt(t[noA80])}<small>人（${Math.round(t[noA80] / t.a80 * 100)}%）</small>`, false],
  ].map(([k, v, hot]) => `<div class="stat ${hot ? "hot" : ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`).join("");

  if (layer) layer.remove();
  layer = L.featureGroup();
  const ms = MESH.filter((m) => st.town === ALL || m.town === st.town);
  const key = st.dest === "h" ? "h" : "c";
  for (const m of ms) {
    const a = m[key], c = COL[a] || "#999", d = m.y[y];
    const how = st.dest === "h" ? (m.via ? `バスで行って帰れる総合病院: ${m.via}` : "") : (a === "バスで行って帰れる" ? `バスで行ける医療機関: ${m.medBus}` : `いちばん近い医療機関: ${m.medNear}（${fmt(m.medNearM / 1000, 1)}km）`);
    const pop = `<b>${m.town}</b>（1km四方）<br>${destJa}へ: <b style="color:${c}">${a}</b><br>${how ? how + "<br>" : ""}`
      + `80歳以上 ${fmt(m.y["2025"].a80)}→${fmt(d.a80)}人（${y}年）<br>送る世代 ${fmt(m.y["2025"].c)}→${fmt(d.c)}人<br>`
      + `送迎に頼る通院 ${fmt(d.esc, 1)}回/日、送る人を失う通院 <b>${fmt(d.lost, 1)}回/日</b>`
      + (m.stopM != null ? `<br>いちばん近い時刻表つきのバス停まで ${fmt(m.stopM)}m` : "");
    L.rectangle(bounds(m.id), { color: c, weight: 0.4, fillColor: c, fillOpacity: OK.has(a) ? 0.35 : 0.5 }).bindPopup(pop).addTo(layer);
    if (d.lost >= 0.3) {
      // 円の半径は地図上のメートルで決める（1回/日で 150m、マスの半分 500m を超えない）
      L.circle([m.lat, m.lon], { radius: Math.min(480, 150 * Math.sqrt(d.lost)), color: "#222", weight: 1, fillColor: "#fff", fillOpacity: 0.55, interactive: false }).addTo(layer);
    }
  }
  layer.addTo(map);
  // 表示範囲はマスだけで決める（メートルで描く円は、地図の表示が決まる前に範囲を計算できない）
  if (fit) map.fitBounds(L.latLngBounds(ms.flatMap((m) => bounds(m.id))), { padding: [8, 8] });
  const used = [...new Set(ms.map((m) => m[key]))];
  const order = Object.keys(COL).filter((k) => used.includes(k));
  $("#legend").innerHTML = order.map((k) => `<span><i style="background:${COL[k]}"></i>${k}</span>`).join("") + `<span>○ 送る人を失う通院（${y}年、円が大きいほど多い）</span>`;
}

main();
