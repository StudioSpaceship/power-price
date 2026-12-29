"use strict";
const API = "https://graphql.frankenergie.nl/";
const TZ = "Europe/Amsterdam";
const HOUR = 3600e3;
const PAST_HOURS = 3;
const $ = (s, el = document) => el.querySelector(s);
const pager = $("#pager");

/* ---------- time, always in Dutch time ---------- */
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const clockFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const longFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "short" });
const clock = t => clockFmt.format(t);
function dateKey(offset) {
  const noon = new Date(dayFmt.format(Date.now()) + "T12:00:00Z");
  noon.setUTCDate(noon.getUTCDate() + offset);
  return noon.toISOString().slice(0, 10);
}

/* ---------- data ---------- */
const days = {};      // "2026-01-31" -> { at, hours: [{from, till, price}] }
const status = {};    // "2026-01-31" -> "loading" | "error" | "empty" | "ok"
try { Object.assign(days, JSON.parse(localStorage.getItem("prices") || "{}")); } catch {}

function toHours(list) {
  // Total = everything you pay per kWh. If prices come per quarter, average them per hour.
  const byHour = new Map();
  for (const x of list) {
    const from = Date.parse(x.from), till = Date.parse(x.till);
    const price = x.marketPrice + x.marketPriceTax + x.sourcingMarkupPrice + x.energyTaxPrice;
    if (!Number.isFinite(price) || !Number.isFinite(from)) continue;
    const h = Math.floor(from / HOUR) * HOUR;
    const b = byHour.get(h) || { sum: 0, w: 0 };
    b.sum += price * (till - from); b.w += till - from;
    byHour.set(h, b);
  }
  return [...byHour].sort((a, b) => a[0] - b[0]).map(([from, b]) => ({ from, till: from + HOUR, price: b.sum / b.w }));
}

async function load(key) {
  if (status[key] === "loading") return false;
  status[key] = "loading";
  const query = `query MarketPrices { marketPrices(date:"${key}") { electricityPrices { from till marketPrice marketPriceTax sourcingMarkupPrice energyTaxPrice perUnit } } }`;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 12000);
  try {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query }), signal: stop.signal });
    const json = await r.json();
    const mp = json.data && json.data.marketPrices;
    if (!mp && key <= dateKey(0)) throw new Error("no prices in answer");
    const hours = toHours((mp && mp.electricityPrices) || []);
    if (hours.length) { days[key] = { at: Date.now(), hours }; status[key] = "ok"; save(); }
    else status[key] = "empty";
  } catch (e) {
    console.warn("Could not load", key, e);
    status[key] = "error";
  } finally { clearTimeout(timer); }
  render();
  return status[key] !== "error";
}
function save() {
  const oldest = dateKey(-1);
  for (const k in days) if (k < oldest) delete days[k];
  try { localStorage.setItem("prices", JSON.stringify(days)); } catch {}
}
function refresh(force) {
  // Published prices are final, so only ask again for days we do not have yet.
  return Promise.all([0, 1, -1].map(dateKey).filter(k => force || !days[k]).map(load));
}

/* ---------- drawing ---------- */
const euro3 = p => (p < 0 ? "−" : "") + "€" + Math.abs(p).toFixed(3);
function bigPrice(p) {
  const s = Math.abs(p).toFixed(3);
  return `<div class="price" role="img" aria-label="${euro3(p)} per kilowatt hour"><span class="cur">${p < 0 ? "−" : ""}€</span><span>${s.slice(0, -1)}</span><span class="mil">${s.slice(-1)}</span></div>`;
}
const mean = h => h.reduce((a, x) => a + x.price, 0) / h.length;
const least = h => h.reduce((a, x) => (x.price < a.price ? x : a));
const most = h => h.reduce((a, x) => (x.price > a.price ? x : a));

function level(hours, price) {
  const lo = least(hours).price, hi = most(hours).price;
  if (hi - lo < 0.03) return "mid";
  const t = (price - lo) / (hi - lo);
  return t < 1 / 3 ? "low" : t > 2 / 3 ? "high" : "mid";
}
const VERDICT = { low: "Low for today", mid: "Mid-range for today", high: "High for today" };

function rows(hours, now) {
  const max = Math.max(0, most(hours).price), min = Math.min(0, least(hours).price), span = max - min || 1;
  // Today only: hide hours that ended more than PAST_HOURS ago.
  const today = hours.some(h => now >= h.from && now < h.till);
  const shown = today ? hours.filter(h => h.till > now - PAST_HOURS * HOUR) : hours;
  return "<ol>" + shown.map(h => {
    if (now >= h.from && now < h.till)
      return `<li class="now" aria-current="time"><p class="when">Now, until ${clock(h.till)}</p>${bigPrice(h.price)}<p class="verdict">${VERDICT[level(hours, h.price)]}</p></li>`;
    const left = (Math.min(h.price, 0) - min) / span * 100, width = Math.abs(h.price) / span * 100;
    const past = today && h.till <= now;
    return `<li class="${past ? "past" : ""}"><span>${clock(h.from)}</span><span class="bar"><i class="${h.price < 0 ? "neg" : ""}" style="left:${left}%;width:${width}%"></i></span><span class="p">${euro3(h.price)}</span></li>`;
  }).join("") + "</ol>";
}
function message(key, offset) {
  const s = status[key];
  if (s === "error") return `<div class="msg"><strong>Prices could not be loaded</strong><p>Check your connection and try again.</p><button data-retry>Try again</button></div>`;
  if (s === "empty") return offset === 1
    ? `<div class="msg"><strong>Tomorrow’s prices are not out yet</strong><p>They are usually published in the afternoon.</p></div>`
    : `<div class="msg"><strong>No prices for this day</strong><p>Frank Energie returned nothing for this date.</p><button data-retry>Try again</button></div>`;
  return `<div class="msg"><p>Loading prices…</p></div>`;
}
function page(offset, now) {
  const key = dateKey(offset), d = days[key];
  if (!d || (offset === 0 && !d.hours.some(h => now >= h.from && now < h.till))) return message(key, offset);
  return `<h2><span>${longFmt.format(d.hours[0].from)}</span><span>Average ${euro3(mean(d.hours))}</span></h2>${rows(d.hours, now)}${foot(d)}`;
}
const foot = d => `<p class="foot">Frank Energie prices including energy tax, purchase costs and VAT. Loaded at ${clock(d.at)}.</p>`;

let active = 0;
function render() {
  const now = Date.now();
  for (const s of pager.children) {
    const o = +s.dataset.day, html = page(o, now);
    if (s._html !== html) { const y = s.scrollTop; s.innerHTML = s._html = html; s.scrollTop = y; }
  }
  paint();
}
function paint() {
  const d = days[dateKey(0)], now = Date.now();
  const cur = d && d.hours.find(h => now >= h.from && now < h.till);
  document.body.dataset.level = active === 0 && cur ? level(d.hours, cur.price) : "none";
  for (const b of document.querySelectorAll("nav button")) b.setAttribute("aria-current", +b.dataset.day === active);
  const root = getComputedStyle(document.body);
  $("meta[name=theme-color]").content = root.getPropertyValue("--" + document.body.dataset.level).trim();
}

/* ---------- moving between days ---------- */
const goTo = (o, smooth) => pager.scrollTo({ left: (o + 1) * pager.clientWidth, behavior: smooth && !matchMedia("(prefers-reduced-motion:reduce)").matches ? "smooth" : "instant" });
pager.addEventListener("scroll", () => {
  const o = Math.round(pager.scrollLeft / pager.clientWidth) - 1;
  if (o !== active) { active = o; paint(); }
}, { passive: true });
$("nav").addEventListener("click", e => { const b = e.target.closest("button"); if (b) goTo(+b.dataset.day, true); });
pager.addEventListener("click", e => { if (e.target.closest("[data-retry]")) { refresh(); render(); } });
let width = innerWidth;
addEventListener("resize", () => { if (innerWidth !== width) { width = innerWidth; goTo(active); } });
matchMedia("(prefers-color-scheme:dark)").addEventListener("change", paint);

/* ---------- pull down to refresh ---------- */
const pull = $("#pull"), PULL = 64;
let start = null, dist = 0, busy = false;
function showPull(px, text) { pull.style.height = px + "px"; if (text) pull.textContent = text; }
pager.addEventListener("touchstart", e => {
  const s = e.target.closest("section");
  start = !busy && e.touches.length === 1 && s && s.scrollTop <= 0 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, on: false } : null;
  dist = 0;
}, { passive: true });
pager.addEventListener("touchmove", e => {
  if (!start) return;
  const dx = e.touches[0].clientX - start.x, dy = e.touches[0].clientY - start.y;
  if (!start.on) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
    if (dy <= Math.abs(dx)) { start = null; return; }   // a swipe to another day, or a normal scroll
    start.on = true; pull.classList.add("drag");
  }
  if (e.cancelable) e.preventDefault();
  dist = Math.min(Math.max(dy, 0) * .5, 90);
  showPull(dist, dist >= PULL ? "Release to refresh" : "Pull to refresh");
}, { passive: false });
async function endPull(e) {
  if (!start || !start.on) { start = null; return; }
  start = null; pull.classList.remove("drag");
  if (e.type === "touchcancel" || dist < PULL) return showPull(0);
  busy = true; showPull(44, "Refreshing…");
  const [ok] = await Promise.all([refresh(true), new Promise(r => setTimeout(r, 400))]);
  if ("serviceWorker" in navigator) navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => {});
  showPull(44, ok.every(Boolean) ? "Up to date at " + clock(Date.now()) : "Could not refresh. Check your connection.");
  setTimeout(() => { showPull(0); busy = false; }, 1500);
}
pager.addEventListener("touchend", endPull);
pager.addEventListener("touchcancel", endPull);

/* ---------- staying current ---------- */
let shownDay = dateKey(0), lastTry = Date.now();
function tick() {
  if (document.hidden) return;
  if (shownDay !== dateKey(0)) { shownDay = dateKey(0); lastTry = 0; }
  if (Date.now() - lastTry > 5 * 60e3) { lastTry = Date.now(); refresh(); }
  render();
}
setInterval(tick, 20e3);
let hiddenAt = 0;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) hiddenAt = Date.now();
  else { tick(); if (Date.now() - hiddenAt > 60e3) pager.children[1].scrollTop = 0; }
});
addEventListener("online", () => { refresh(); });

goTo(0); refresh(); render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
