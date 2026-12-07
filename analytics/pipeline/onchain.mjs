#!/usr/bin/env node
/* =====================================================================
   Starknet Gaming: onchain analytics updater
   ---------------------------------------------------------------------
   Reads every game on starknet-gaming.com straight from the chain and
   writes analytics/data/onchain.json, which /analytics renders.

   Starknet mainnet games
     For each game contract it reads the events over Starknet JSON-RPC
     (starknet_getEvents), so every transaction that touched the game is
     counted. The sender of each transaction (starknet_getTransactionByHash)
     gives the unique wallets. Days are cut on UTC midnight; weeks run
     Monday to Monday; months are calendar months.
   Realms: Frontier (and Blitz games on the same shard)
     Read from Herald, the public indexer of the Realms shard
     (https://docs.realms.party/data/get-the-data/).
   Contract lists
     analytics/pipeline/game-sources.json says which contracts belong to
     which game. Games filed in the Open Labels Initiative pick up their
     labelled gaming contracts automatically (via growthepie), so new game
     versions are followed without code changes.

   Runs by itself every Monday and on the 1st of each month
   (.github/workflows/analytics-onchain.yml). Closed weeks and months are
   final and kept; the open week and month are recomputed on each run.

   Usage
     node analytics/pipeline/onchain.mjs [--weeks 12] [--months 3]
                                         [--only slug,slug] [--full]
                                         [--wallets-from YYYY-MM-DD]
   Env
     STARKNET_RPC_URL     one or more mainnet RPC URLs, comma separated
                          (default: https://starknet-rpc.publicnode.com)
     FRONTIER_HERALD_URL  default https://herald.realms.party
   ===================================================================== */

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { createHash } from "node:crypto";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const OUT = path.join(ROOT, "analytics/data/onchain.json");
const CACHE = path.join(ROOT, "analytics/data/days.json");   // per-day counts + hashed wallets of recent days
const SOURCES = path.join(HERE, "game-sources.json");
const SITE = path.join(ROOT, "index.html");

const args = parseArgs(process.argv.slice(2));
const WEEKS = int(args.weeks ?? process.env.ANALYTICS_WEEKS, 12);
const MONTHS = int(args.months ?? process.env.ANALYTICS_MONTHS, 3);
const DAYS_KEEP = 62;
const ONLY = args.only ? new Set(String(args.only).split(",")) : null;
const FULL = !!args.full;
const RPCS = (process.env.STARKNET_RPC_URL || "https://starknet-rpc.publicnode.com")
  .split(",").map(s => s.trim()).filter(Boolean);
const HERALD = (process.env.FRONTIER_HERALD_URL || "https://herald.realms.party").replace(/\/$/, "");
const GTP = "https://api.growthepie.com/v1";
const UA = "starknet-gaming-analytics/1.0 (+https://starknet-gaming.com/analytics/)";
const DAY = 86400;
const EVENT_CHUNK_BLOCKS = 400_000;   // split long getEvents ranges
const BATCH = 100;                    // tx lookups per JSON-RPC batch (big batches get truncated)
const ADDR_GROUP = 40;                // contracts per getEvents call

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const sleep = ms => new Promise(r => setTimeout(r, ms));
function int(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }
function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith("--")) continue;
    const k = a[i].slice(2), v = a[i + 1];
    if (v === undefined || v.startsWith("--")) o[k] = true; else { o[k] = v; i++; }
  }
  return o;
}
const slugOf = n => n.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const normAddr = a => { try { return "0x" + BigInt(a).toString(16); } catch { return String(a).toLowerCase(); } };
const iso = ts => new Date(ts * 1000).toISOString().slice(0, 10);
const tsOf = day => Date.parse(day + "T00:00:00Z") / 1000;
/* wallets are stored as short hashes: the cache can rebuild unique counts without listing addresses */
const wid = a => createHash("sha256").update(a).digest("hex").slice(0, 12);

/* ---------- time periods (UTC) ---------- */
const nowTs = Math.floor(Date.now() / 1000);
const dayStart = ts => ts - (ts % DAY);
function weekStart(ts) { const d = dayStart(ts); const dow = (new Date(d * 1000).getUTCDay() + 6) % 7; return d - dow * DAY; }
function monthStart(ts) { const d = new Date(ts * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) / 1000; }
function addMonths(ts, n) { const d = new Date(ts * 1000); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1) / 1000; }

function wantedPeriods() {
  const weeks = [], months = [];
  const cw = weekStart(nowTs);
  for (let i = WEEKS; i >= 0; i--) { const s = cw - i * 7 * DAY; weeks.push({ start: s, end: s + 7 * DAY }); }
  const cm = monthStart(nowTs);
  for (let i = MONTHS; i >= 0; i--) { const s = addMonths(cm, -i); months.push({ start: s, end: addMonths(s, 1) }); }
  return { weeks, months };
}

/* ---------- HTTP ---------- */
async function getJSON(url, { tries = 4, timeout = 60000 } = {}) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json", "user-agent": UA }, signal: AbortSignal.timeout(timeout) });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      return await r.json();
    } catch (e) { err = e; await sleep(1500 * 2 ** i); }
  }
  throw err;
}

/* ---------- Starknet JSON-RPC ---------- */
let reqId = 0, rpcCalls = 0, rpcStart = 0;
async function rpcPost(body, tries = 7) {
  let err;
  for (let i = 0; i < tries; i++) {
    const url = RPCS[(rpcStart + i) % RPCS.length];
    try {
      rpcCalls++;
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "user-agent": UA },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000)
      });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status} from ${url}`);
      const j = await r.json();
      if (i) rpcStart = (rpcStart + i) % RPCS.length;   // stick to the endpoint that answered
      return j;
    } catch (e) { err = e; await sleep(Math.min(30000, 1000 * 2 ** i)); }
  }
  throw err;
}
async function rpc(method, params) {
  for (let i = 0; i < 4; i++) {
    const j = await rpcPost({ jsonrpc: "2.0", id: ++reqId, method, params });
    if (!j.error) return j.result;
    const msg = j.error.message || JSON.stringify(j.error);
    if (/limit|rate|timeout|busy|try again/i.test(msg) && i < 3) { await sleep(2000 * 2 ** i); continue; }
    throw new Error(`${method}: ${msg}`);
  }
}
async function rpcBatch(calls) {
  const body = calls.map((c, i) => ({ jsonrpc: "2.0", id: i, method: c.method, params: c.params }));
  const j = await rpcPost(body);
  if (!Array.isArray(j)) throw new Error("RPC does not accept batches: " + JSON.stringify(j).slice(0, 160));
  const out = new Array(calls.length);
  for (const x of j) if (x && typeof x.id === "number") out[x.id] = x;
  return out;
}

/* block <-> time */
const tsCache = new Map();
async function blockTs(n) {
  if (!tsCache.has(n)) {
    const b = await rpc("starknet_getBlockWithTxHashes", { block_id: { block_number: n } });
    tsCache.set(n, b.timestamp);
  }
  return tsCache.get(n);
}
let HEAD = null;
async function head() {
  if (!HEAD) {
    const n = await rpc("starknet_blockNumber", []);
    HEAD = { number: n, ts: await blockTs(n) };
  }
  return HEAD;
}
/* first block whose timestamp >= ts (HEAD+1 when ts is in the future) */
async function blockAt(ts, hint = {}) {
  const h = await head();
  if (ts > h.ts) return h.number + 1;
  let lo = hint.lo ?? 0, hi = hint.hi ?? h.number;
  let tlo = await blockTs(lo), thi = await blockTs(hi);
  if (tlo >= ts) return lo;
  let step = 0;
  while (hi - lo > 1) {
    step++;
    let g = step % 3 === 0
      ? (lo + hi) >> 1
      : lo + Math.round((ts - tlo) / Math.max(1, thi - tlo) * (hi - lo));
    g = Math.min(hi - 1, Math.max(lo + 1, g));
    const tg = await blockTs(g);
    if (tg >= ts) { hi = g; thi = tg; } else { lo = g; tlo = tg; }
  }
  return hi;
}

/* events of one contract over [from, to] blocks */
async function scanEvents(address, from, to, onEvent, onPage) {
  let pages = 0, events = 0;
  for (let a = from; a <= to; a += EVENT_CHUNK_BLOCKS) {
    const b = Math.min(to, a + EVENT_CHUNK_BLOCKS - 1);
    let token;
    do {
      const res = await rpc("starknet_getEvents", {
        filter: { from_block: { block_number: a }, to_block: { block_number: b }, address, chunk_size: 1024, ...(token ? { continuation_token: token } : {}) }
      });
      for (const e of res.events) onEvent(e);
      events += res.events.length;
      token = res.continuation_token;
      pages++;
      if (onPage) onPage(pages, events);
    } while (token);
  }
  return pages;
}

/* sender account of each transaction */
const senderOf = t => { const s = t && (t.sender_address || (t.type === "DEPLOY_ACCOUNT" ? t.contract_address : null)); return s ? normAddr(s) : null; };
async function lookupBatch(chunk) {
  // a refused or partial batch is retried as a batch (with a pause), never as 200 single calls
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      const res = await rpcBatch(chunk.map(h => ({ method: "starknet_getTransactionByHash", params: { transaction_hash: h } })));
      return chunk.map((h, k) => (res[k] && res[k].result) || null);
    } catch (e) { await sleep(Math.min(30000, 1500 * 2 ** attempt)); }
  }
  return chunk.map(() => null);
}
async function sendersOf(hashes) {
  const out = new Map();
  let size = BATCH, done = 0, nextLog = 10000;
  const t0 = Date.now();
  while (done < hashes.length) {
    const chunk = hashes.slice(done, done + size);
    const txs = await lookupBatch(chunk);
    let missing = [];
    chunk.forEach((h, k) => { if (txs[k]) out.set(h, senderOf(txs[k])); else missing.push(h); });
    if (missing.length) {
      if (missing.length > chunk.length / 2) size = Math.max(40, size >> 1);   // the node is struggling: smaller batches
      const again = await lookupBatch(missing);
      const still = [];
      missing.forEach((h, k) => { if (again[k]) out.set(h, senderOf(again[k])); else still.push(h); });
      for (const h of still) { try { out.set(h, senderOf(await rpc("starknet_getTransactionByHash", { transaction_hash: h }))); } catch { out.set(h, null); } }
    } else if (size < BATCH) size = Math.min(BATCH, size + 20);
    done += chunk.length;
    if (done >= nextLog || done === hashes.length) {
      log(`    senders ${done}/${hashes.length} (${Math.round(done / Math.max(1, (Date.now() - t0) / 1000))}/s)`);
      nextLog += 10000;
    }
  }
  return out;
}

/* ---------- inputs ---------- */
async function siteGames() {
  const html = await readFile(SITE, "utf8");
  const m = html.match(/const GAMES = (\[[\s\S]*?\n\]);/);
  if (!m) throw new Error("GAMES array not found in index.html");
  return vm.runInNewContext("(" + m[1] + ")", {}, { timeout: 1000 });
}
async function readPrev() {
  try { return JSON.parse(await readFile(OUT, "utf8")); } catch { return null; }
}

/* growthepie / OLI labels: gaming contracts active in the last 180 days */
const gtpCache = new Map();
async function labelledContracts(owner, src) {
  if (!gtpCache.has(owner)) gtpCache.set(owner, getJSON(`${GTP}/apps/details/${owner}.json`));
  const d = await gtpCache.get(owner);
  const out = new Map();
  const inc = src.include ? new RegExp(src.include, "i") : null;
  const exc = src.exclude ? new RegExp(src.exclude, "i") : null;
  for (const span of ["180d", "90d", "30d", "7d"]) {
    const tbl = d.contracts_table && d.contracts_table[span];
    if (!tbl) continue;
    for (const row of tbl.data) {
      const r = Object.fromEntries(tbl.types.map((t, i) => [t, row[i]]));
      if (r.origin_key !== "starknet" || r.main_category_key !== "social" || r.sub_category_key !== "gaming") continue;
      if (!(r.txcount > 0)) continue;
      const label = r.name || "";
      if (inc && !inc.test(label)) continue;
      if (exc && exc.test(label)) continue;
      out.set(normAddr(r.address), { address: normAddr(r.address), label, source: "OLI label (growthepie)" });
    }
  }
  if (!out.size && d.contracts_table && d.contracts_table.max) {
    const tbl = d.contracts_table.max;
    const rows = tbl.data.map(row => Object.fromEntries(tbl.types.map((t, i) => [t, row[i]])))
      .filter(r => r.origin_key === "starknet" && r.main_category_key === "social" && r.sub_category_key === "gaming"
        && (!inc || inc.test(r.name || "")) && !(exc && exc.test(r.name || "")))
      .sort((a, b) => (b.txcount || 0) - (a.txcount || 0)).slice(0, 12);
    for (const r of rows) out.set(normAddr(r.address), { address: normAddr(r.address), label: r.name || "", source: "OLI label (growthepie), quiet" });
  }
  return [...out.values()];
}

async function gtpCompare() {
  try {
    const d = await getJSON(`${GTP}/apps/app_overview_30d.json`, { timeout: 90000 });
    const t = d.data.types, map = new Map();
    for (const row of d.data.data) {
      const r = Object.fromEntries(t.map((k, i) => [k, row[i]]));
      if (r.origin_key === "starknet") map.set(r.owner_project, r);
    }
    return { updated: d.last_updated_utc, map };
  } catch (e) { log("growthepie overview unavailable:", e.message); return null; }
}

/* ---------- Realms shard (Herald) ---------- */
async function heraldGames(mode, periods) {
  let dir;
  try { dir = await getJSON(`${HERALD}/games`); }
  catch (e) { log("Herald unavailable:", e.message); return null; }
  const games = (dir.games || []).filter(g => (g.mode || "").toLowerCase() === mode);
  if (!games.length) return { games: [], daily: new Map(), players: 0, realms: 0, confirmed_block: dir.confirmed_block };
  const daily = new Map();
  let players = 0, realms = 0;
  const seasons = [];
  for (const g of games) {
    let st = null;
    try { st = await getJSON(`${HERALD}/games/${g.game_id}/stats`); } catch (e) { log(`Herald stats ${g.game_id}:`, e.message); }
    const days = (st && st.transactions && st.transactions.days) || [];
    for (const d of days) daily.set(d.day, (daily.get(d.day) || 0) + Number(d.transactions || 0));
    players += Number((st && st.players) ?? g.player_count ?? 0);
    realms += Number((st && st.realms) ?? g.settled_realms_count ?? 0);
    seasons.push({
      game_id: g.game_id, name: g.name, status: g.status, day_index: g.day_index ?? null,
      players: Number((st && st.players) ?? g.player_count ?? 0),
      realms: Number((st && st.realms) ?? g.settled_realms_count ?? 0),
      tx_total: Number((st && st.transactions && st.transactions.total) ?? 0),
      aspect_members: g.aspect_members || null,
      start: g.clock && g.clock.start_main_at ? Number(g.clock.start_main_at) : null,
      end: g.clock && (g.clock.end_at || g.clock.scheduled_end_at) ? Number(g.clock.end_at || g.clock.scheduled_end_at) : null
    });
  }
  return { games: seasons, daily, players, realms, confirmed_block: dir.confirmed_block };
}

/* ---------- main ---------- */
async function main() {
  const started = Date.now();
  const [games, sources, prev] = await Promise.all([siteGames(), readFile(SOURCES, "utf8").then(JSON.parse), readPrev()]);
  const prevBySlug = new Map((prev?.games || []).map(g => [g.slug, g]));
  const P = wantedPeriods();
  const cmp = await gtpCompare();

  const out = [];
  const chainJobs = [];   // games read from Starknet mainnet

  for (const g of games) {
    const slug = slugOf(g.name);
    const src = sources[slug] || {};
    const base = {
      slug, name: g.name, cat: g.cat, status: g.status, desc: g.desc || "",
      logo: g.logo || null, art: g.art || null, website: g.website || null, twitter: g.twitter || null,
      tokenterminal: src.tokenterminal || null
    };
    const old = prevBySlug.get(slug);
    if (ONLY && !ONLY.has(slug)) { if (old) out.push({ ...old, ...base }); else out.push({ ...base, tracked: false, note: src.note || null }); continue; }

    let contracts = [];
    if (src.growthepie) {
      try { contracts = await labelledContracts(src.growthepie, src); }
      catch (e) { log(`${slug}: labels unavailable (${e.message}), using last known contracts`); contracts = (old?.contracts || []).filter(c => c.source !== "manual"); }
    }
    for (const c of src.contracts || []) {
      const a = normAddr(c.address);
      if (!contracts.some(x => x.address === a)) contracts.push({ address: a, label: c.label || "", source: "manual" });
    }

    const entry = { ...base, tracked: contracts.length > 0 || !!src.herald_mode, chain: src.herald_mode && !contracts.length ? "realms-shard" : "starknet", contracts, note: src.note || null };
    if (cmp && src.growthepie) {
      const r = cmp.map.get(src.growthepie);
      entry.compare = { growthepie: { owner: src.growthepie, updated: cmp.updated, tx_30d: r ? r.txcount : 0, prev_tx_30d: r ? r.prev_txcount : 0, wallets_30d: r ? r.daa : 0, prev_wallets_30d: r ? r.prev_daa : 0 } };
    }
    out.push(entry);
    if (contracts.length) chainJobs.push({ entry, old });
    if (src.herald_mode) entry.herald_mode = src.herald_mode;
  }

  /* ---- Starknet mainnet ----
     analytics/data/days.json keeps the last DAYS_KEEP days per game: transactions and hashed
     wallets. Each run reads only the days since the previous run (the last, partial day is read
     again), so weekly and monthly unique wallets are rebuilt from the cache instead of the chain. */
  if (chainJobs.length) {
    const h = await head();
    log(`RPC ${RPCS[0]}  head block ${h.number} (${new Date(h.ts * 1000).toISOString()})`);
    const cache = FULL ? { games: {} } : await readFile(CACHE, "utf8").then(JSON.parse).catch(() => ({ games: {} }));
    const today = dayStart(Math.min(nowTs, h.ts));
    const isFinal = (list, start) => list?.some(p => p.start === iso(start) && p.final);

    // first day to read from the chain
    let scanFrom = Infinity;
    for (const { entry, old } of chainJobs) {
      const days = Object.keys(cache.games[entry.slug] || {}).sort();
      const last = days.length ? tsOf(days[days.length - 1]) : null;
      const covered = d => days.length && d >= tsOf(days[0]);
      for (const list of [[P.weeks, old?.weekly], [P.months, old?.monthly]]) {
        for (const p of list[0]) {
          if (!FULL && isFinal(list[1], p.start)) continue;
          scanFrom = Math.min(scanFrom, covered(p.start) && last !== null ? last : p.start);
          break;
        }
      }
      if (last !== null) scanFrom = Math.min(scanFrom, last);
    }
    if (!Number.isFinite(scanFrom)) scanFrom = today;
    if (args["wallets-from"]) scanFrom = Math.min(scanFrom, tsOf(String(args["wallets-from"])));   // backfill wallets
    const firstRun = !Object.keys(cache.games).length;
    let lastCached = -Infinity;
    for (const g of Object.values(cache.games)) for (const k of Object.keys(g)) lastCached = Math.max(lastCached, tsOf(k));
    let walletsFrom = args["wallets-from"] ? tsOf(String(args["wallets-from"])) : (firstRun ? weekStart(nowTs) - 7 * DAY : Math.max(scanFrom, lastCached));
    walletsFrom = Math.max(walletsFrom, scanFrom);

    const dayList = [];
    for (let d = scanFrom; d <= today; d += DAY) dayList.push(d);
    log(`reading ${iso(scanFrom)} -> today (${dayList.length} days), wallets from ${iso(walletsFrom)}`);
    const bounds = [];
    let lo = 0;
    for (const d of dayList) {
      // bracket the search with the recent block rate so it needs only a few calls
      let hi;
      if (lo > 0) {
        const tlo = await blockTs(lo);
        const rate = (h.number - lo) / Math.max(1, h.ts - tlo);
        const guess = Math.min(h.number, lo + Math.ceil((d - tlo) * rate * 1.25) + 50);
        if (guess < h.number && await blockTs(guess) >= d) hi = guess;
      }
      const b = await blockAt(d, { lo, hi });
      bounds.push(b); lo = Math.max(0, b - 1);
    }
    const firstBlock = bounds[0], lastBlock = h.number;
    const dayOfBlock = n => { let a = 0, z = bounds.length - 1; while (a < z) { const m = (a + z + 1) >> 1; if (bounds[m] <= n) a = m; else z = m - 1; } return a; };
    log(`blocks ${firstBlock} -> ${lastBlock}`);

    // one pass over the window for all contracts of all games (getEvents takes an address list)
    const byAddr = new Map();
    for (const job of chainJobs) {
      job.txDay = new Map();
      for (const c of job.entry.contracts) { c.events = 0; byAddr.set(c.address, { job, c }); }
    }
    const addrs = [...byAddr.keys()];
    let pages = 0;
    const t0 = Date.now();
    for (let i = 0; i < addrs.length; i += ADDR_GROUP) {
      pages += await scanEvents(addrs.slice(i, i + ADDR_GROUP), firstBlock, lastBlock, e => {
        const hit = byAddr.get(normAddr(e.from_address));
        if (!hit) return;
        hit.c.events++;
        if (!hit.job.txDay.has(e.transaction_hash)) hit.job.txDay.set(e.transaction_hash, dayOfBlock(e.block_number));
      }, (n, ev) => { if (n % 200 === 0) log(`  events: ${n} pages, ${ev} events, ${((Date.now() - t0) / 1000).toFixed(0)}s`); });
    }
    const need = new Set();
    for (const job of chainJobs) for (const [hsh, di] of job.txDay) if (dayList[di] >= walletsFrom) need.add(hsh);
    log(`events: ${pages} pages in ${((Date.now() - t0) / 1000).toFixed(0)}s; ${need.size} transactions need their sender`);
    const snd = need.size ? await sendersOf([...need]) : new Map();

    for (const job of chainJobs) {
      const { entry, old, txDay } = job;
      const days = cache.games[entry.slug] = cache.games[entry.slug] || {};
      const tx = new Array(dayList.length).fill(0), ws = dayList.map(() => new Set());
      for (const [hsh, di] of txDay) { tx[di]++; const s = snd.get(hsh); if (s) ws[di].add(wid(s)); }
      dayList.forEach((d, i) => {
        const k = iso(d), was = days[k];
        days[k] = { tx: tx[i], w: d >= walletsFrom ? [...ws[i]].sort() : (was && was.tx === tx[i] ? was.w ?? null : null) };
      });

      const have = Object.keys(days).sort();
      const firstHave = have.length ? tsOf(have[0]) : Infinity;
      const sumRange = (start, end) => {
        if (start < firstHave) return null;                         // not in the cache any more
        let t = 0, all = true; const w = new Set();
        for (let d = start; d < Math.min(end, today + DAY); d += DAY) {
          const x = days[iso(d)];
          if (!x) return null;
          t += x.tx;
          if (x.w) x.w.forEach(v => w.add(v)); else all = false;
        }
        return { tx: t, wallets: all ? w.size : null };
      };
      const build = (list, oldList, cap) => {
        const rows = list.map(p => {
          const prevRow = oldList?.find(x => x.start === iso(p.start));
          const v = sumRange(p.start, p.end);
          if (!FULL && prevRow?.final && !(prevRow.wallets === null && v && v.wallets !== null)) return prevRow;
          if (!v) return prevRow || { start: iso(p.start), end: iso(p.end), tx: null, wallets: null, final: false };
          return { start: iso(p.start), end: iso(p.end), tx: v.tx, wallets: v.wallets ?? (prevRow?.wallets ?? null), final: p.end <= h.ts };
        });
        const older = (oldList || []).filter(x => x.final && x.start < rows[0].start);  // history keeps growing
        return [...older, ...rows].slice(-cap);
      };
      entry.weekly = build(P.weeks, old?.weekly, 104);
      entry.monthly = build(P.months, old?.monthly, 36);
      // keep the cache short: enough for the open month, the open week and the daily chart
      const keepFrom = iso(today - (DAYS_KEEP - 1) * DAY);
      for (const k of Object.keys(days)) if (k < keepFrom) delete days[k];
      entry.daily = Object.keys(days).sort().map(k => ({ day: k, tx: days[k].tx, wallets: days[k].w ? days[k].w.length : null }));
      entry.updated_through = new Date(h.ts * 1000).toISOString();
      delete job.txDay;
      const lw = entry.weekly.filter(p => p.final).at(-1);
      log(`  ${entry.slug}: ${txDay.size} tx read; last full week ${lw ? `${lw.tx} tx / ${lw.wallets ?? "-"} wallets` : "-"}`);
    }
    for (const k of Object.keys(cache.games)) if (!chainJobs.some(j => j.entry.slug === k) && !(ONLY && !ONLY.has(k))) delete cache.games[k];
    cache.updated = new Date().toISOString();
    await mkdir(path.dirname(CACHE), { recursive: true });
    await writeFile(CACHE, JSON.stringify(cache) + "\n");
  }

  /* ---- Realms shard games (Herald) ---- */
  for (const entry of out) {
    if (!entry.herald_mode || (ONLY && !ONLY.has(entry.slug))) continue;
    const hg = await heraldGames(entry.herald_mode, P);
    if (!hg) continue;
    if (!hg.games.length) {
      if (!entry.contracts?.length) { entry.tracked = false; entry.note = entry.note || "No live season on the Realms shard right now."; }
      continue;
    }
    const tx = (s, e) => { let t = 0; for (const [day, n] of hg.daily) { const ts = Date.parse(day + "T00:00:00Z") / 1000; if (ts >= s && ts < e) t += n; } return t; };
    const merge = (list, mainnet) => list.map((p, i) => {
      const own = tx(p.start, p.end), base = mainnet?.[i];
      return { start: iso(p.start), end: iso(p.end), tx: (base?.tx || 0) + own, wallets: base?.wallets ?? null, shard_tx: own, final: p.end <= nowTs };
    });
    entry.weekly = merge(P.weeks, entry.weekly);
    entry.monthly = merge(P.months, entry.monthly);
    const days = [...hg.daily.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([day, n]) => ({ day, tx: n, wallets: null }));
    entry.daily = days.slice(-DAYS_KEEP);
    entry.shard = { source: "herald", url: HERALD, confirmed_block: hg.confirmed_block, players: hg.players, realms: hg.realms, games: hg.games };
    entry.tracked = true;
    entry.updated_through = new Date().toISOString();
  }

  const data = {
    version: 1,
    generated_at: new Date().toISOString(),
    method: "Starknet JSON-RPC: starknet_getEvents on each game contract; unique transactions and unique sender accounts per UTC day, week (Mon-Mon) and calendar month. Realms shard games: Herald.",
    rpc: RPCS.map(u => new URL(u).host),
    head_block: HEAD?.number ?? prev?.head_block ?? null,
    schedule: "Every Monday 04:17 UTC and on the 1st of each month 04:47 UTC",
    periods: { weeks: P.weeks.map(p => iso(p.start)), months: P.months.map(p => iso(p.start)) },
    games: out
  };
  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(data, null, 1) + "\n");
  log(`wrote ${path.relative(ROOT, OUT)}: ${out.filter(g => g.tracked).length}/${out.length} games tracked, ${rpcCalls} RPC calls, ${((Date.now() - started) / 1000).toFixed(0)}s`);
}

main().catch(e => { console.error(e); process.exit(1); });
