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
const HOSP = [["利根中央病院", 36.625557, 139.051462], ["国立沼田病院", 36.645913, 139.061109]];
const st = { town: ALL, year: "2040", dest: "h" };
let MESH = [], TOWN = {}, map, selId = null;

// 3次メッシュの四隅（緯度 30 秒 × 経度 45 秒）
function ring(id) {
  const p = +id.slice(0, 2), u = +id.slice(2, 4), q = +id[4], v = +id[5], r = +id[6], w = +id[7];
  const la = (p + q / 8 + r / 80) / 1.5, lo = 100 + u + v / 8 + w / 80, dla = 1 / 120, dlo = 1 / 80;
  return [[lo, la], [lo + dlo, la], [lo + dlo, la + dla], [lo, la + dla], [lo, la]];
}
// 円の半径は地図上のメートル（1回/日で 150m、上限 480m）。画面の点に直す係数は 2^z / 125530（北緯 36.7 度）
const radiusM = (lost) => Math.min(480, 150 * Math.sqrt(lost));
const R_EXPR = ["interpolate", ["exponential", 2], ["zoom"], 5, ["*", ["get", "rm"], 2 ** 5 / 125530], 18, ["*", ["get", "rm"], 2 ** 18 / 125530]];

async function main() {
  [MESH, TOWN] = await Promise.all([fetch("data/meshes.json").then((r) => r.json()), fetch("data/towns.json").then((r) => r.json())]);
  $("#town").innerHTML = Object.keys(TOWN).map((t) => `<option value="${t}">${t === ALL ? "利根沼田 全体" : t}</option>`).join("");
  $("#years").innerHTML = YEARS.map((y) => `<button type="button" data-v="${y}" class="${y === st.year ? "on" : ""}">${y.slice(2)}年</button>`).join("");
  $("#town").addEventListener("change", (e) => { st.town = e.target.value; closeCell(); draw(); fit(); });
  for (const id of ["#years", "#dest"]) {
    $(id).addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      $(id).querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
      st[id === "#years" ? "year" : "dest"] = b.dataset.v; draw();
    });
  }
  $("#open-about").addEventListener("click", () => ($("#about").hidden = false));
  $("#close-about").addEventListener("click", () => ($("#about").hidden = true));
  $("#about").addEventListener("click", (e) => { if (e.target.id === "about") $("#about").hidden = true; });
  $("#cell-back").addEventListener("click", closeCell);
  if (window.innerWidth >= 900) $("#legend-box").open = true;

  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", center: [139.13, 36.72], zoom: 9, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.on("load", () => {
    map.addSource("mesh", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("lost", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("sel", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addLayer({ id: "mesh-fill", type: "fill", source: "mesh", paint: { "fill-color": ["get", "col"], "fill-opacity": ["case", ["get", "ok"], 0.32, 0.5] } });
    map.addLayer({ id: "mesh-line", type: "line", source: "mesh", paint: { "line-color": ["get", "col"], "line-width": 0.6, "line-opacity": 0.8 } });
    map.addLayer({ id: "lost", type: "circle", source: "lost", paint: { "circle-radius": R_EXPR, "circle-color": "#fff", "circle-opacity": 0.6, "circle-stroke-color": "#222", "circle-stroke-width": 1 } });
    map.addLayer({ id: "sel", type: "line", source: "sel", paint: { "line-color": "#111", "line-width": 3 } });
    for (const [n, la, lo] of HOSP) {
      const el = document.createElement("div"); el.className = "hosp"; el.textContent = n;
      new maplibregl.Marker({ element: el, anchor: n === "利根中央病院" ? "top" : "bottom", offset: [0, n === "利根中央病院" ? 6 : -6] }).setLngLat([lo, la]).addTo(map);
    }
    map.on("click", "mesh-fill", (e) => openCell(e.features[0].properties.id));
    map.on("mouseenter", "mesh-fill", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "mesh-fill", () => (map.getCanvas().style.cursor = ""));
    draw(); fit();
  });
}

const visible = () => MESH.filter((m) => st.town === ALL || m.town === st.town);
const key = () => (st.dest === "h" ? "h" : "c");
const destJa = () => (st.dest === "h" ? "総合病院" : "近くの医療機関");

function fit() {
  const ms = visible(); let a = 90, b = -90, c = 180, d = -180;
  for (const m of ms) for (const [lo, la] of ring(m.id)) { a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
  const top = $("#top").getBoundingClientRect().bottom + 8, bottom = window.innerHeight - $("#bottom").getBoundingClientRect().top + 8;
  map.fitBounds([[c, a], [d, b]], { padding: { top, bottom, left: 16, right: 16 }, duration: 0, maxZoom: 13 });
}

function draw() {
  const y = st.year, k = key(), ms = visible();
  map.getSource("mesh")?.setData({ type: "FeatureCollection", features: ms.map((m) => ({ type: "Feature", properties: { id: m.id, col: COL[m[k]] || "#999", ok: OK.has(m[k]) }, geometry: { type: "Polygon", coordinates: [ring(m.id)] } })) });
  map.getSource("lost")?.setData({ type: "FeatureCollection", features: ms.filter((m) => m.y[y].lost >= 0.3).map((m) => ({ type: "Feature", properties: { rm: radiusM(m.y[y].lost) }, geometry: { type: "Point", coordinates: [m.lon, m.lat] } })) });
  const used = new Set(ms.map((m) => m[k]));
  $("#legend").innerHTML = Object.keys(COL).filter((x) => used.has(x)).map((x) => `<div><i style="background:${COL[x]}"></i>${x}</div>`).join("") + `<div><span class="ring"></span>送る人を失う通院（${y}年、大きいほど多い）</div>`;
  area();
  if (selId) openCell(selId);
}

function stat(k, v, hot) { return `<div class="stat ${hot ? "hot" : ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`; }

function area() {
  const y = st.year, t = TOWN[st.town][y], t25 = TOWN[st.town]["2025"], dj = destJa();
  const no = st.dest === "h" ? "lostNoH" : "lostNoC", noA = st.dest === "h" ? "a80NoH" : "a80NoC";
  const place = st.town === ALL ? "利根沼田の5市町村" : st.town;
  $("#headline").innerHTML = y === "2025"
    ? `${place}では、65歳以上の通院のうち<b>1日${fmt(t.esc)}回</b>を、家族などの車の送迎が支えています。年を選ぶと、送る人を失う通院が見えます。`
    : `${place}では、${y}年に、送迎に頼る通院のうち<b>1日${fmt(t.lost)}回</b>が送る人を失う見込みです。うち<b>${fmt(t[no])}回</b>は、${dj}へ公共交通で行って帰れない場所から出ます。`;
  $("#stats-main").innerHTML = [
    stat(`送る人を失う通院（${y.slice(2)}年）`, `${fmt(t.lost)}<small>回/日</small>`, y !== "2025"),
    stat(`うち公共交通で行き帰りできない所から`, `${fmt(t[no])}<small>回/日</small>`, y !== "2025"),
    stat(`送る世代÷80歳以上`, `${t25.ratio.toFixed(1)}→${t.ratio.toFixed(1)}`, false),
  ].join("");
  $("#stats-more").innerHTML = [
    stat("80歳以上", `${fmt(t25.a80)}→${fmt(t.a80)}<small>人</small>`),
    stat("送迎に頼る通院", `${fmt(t.esc)}<small>回/日</small>`),
    stat(`${dj}へ行き帰りできない所の80歳以上`, `${fmt(t[noA])}<small>人・${Math.round(t[noA] / t.a80 * 100)}%</small>`),
  ].join("");
}

function openCell(id) {
  const m = MESH.find((x) => x.id === id); if (!m) return;
  selId = id;
  const y = st.year, d = m.y[y], d25 = m.y["2025"], a = m[key()], c = COL[a];
  const how = st.dest === "h" ? (m.via ? `バスで行って帰れる総合病院: ${m.via}` : "")
    : (a === "バスで行って帰れる" ? `バスで行って帰れる医療機関: ${m.medBus}` : `いちばん近い医療機関: ${m.medNear}（${fmt(m.medNearM / 1000, 1)}km）`);
  $("#cell-title").textContent = `${m.town}（1km四方）`;
  $("#cell-body").innerHTML = `${destJa()}へ: <span class="acc" style="color:${c}">${a}</span>`
    + (how ? `<br>${how}` : "")
    + (m.stopM != null ? `<br>いちばん近い時刻表つきのバス停まで ${fmt(m.stopM)}m` : "")
    + `<div class="stats">${stat("80歳以上", `${fmt(d25.a80)}→${fmt(d.a80)}<small>人</small>`)}${stat("送る世代（50〜69歳）", `${fmt(d25.c)}→${fmt(d.c)}<small>人</small>`)}${stat(`送る人を失う通院（${y.slice(2)}年）`, `${fmt(d.lost, 1)}<small>回/日</small>`, y !== "2025")}</div>`;
  $("#area").hidden = true; $("#cell").hidden = false;
  map.getSource("sel")?.setData({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring(id) } });
}

function closeCell() {
  selId = null; $("#area").hidden = false; $("#cell").hidden = true;
  map?.getSource("sel")?.setData({ type: "FeatureCollection", features: [] });
}

main();
