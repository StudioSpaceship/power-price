"use strict";
const API = "https://graphql.frankenergie.nl/";
const TZ = "Europe/Amsterdam";
const HOUR = 3600e3;
const $ = (s, el = document) => el.querySelector(s);
const pager = $("#pager");

/* ---------- time, always in Dutch time ---------- */
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const clockFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });
const longFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" });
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
  if (status[key] === "loading") return;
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
}
function save() {
  const oldest = dateKey(-1);
  for (const k in days) if (k < oldest) delete days[k];
  try { localStorage.setItem("prices", JSON.stringify(days)); } catch {}
}
function refresh(force) {
  for (const d of [0, 1, -1]) {
    const k = dateKey(d);
    // Published prices are final, so only ask again for days we do not have yet.
    if (force || !days[k]) load(k);
  }
}

/* ---------- drawing ---------- */
const euro = p => (p < 0 ? "−" : "") + "€" + Math.abs(p).toFixed(2);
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
  return "<ol>" + hours.map(h => {
    const isNow = now >= h.from && now < h.till;
    const left = (Math.min(h.price, 0) - min) / span * 100, width = Math.abs(h.price) / span * 100;
    return `<li class="${isNow ? "now" : h.till <= now && dayFmt.format(h.from) === dateKey(0) ? "past" : ""}"${isNow ? ' aria-current="time"' : ""}><span>${isNow ? "Now" : clock(h.from)}</span><span class="bar"><i class="${h.price < 0 ? "neg" : ""}" style="left:${left}%;width:${width}%"></i></span><span class="p">${euro3(h.price)}</span></li>`;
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
function pageToday(now) {
  const key = dateKey(0), d = days[key];
  const cur = d && d.hours.find(h => now >= h.from && now < h.till);
  if (!cur) return message(key, 0);
  const tomorrow = days[dateKey(1)];
  const ahead = d.hours.concat(tomorrow ? tomorrow.hours : []).filter(h => h.from > now);
  const best = ahead.length && least(ahead);
  const bestDay = best && dayFmt.format(best.from) !== key ? "tomorrow " : "";
  const tip = !best ? "" : best.price < cur.price
    ? `Cheapest ahead: ${bestDay}${clock(best.from)}, ${euro3(best.price)}`
    : "No cheaper hour coming up in the published prices";
  return `<div class="hero"><div><p class="when">Now, until ${clock(cur.till)}</p>${bigPrice(cur.price)}<p class="verdict">${VERDICT[level(d.hours, cur.price)]}</p><p class="when">All-in price per kWh</p></div>
  <div>${ahead.length ? `<dl class="next">${ahead.slice(0, 8).map(h => `<div><dt>${clock(h.from)}</dt><dd>${euro(h.price)}</dd></div>`).join("")}</dl>` : ""}${tip ? `<p class="tip">${tip}</p>` : ""}</div></div>
  <h2>${longFmt.format(now)}</h2>${rows(d.hours, now)}${foot(d)}`;
}
function pageOther(offset, now) {
  const key = dateKey(offset), d = days[key];
  if (!d) return message(key, offset);
  const lo = least(d.hours), hi = most(d.hours);
  return `<div class="hero"><div><p class="when">Average ${offset < 0 ? "yesterday" : "tomorrow"}</p>${bigPrice(mean(d.hours))}<p class="when">All-in price per kWh</p></div>
  <dl class="facts"><div><dt>Lowest</dt><dd>${euro3(lo.price)}<small>at ${clock(lo.from)}</small></dd></div><div><dt>Highest</dt><dd>${euro3(hi.price)}<small>at ${clock(hi.from)}</small></dd></div></dl></div>
  <h2>${longFmt.format(d.hours[0].from)}</h2>${rows(d.hours, now)}${foot(d)}`;
}
const foot = d => `<p class="foot">Frank Energie prices including energy tax, purchase costs and VAT. Loaded at ${clock(d.at)}.</p>`;

let active = 0;
function render() {
  const now = Date.now();
  for (const s of pager.children) {
    const o = +s.dataset.day, html = o ? pageOther(o, now) : pageToday(now);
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

/* ---------- staying current ---------- */
let shownDay = dateKey(0), lastTry = Date.now();
function tick() {
  if (document.hidden) return;
  if (shownDay !== dateKey(0)) { shownDay = dateKey(0); lastTry = 0; }
  if (Date.now() - lastTry > 5 * 60e3) { lastTry = Date.now(); refresh(); }
  render();
}
setInterval(tick, 20e3);
document.addEventListener("visibilitychange", tick);
addEventListener("online", () => { refresh(); });

goTo(0); refresh(); render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
