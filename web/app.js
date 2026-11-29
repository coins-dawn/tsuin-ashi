"use strict";
const $ = (s) => document.querySelector(s);
const fmt = (v, d = 0) => v == null || isNaN(v) ? "–" : Number(v).toLocaleString("ja-JP", { minimumFractionDigits: d, maximumFractionDigits: d });
const COL = {
  "歩いて行ける": "#66bb6a", "バスで行って帰れる": "#2e7d32", "デマンドで行ける": "#00897b",
  "バスで行けるが帰れない": "#f9a825", "近くのバスでは病院へ行けない": "#ef6c00",
  "時刻表データの無いバス停だけ": "#8e24aa", "歩ける範囲にバス停が無い": "#c62828",
};
const OK = new Set(["歩いて行ける", "バスで行って帰れる", "デマンドで行ける"]);
const HOSP = [["利根中央病院", 36.625557, 139.051462], ["国立沼田病院", 36.645913, 139.061109]];
const TOWNS = ["沼田市", "みなかみ町", "片品村", "川場村", "昭和村"];
// 置いた数字（このサービスについて に同じ）
const DAYS = 245, PER_PERSON = 0.1, DETOUR = 1.3, KMH = 30;
const PLAN_COL = { A: "#1f6f5c", B: "#1971c2", C: "#7048e8", D: "#00897b" };
const st = { town: "片品村", step: 1, y1: 2040, y3: 2026, plan: null, cell: null };
let MESH = [], PLANS = [], map;

// ---- 幾何 ----
function ring(id) {
  const p = +id.slice(0, 2), u = +id.slice(2, 4), q = +id[4], v = +id[5], r = +id[6], w = +id[7];
  const la = (p + q / 8 + r / 80) / 1.5, lo = 100 + u + v / 8 + w / 80, dla = 1 / 120, dlo = 1 / 80;
  return [[lo, la], [lo + dlo, la], [lo + dlo, la + dla], [lo, la + dla], [lo, la]];
}
function km(a, b) {
  const R = Math.PI / 180, x = (b[0] - a[0]) * R * Math.cos((a[1] + b[1]) / 2 * R), y = (b[1] - a[1]) * R;
  return 6371 * Math.hypot(x, y);
}
const pt = (m) => [m.lon, m.lat];
const radiusM = (v) => Math.min(480, 150 * Math.sqrt(v));
const R_EXPR = ["interpolate", ["exponential", 2], ["zoom"], 5, ["*", ["get", "rm"], 2 ** 5 / 125530], 18, ["*", ["get", "rm"], 2 ** 18 / 125530]];

// ---- 年の値（5年ごとの推計を直線でつなぐ）----
function val(m, k, year) {
  const ys = [2025, 2030, 2035, 2040];
  if (year <= 2025) return m.y["2025"][k];
  if (year >= 2040) return m.y["2040"][k];
  const i = Math.floor((year - 2025) / 5), y0 = ys[i], y1 = ys[i + 1], t = (year - y0) / 5;
  return m.y[y0][k] * (1 - t) + m.y[y1][k] * t;
}
const sum = (ms, k, y) => ms.reduce((s, m) => s + val(m, k, y), 0);
const townMesh = () => MESH.filter((m) => m.town === st.town);
const unserved = (ms) => ms.filter((m) => !OK.has(m.h) && m.y["2040"].lost > 0.05);
const nearHosp = (p) => HOSP.map(([n, la, lo]) => ({ n, p: [lo, la], d: km(p, [lo, la]) })).sort((a, b) => a.d - b.d)[0];

// ---- 導入例を自動で作る ----
function makePlans() {
  const ms = townMesh(), U = unserved(ms);
  if (!U.length) {
    const L = ms.filter((m) => m.y["2040"].lost > 0.05);
    return [{ id: "D", type: "既存のデマンド", title: "今あるデマンド（ベジバス）で運ぶ", cover: L, veh: 2, fare: 300, cost: 462,
      desc: "村の中はどこからでも、ベジバスで2つの総合病院へ行けます。表に出る需要は、ベジバスの利用として出てくる見込みです。", geo: { zone: L } }];
  }
  const plans = [];
  // A 定時のコミバス: 需要のいちばん大きい場所の周り 4km から、需要の大きい順に最大 7 か所を停留所にする
  const top = [...U].sort((a, b) => b.y["2040"].lost - a.y["2040"].lost)[0];
  const stops = U.filter((m) => km(pt(m), pt(top)) <= 4).sort((a, b) => b.y["2040"].lost - a.y["2040"].lost).slice(0, 7);
  const hosp = nearHosp(pt(top));
  const order = [];
  let cur = [...stops].sort((a, b) => km(pt(b), hosp.p) - km(pt(a), hosp.p))[0], left = stops.filter((m) => m !== cur);
  order.push(cur);
  while (left.length) { left.sort((a, b) => km(pt(cur), pt(a)) - km(pt(cur), pt(b))); cur = left.shift(); order.push(cur); }
  const line = [...order.map(pt), hosp.p];
  const lenA = line.slice(1).reduce((s, p, i) => s + km(line[i], p), 0) * DETOUR;
  const coverA = U.filter((m) => stops.some((s) => km(pt(m), pt(s)) <= 1.05));
  plans.push({ id: "A", type: "定時のコミバス", title: `${order.length}か所を回って${hosp.n}へ`, cover: coverA, veh: 1, fare: 200, cost: 800, runs: 8,
    desc: `1日4往復。片道 約${fmt(lenA, 0)}km・${fmt(lenA / KMH * 60, 0)}分（目安）。停留所のまわり約1kmの需要を運びます。`, geo: { line, stops: order } });
  // B デマンド: 病院へ行けない場所すべてを区域にする
  const ridesB = sum(U, "lost", 2040) * 2;
  plans.push({ id: "B", type: "デマンド", title: `行けない場所${U.length}マスを区域にして総合病院へ`, cover: U, veh: Math.max(1, Math.ceil(ridesB / 30)), fare: 300, cost: 462,
    desc: "予約に応じて、区域の中から2つの総合病院まで運びます。", geo: { zone: U } });
  // C 乗り継ぎ: 病院へ行けるバス停まで（5km 以内）
  const served = ms.filter((m) => m.h === "バスで行って帰れる");
  const pairs = U.map((m) => { const s = [...served].sort((a, b) => km(pt(m), pt(a)) - km(pt(m), pt(b)))[0]; return s && km(pt(m), pt(s)) <= 5 ? [m, s] : null; }).filter(Boolean);
  if (pairs.length) {
    const avg = pairs.reduce((s, [m, x]) => s + km(pt(m), pt(x)), 0) / pairs.length * DETOUR;
    const ridesC = sum(pairs.map((p) => p[0]), "lost", 2040) * 2;
    plans.push({ id: "C", type: "乗り継ぎ", title: `${pairs.length}マスから、病院へ行けるバス停まで`, cover: pairs.map((p) => p[0]), veh: Math.max(1, Math.ceil(ridesC / 40)), fare: 200, cost: 462,
      desc: `予約に応じて、近くの病院へ行けるバス停まで運び、そこから今あるバスに乗り継ぎます（平均 約${fmt(avg, 1)}km）。バスの運賃は含めていません。`, geo: { zone: pairs.map((p) => p[0]), links: pairs.map(([m, s]) => [pt(m), pt(s)]) } });
  }
  return plans;
}

function effect(p, y) {
  const trips = sum(p.cover, "lost", y), rides = trips * 2, rev = rides * p.fare * DAYS / 1e4, cost = p.veh * p.cost;
  return { trips, rides, people: trips / PER_PERSON, perRun: p.runs ? rides / p.runs : null, perVeh: p.runs ? null : rides / p.veh, rev, cost, ratio: rev / cost * 100 };
}

// ---- 地図 ----
async function main() {
  MESH = await fetch("data/meshes.json").then((r) => r.json());
  $("#town").innerHTML = TOWNS.map((t) => `<option ${t === st.town ? "selected" : ""}>${t}</option>`).join("");
  $("#town").addEventListener("change", (e) => { st.town = e.target.value; st.plan = null; st.cell = null; PLANS = makePlans(); go(1); fit(); });
  $("#steps").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.disabled) go(+b.dataset.s); });
  $("#to2").addEventListener("click", () => go(2));
  $("#to3").addEventListener("click", () => go(3));
  $("#y1").addEventListener("input", (e) => { st.y1 = +e.target.value; render(); });
  $("#y3").addEventListener("input", (e) => { st.y3 = +e.target.value; render(); });
  $("#open-about").addEventListener("click", () => ($("#about").hidden = false));
  $("#close-about").addEventListener("click", () => ($("#about").hidden = true));
  $("#about").addEventListener("click", (e) => { if (e.target.id === "about") $("#about").hidden = true; });
  $("#cell-back").addEventListener("click", () => { st.cell = null; render(); });
  if (window.innerWidth >= 900) $("#legend-box").open = true;
  PLANS = makePlans();

  map = new maplibregl.Map({ container: "map", style: "https://tiles.openfreemap.org/styles/positron", center: [139.13, 36.72], zoom: 9, attributionControl: { compact: true } });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  map.on("load", () => {
    const empty = { type: "FeatureCollection", features: [] };
    for (const s of ["mesh", "lost", "sel", "zone", "line", "stops", "links"]) map.addSource(s, { type: "geojson", data: empty });
    map.addLayer({ id: "mesh-fill", type: "fill", source: "mesh", paint: { "fill-color": ["get", "col"], "fill-opacity": ["get", "op"] } });
    map.addLayer({ id: "mesh-line", type: "line", source: "mesh", paint: { "line-color": ["get", "col"], "line-width": 0.6, "line-opacity": ["*", ["get", "op"], 1.6] } });
    map.addLayer({ id: "zone", type: "line", source: "zone", paint: { "line-color": ["get", "col"], "line-width": 2.2 } });
    map.addLayer({ id: "links", type: "line", source: "links", paint: { "line-color": "#7048e8", "line-width": 1.5, "line-dasharray": [2, 2] } });
    map.addLayer({ id: "line", type: "line", source: "line", layout: { "line-join": "round", "line-cap": "round" }, paint: { "line-color": "#1f6f5c", "line-width": 4 } });
    map.addLayer({ id: "lost", type: "circle", source: "lost", paint: { "circle-radius": R_EXPR, "circle-color": "#fff", "circle-opacity": 0.6, "circle-stroke-color": "#222", "circle-stroke-width": 1 } });
    map.addLayer({ id: "stops", type: "circle", source: "stops", paint: { "circle-radius": 6, "circle-color": "#fff", "circle-stroke-color": "#1f6f5c", "circle-stroke-width": 3 } });
    map.addLayer({ id: "sel", type: "line", source: "sel", paint: { "line-color": "#111", "line-width": 3 } });
    for (const [n, la, lo] of HOSP) {
      const el = document.createElement("div"); el.className = "hosp"; el.textContent = n;
      new maplibregl.Marker({ element: el, anchor: n === "利根中央病院" ? "top" : "bottom", offset: [0, n === "利根中央病院" ? 6 : -6] }).setLngLat([lo, la]).addTo(map);
    }
    map.on("click", "mesh-fill", (e) => { st.cell = e.features[0].properties.id; render(); });
    map.on("mouseenter", "mesh-fill", () => (map.getCanvas().style.cursor = "pointer"));
    map.on("mouseleave", "mesh-fill", () => (map.getCanvas().style.cursor = ""));
    go(1); fit();
  });
}

function fit() {
  let a = 90, b = -90, c = 180, d = -180;
  for (const m of townMesh()) for (const [lo, la] of ring(m.id)) { a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
  for (const [, la, lo] of HOSP) { a = Math.min(a, la); b = Math.max(b, la); c = Math.min(c, lo); d = Math.max(d, lo); }
  const top = $("#top").getBoundingClientRect().bottom + 8, bottom = window.innerHeight - $("#bottom").getBoundingClientRect().top + 8;
  map.fitBounds([[c, a], [d, b]], { padding: { top, bottom: Math.min(bottom, window.innerHeight * 0.6), left: 16, right: 16 }, duration: 0, maxZoom: 13 });
}

function go(step) {
  if (step === 3 && !st.plan) st.plan = PLANS[0]?.id;
  if (step === 2 && !st.plan) st.plan = PLANS[0]?.id;
  st.step = step; st.cell = null;
  document.querySelectorAll("#steps button").forEach((b) => { b.classList.toggle("on", +b.dataset.s === step); if (b.dataset.s === "3") b.disabled = !st.plan; });
  render();
  fit();
}

const plan = () => PLANS.find((p) => p.id === st.plan);
function stat(k, v, hot) { return `<div class="stat ${hot ? "hot" : ""}"><div class="k">${k}</div><div class="v">${v}</div></div>`; }

function render() {
  if (!map?.getSource("mesh")) return;
  const ms = townMesh(), p = plan(), y = st.step === 3 ? st.y3 : st.y1;
  const coverSet = new Set(st.step >= 2 && p ? p.cover.map((m) => m.id) : []);
  // マス: ①は行き方の色、②③は案で運ぶマスを濃く、ほかを薄く
  map.getSource("mesh").setData({ type: "FeatureCollection", features: ms.map((m) => {
    const inPlan = coverSet.has(m.id);
    const op = st.step === 1 ? (OK.has(m.h) ? 0.3 : 0.5) : (inPlan ? 0.55 : 0.12);
    return { type: "Feature", properties: { id: m.id, col: COL[m.h] || "#999", op }, geometry: { type: "Polygon", coordinates: [ring(m.id)] } };
  }) });
  const lostMs = st.step === 1 ? ms : ms.filter((m) => coverSet.has(m.id));
  map.getSource("lost").setData({ type: "FeatureCollection", features: lostMs.filter((m) => val(m, "lost", y) >= 0.2).map((m) => ({ type: "Feature", properties: { rm: radiusM(val(m, "lost", y)) }, geometry: { type: "Point", coordinates: pt(m) } })) });
  const g = st.step >= 2 && p ? p.geo : {};
  map.getSource("zone").setData({ type: "FeatureCollection", features: (g.zone || []).map((m) => ({ type: "Feature", properties: { col: PLAN_COL[p.id] }, geometry: { type: "LineString", coordinates: ring(m.id) } })) });
  map.getSource("line").setData({ type: "FeatureCollection", features: g.line ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: g.line } }] : [] });
  map.getSource("stops").setData({ type: "FeatureCollection", features: (g.stops || []).map((m) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: pt(m) } })) });
  map.getSource("links").setData({ type: "FeatureCollection", features: (g.links || []).map((l) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: l } })) });
  map.getSource("sel").setData(st.cell ? { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: ring(st.cell) } } : { type: "FeatureCollection", features: [] });

  // 凡例
  const used = new Set(ms.map((m) => m.h));
  $("#legend").innerHTML = Object.keys(COL).filter((x) => used.has(x)).map((x) => `<div><i style="background:${COL[x]}"></i>${x}</div>`).join("")
    + `<div><span class="ring"></span>表に出る需要（送る人を失う通院、${y}年）</div>`
    + (st.step >= 2 ? `<div class="sub">②③では、案で運ぶマスを濃く出しています</div>` : "");

  $("#v1").hidden = st.step !== 1 || !!st.cell; $("#v2").hidden = st.step !== 2 || !!st.cell; $("#v3").hidden = st.step !== 3 || !!st.cell; $("#cell").hidden = !st.cell;
  if (st.cell) return cellView();
  if (st.step === 1) view1(ms);
  if (st.step === 2) view2();
  if (st.step === 3) view3(p);
}

function view1(ms) {
  const y = st.y1, U = unserved(ms);
  $("#y1-label").textContent = `${y}年${y === 2025 ? "（基準）" : ""}`;
  const esc = sum(ms, "esc", y), lost = sum(ms, "lost", y), lostU = sum(U, "lost", y);
  const r = (yy) => sum(ms, "c", yy) / sum(ms, "a80", yy);
  $("#h1").innerHTML = y === 2025
    ? `${st.town}では、65歳以上の通院のうち<b>1日${fmt(esc)}回</b>を、家族などの車の送迎が支えています。この需要は、公共交通の利用者数には表れていません。年を進めると、送る人を失って表に出てくる需要が見えます。`
    : `${st.town}では、${y}年までに、送迎に頼る通院のうち<b>1日${fmt(lost)}回</b>が送る人を失い、需要として表に出てくる見込みです。うち<b>${fmt(lostU)}回</b>は、今の公共交通では総合病院へ行って帰れない場所から出ます。`;
  $("#s1").innerHTML = [
    stat(`表に出る需要（${y}年）`, `${fmt(lost)}<small>回/日</small>`, y > 2025),
    stat("うち公共交通で行けない所から", `${fmt(lostU)}<small>回/日</small>`, y > 2025),
    stat("送る世代÷80歳以上", `${r(2025).toFixed(1)}→${r(y).toFixed(1)}`),
  ].join("");
}

function view2() {
  const ms = townMesh(), U = unserved(ms);
  $("#h2").innerHTML = U.length
    ? `今の公共交通で総合病院へ行けず、2040年までに需要が表に出てくる場所（${U.length}マス、1日${fmt(sum(U, "lost", 2040), 1)}回）を元に、導入例を自動で作りました。`
    : `${st.town}は、村の中のどこからでも、デマンド（ベジバス）で総合病院へ行けます。`;
  $("#plans").innerHTML = PLANS.map((p) => {
    const e40 = effect(p, 2040);
    return `<button type="button" class="plan ${p.id === st.plan ? "on" : ""}" data-p="${p.id}">
      <span class="pid" style="background:${PLAN_COL[p.id]}">${p.id}</span>
      <span class="pt"><b>${p.type}</b> ${p.title}<br><small>${p.desc}</small><br><small>2040年に運ぶ通院 <b>1日${fmt(e40.trips, 1)}回</b></small></span></button>`;
  }).join("");
  $("#plans").querySelectorAll(".plan").forEach((b) => b.addEventListener("click", () => { st.plan = b.dataset.p; document.querySelector('#steps button[data-s="3"]').disabled = false; render(); }));
}

function view3(p) {
  if (!p) return;
  const y = st.y3, e = effect(p, y), e40 = effect(p, 2040);
  $("#p3-name").innerHTML = `<span class="pid" style="background:${PLAN_COL[p.id]}">${p.id}</span><b>${p.type}</b> ${p.title}`;
  $("#y3-label").textContent = `${y}年${y === 2026 ? "（導入した年）" : ""}`;
  $("#h3").innerHTML = `${y}年には、送る人を失った通院のうち<b>1日${fmt(e.trips, 1)}回</b>（通院する人 約${fmt(e.people)}人）を運べます。`
    + (y < 2040 ? ` 2040年には1日${fmt(e40.trips, 1)}回に増える見込みです。初めの年の利用が少なくても、年を追って乗る人が増えます。` : "")
    + ` 導入しなければ、この通院は行き場を失い、タクシーに頼るか、通院を控えることになります。`;
  $("#s3").innerHTML = [
    stat("運べる通院", `${fmt(e.trips, 1)}<small>回/日</small>`, true),
    stat("利用（往復）", `${fmt(e.rides, 1)}<small>回/日</small>`),
    p.runs ? stat("1便あたり", `${fmt(e.perRun, 1)}<small>人</small>`) : stat("1台あたり", `${fmt(e.perVeh, 1)}<small>回/日</small>`),
    stat("通院する人", `約${fmt(e.people)}<small>人</small>`),
    stat("運賃収入", `${fmt(e.rev)}<small>万円/年</small>`),
    stat("運賃", `${p.fare}<small>円</small>`),
  ].join("");
  $("#s3cost").innerHTML = [stat("経費（参考）", `${fmt(e.cost)}<small>万円/年</small>`), stat("台数", `${p.veh}<small>台</small>`), stat("収支率", `${fmt(e.ratio, 1)}<small>%</small>`)].join("");
  $("#n3cost").textContent = `経費は、国の調査の1台あたり年間経費の中央値（${p.type === "定時のコミバス" ? "コミバス約800万円" : "デマンド約462万円"}）× 台数の目安です。国の調査では、収支率の中央値はコミバス14.4%、デマンド12.9%でした。`;
}

function cellView() {
  const m = MESH.find((x) => x.id === st.cell); if (!m) return;
  const y = st.step === 3 ? st.y3 : st.y1, c = COL[m.h], p = plan();
  const inPlan = st.step >= 2 && p && p.cover.some((x) => x.id === m.id);
  $("#cell-title").textContent = `${m.town}（1km四方）`;
  $("#cell-body").innerHTML = `総合病院へ: <span class="acc" style="color:${c}">${m.h}</span>`
    + (m.via ? `<br>バスで行って帰れる総合病院: ${m.via}` : "")
    + (m.stopM != null ? `<br>いちばん近い時刻表つきのバス停まで ${fmt(m.stopM)}m` : "")
    + (st.step >= 2 && p ? `<br>${inPlan ? `案${p.id}で運ぶ場所です` : `案${p.id}では運びません`}` : "")
    + `<div class="stats">${stat("80歳以上", `${fmt(m.y["2025"].a80)}→${fmt(val(m, "a80", y))}<small>人</small>`)}${stat("送る世代（50〜69歳）", `${fmt(m.y["2025"].c)}→${fmt(val(m, "c", y))}<small>人</small>`)}${stat(`表に出る需要（${y}年）`, `${fmt(val(m, "lost", y), 1)}<small>回/日</small>`, y > 2025)}</div>`;
}

main();
