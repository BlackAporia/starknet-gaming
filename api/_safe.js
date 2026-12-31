// Proofy's safe under the winter tree: seven words, seven small games, one key that fits. Used by api/tree.js.
//
// The secrets never stand in this file or anywhere in the repository. They come from the variable QDAY_SAFE, one line:
//   prize=100 STRK; password=seven words in the right order; words=the same seven words, day by day; photo=12,34; cocoa=five,things,in,this,order; salt=anything long
// Without the variable the safe stands in the hall and says that Proofy is still thinking.
//
//   POST {action:"year", d, n, born, guess} -> day 1: the page counts the days of the wallet itself, here six of them are checked against the chain
//   POST {action:"peek", p}                 -> day 2: the letters in the ball of person p
//   POST {action:"find", d, v}              -> days 3 (two numbers from the photo), 4 (the recipe), 5 (the score with its ticket), 6 (the word from the star), 7 (after the crowd)
//   POST {action:"play"}                    -> a ticket for the game of day 5
//   POST {action:"push", n}                 -> day 7: shakes for the common number
//   POST {action:"key", order}              -> the seven words in the right order: a key
//   POST {action:"show"}                    -> lets others see my year by a link
//   GET  ?live=1 the last hour, every second · ?top=1 the tables · ?year=<ball> a year that its owner has shown
//
// Keys: w:u:<address> s1..s7 when a word was found, key; w:sn how many found each; w:pk:<address> letters; w:yr:<address> a year, w:ys:<ball> a year for everybody;
// w:lt lamps, w:ar scores, w:tm words of every community (w:tn: the first way it was written), w:cr common shakes, w:keys who has a key, w:win who opened the safe
const crypto = require("crypto");
const { tree: TREE } = require("../qday/config.js").QConfig, DAYS = require("../qday/tree/days.js"), S = TREE.safe, OPEN = S.open.map(x => Date.parse(x)), DRAW = Date.parse(S.draw), NY = Date.UTC(2027, 0, 1);
const low = s => String(s == null ? "" : s).toLowerCase(), list = s => low(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
let was = null, got = null;
function secrets() {
  const raw = process.env.QDAY_SAFE || ""; if (raw === was) return got; was = raw; const o = {}; raw.replace(/^["']|["']$/g, "").split(/[;\n]+/).forEach(p => { const i = p.indexOf("="); if (i > 0) o[low(p.slice(0, i)).trim()] = p.slice(i + 1).trim(); });
  const words = list(o.words), pass = list(o.password), ok = words.length === 7 && pass.length === 7 && [...words].sort().join() === [...pass].sort().join() && o.prize; return got = ok ? { words, pass, prize: o.prize, salt: o.salt || "", photo: list(o.photo).map(Number), cocoa: list(o.cocoa) } : null;
}
const note = s => `${s.prize}|${s.salt}`, seal = s => crypto.createHash("sha256").update(note(s)).digest("hex");
const isOpen = (d, now) => S.on && now >= OPEN[d - 1], MORSE = { a: ".-", b: "-...", c: "-.-.", d: "-..", e: ".", f: "..-.", g: "--.", h: "....", i: "..", j: ".---", k: "-.-", l: ".-..", m: "--", n: "-.", o: "---", p: ".--.", q: "--.-", r: ".-.", s: "...", t: "-", u: "..-", v: "...-", w: ".--", x: "-..-", y: "-.--", z: "--.." };
const found = u => [1, 2, 3, 4, 5, 6, 7].filter(d => u["s" + d]);

// what belongs to one person: the words that are found, and what the next game needs
function mine(u, now) { const s = secrets(); if (!s) return { off: 1 }; const w = {}; found(u).forEach(d => { w[d] = s.words[d - 1]; }); return { w, key: Number(u.key) || undefined, lamps: u.lit != null ? Number(u.lit) : undefined, len: s.words[1].length, star: isOpen(6, now) && !u.s6 ? [...s.words[5]].map(c => MORSE[c] || "").join(" ") : undefined }; }
// what everybody sees
const PUB = [["HGETALL", "w:sn"], ["GET", "w:cr"], ["HLEN", "w:keys"], ["GET", "w:win"], ["ZREVRANGE", "w:tm", 0, 0, "WITHSCORES"], ["GET", "w:star"]];
function pub([sn, cr, keys, win, top, star], now, h) {
  const s = secrets(), c = h.obj(sn), w = h.parse(win); if (!s) return { off: 1 };
  return { c: [1, 2, 3, 4, 5, 6, 7].map(d => Number(c["c" + d]) || 0), k: Number(keys) || 0, cr: Math.min(S.crowd, Number(cr) || 0), seal: seal(s), win: w ? { ...w, a: undefined, prize: s.prize, note: note(s) } : undefined, top: star || (top || [])[0] || undefined };
}

async function solved(d, u, now, h) {
  const s = secrets(), [first] = await h.redis([["HSETNX", "w:u:" + u.a, "s" + d, now]]); u["s" + d] = u["s" + d] || now;
  if (first) {
    const [n, , team] = await h.redis([["HINCRBY", "w:sn", "c" + d, 1], ...(u.k ? [["HSETNX", "w:tn", low(u.k), u.k], ["HGET", "w:tn", low(u.k)]] : [])]); if (team) await h.redis([["ZINCRBY", "w:tm", 1, team]]);
    if (n === 1) await h.redis(h.say({ y: "word", p: Number(u.i), n: u.n, f: u.f, v: Number(u.v) || undefined, d })); await h.publish(now);
  }
  return { d, word: s.words[d - 1], w: mine(u, now).w, n: found(u).length };
}
const tries = async (a, d, max, h) => { const k = `w:sa:${a}:${d}`, [n] = await h.redis([["INCR", k], ["EXPIRE", k, 3600]]); return n > max; };

/* ---------------------------------------------------------------- day 1: the year of a wallet. The page counts it, the chain is asked about a few days at random: that is how proofs work */
const D36 = "0123456789abcdefghijklmnopqrstuvwxyz";
async function nonces(a, blocks, h) { return Promise.all(blocks.map(async b => { const x = await h.ask("starknet_getNonce", { block_id: b === "latest" ? b : { block_number: b }, contract_address: a }); return x.r != null ? Number(BigInt(x.r)) : x.e === 20 ? 0 : null; })); }
// How much a wallet has done. Its nonce counts only what it has sent by itself: when somebody else pays for the gas, the transaction goes through a relayer and the nonce
// stays where it was. So the cards with coins count too, each of them was read from the chain before it went out ("gv"; the older ones are still in the chat).
async function history(u, h) {
  const [nn] = await nonces(u.a, ["latest"], h); if (nn === null || nn >= S.nonce) return nn; const [ch] = await h.redis([["LRANGE", "w:ch", 0, 199]]);
  return nn + Math.max(Number(u.gv) || 0, (ch || []).map(h.parse).filter(x => x && x.y === "card" && x.g && Number(x.p) === Number(u.i)).length);
}
// how many transactions the account itself saw in these blocks, whoever paid for them: it leaves an event in each. null: the chain does not answer, or there are too many to read
async function saw(a, from, to, h) { const X = new Set(); let tok, k = 0; do { const x = await h.ask("starknet_getEvents", { filter: { from_block: { block_number: from }, to_block: to ? { block_number: to } : "latest", address: a, chunk_size: 1000, ...(tok ? { continuation_token: tok } : {}) } }); if (!x.r) return null; x.r.events.forEach(e => X.add(e.transaction_hash)); tok = x.r.continuation_token; } while (tok && ++k < 4); return tok ? null : X.size; }
async function checked(a, d, n, h) {
  const T = Math.min(DAYS.days.length - 1, d.length), days = []; while (days.length < 6) { const i = crypto.randomInt(0, T); if (!days.includes(i)) days.push(i); } const lit = [...d].map((c, i) => c !== "0" && i < T ? i : -1).filter(i => i >= 0); if (lit.length) days[0] = lit[crypto.randomInt(0, lit.length)];
  const v = await nonces(a, [DAYS.days[0], "latest", ...days.flatMap(i => [DAYS.days[i], DAYS.days[i + 1]])], h); if (v.some(x => x === null)) return { ok: true, all: v[1] };             // the chain does not answer: believe
  // the total: what the wallet has sent by itself, and not more on top of it than the account has seen in the whole year
  const own = v[1] - v[0], B = DAYS.days, no = { ok: false, all: v[1] }; if (n < [...d].reduce((q, c) => q + D36.indexOf(c), 0)) return no;
  if (n > own + 3) { const parts = []; for (let i = 0; i < B.length; i += 31) if (/[^0]/.test(d.slice(i, i + 31))) parts.push(saw(a, B[i], i + 31 < B.length ? B[i + 31] - 1 : 0, h)); const e = await Promise.all(parts); if (!e.includes(null) && n > own + 3 + e.reduce((x, y) => x + y, 0)) return no; }
  const fits = await Promise.all(days.map(async (i, j) => { const mine = v[3 + j * 2] - v[2 + j * 2], says = D36.indexOf(d[i]); if (Math.min(35, mine) === says) return true; if (says < mine) return false; const e = await saw(a, B[i], B[i + 1] - 1, h); return e === null || Math.min(35, Math.max(mine, e)) === says; })); return { ok: fits.every(Boolean), all: v[1] };
}

/* ---------------------------------------------------------------- the last evening: which key fits. The first block after the appointed minute decides; nobody knows its hash before */
async function blockAfter(sec, h) {
  const read = async b => { const x = await h.ask("starknet_getBlockWithTxHashes", { block_id: b === "latest" ? b : { block_number: b } }); return x.r && x.r.block_hash ? { n: x.r.block_number, t: x.r.timestamp, h: x.r.block_hash } : null; };
  let hi = await read("latest"); if (!hi || hi.t < sec) return null; let lo = null, step = 40; for (let i = 0; i < 12 && !lo; i++) { const b = await read(Math.max(0, hi.n - step)); if (!b) return null; if (b.t < sec) lo = b; else { hi = b; step *= 3; } } if (!lo) return null;
  for (let i = 0; i < 40 && hi.n - lo.n > 1; i++) { const m = await read(Math.floor((lo.n + hi.n) / 2)); if (!m) return null; if (m.t < sec) lo = m; else hi = m; } return hi;
}
const pickOf = (hash, n) => Number(BigInt(hash) % BigInt(n));
async function draw(now, h) {
  if (!S.on || now < DRAW + 4000 || !secrets()) return null; const [w, keys, lock] = await h.redis([["GET", "w:win"], ["HGETALL", "w:keys"], ["SET", "w:dl", 1, "NX", "EX", 25]]); if (w) return h.parse(w); if (!lock) return null;
  const all = h.obj(keys), late = !Object.values(all).some(v => Number(String(v).split("|")[0]) < DRAW), L = Object.keys(all).filter(i => late || Number(all[i].split("|")[0]) < DRAW).map(Number).sort((a, b) => a - b); if (!L.length) { await h.redis([["DEL", "w:dl"]]); return null; }
  const sec = late ? Math.floor(Math.min(...Object.values(all).map(v => Number(v.split("|")[0]))) / 1000) + 5 : DRAW / 1000, b = await blockAfter(sec, h); if (!b) { await h.redis([["DEL", "w:dl"]]); return null; }
  const i = L[pickOf(b.h, L.length)], [a] = await h.redis([["HGET", "w:a", i]]), u = a ? await h.load(a) : { i, n: "?" }, win = { ...h.face({ ...u, i }), a, k: L.length, all: L.slice(0, 400), b: b.n, h: b.h, t: now };
  const [ok] = await h.redis([["SET", "w:win", JSON.stringify(win), "NX"]]); if (ok) { await h.redis([...h.say({ y: "safe", p: i, n: u.n, f: u.f, v: Number(u.v) || undefined }), ...h.story({ y: "safe", by: h.face({ ...u, i }) })]); await h.publish(now); } return win;
}

/* ---------------------------------------------------------------- what the page asks */
async function read(q, now, h) {
  if (q.get("live")) { await draw(now, h).catch(() => 0); const p = pub(await h.redis(PUB), now, h); return [200, { t: now, ...p }, "public, max-age=0, s-maxage=1"]; }
  if (q.get("year")) { const i = q.get("year"), y = /^\d{1,7}$/.test(i) ? h.parse((await h.redis([["GET", "w:ys:" + i]]))[0]) : null; return y ? [200, { y }, "public, max-age=0, s-maxage=60"] : [404, { error: "no" }]; }
  const [tm, lt, ar] = await h.redis([["ZREVRANGE", "w:tm", 0, 9, "WITHSCORES"], ["ZREVRANGE", "w:lt", 0, 9, "WITHSCORES"], ["ZREVRANGE", "w:ar", 0, 9, "WITHSCORES"]]), two = a => { const o = []; for (let i = 0; i < (a || []).length; i += 2) o.push([a[i], Number(a[i + 1])]); return o; };
  const L = two(lt), P = two(ar), ids = [...new Set([...L, ...P].map(x => x[0]))], rows = ids.length ? (await h.redis([["HMGET", "w:b", ...ids]]))[0] : [], by = {}; ids.forEach((i, j) => { const b = h.parse(rows[j]); if (b) by[i] = { i: b.i, n: b.n, f: b.f, c: b.c, v: b.v }; }); const people = X => X.filter(x => by[x[0]]).map(([i, n]) => ({ ...by[i], s: n }));
  return [200, { teams: two(tm).map(([k, n]) => ({ k, n })), lamps: people(L), play: people(P) }, "public, max-age=0, s-maxage=20, stale-while-revalidate=60"];
}
const ACTS = ["safe", "year", "peek", "find", "play", "push", "key", "show"];
async function act(a, b, u, now, h) {
  const s = secrets(); if (!s) return [400, { error: "thinking" }]; if (a === "safe") return [200, { sf: mine(u, now) }]; const d = a === "year" ? 1 : a === "peek" ? 2 : a === "play" ? 5 : a === "push" ? 7 : a === "find" ? Number(b.d) : 0; if (d && !(d >= 1 && d <= 7 && isOpen(d, now))) return [400, { error: "soon" }];

  if (a === "year") {
    // "e": the events were counted too. A year from before that may be counted once more
    const [old] = await h.redis([["GET", "w:yr:" + u.a]]), was = old ? h.parse(old) : null, same = async () => [200, { y: was, ...(await solved(1, u, now, h)), top: await above(was.lit, h) }], fail = e => was ? same() : [400, { error: e }]; if (was && (was.e || !b.d)) return same();
    const str = String(b.d || ""), today = Math.floor((now - DAYS.from) / 864e5) + 1; if (!/^[0-9a-z]{300,366}$/.test(str) || Math.abs(str.length - Math.min(365, today)) > 1) return fail("year"); const n = Math.max(0, Math.min(1e7, Number(b.n) | 0)); if (await tries(u.a, 1, 12, h)) return fail("tries");
    const c = await checked(u.a, str, n, h); if (!c.ok) return fail("year"); const y = { d: str, n, lit: [...str].filter(x => x !== "0").length, born: /^20\d\d-\d\d$/.test(b.born || "") ? b.born : undefined, g: was ? was.g : Math.max(0, Math.min(366, Number(b.guess) | 0)), e: b.e ? 1 : undefined };
    await h.redis([["SET", "w:yr:" + u.a, JSON.stringify(y)], ["HSET", "w:u:" + u.a, "lit", y.lit], ["ZADD", "w:lt", y.lit, u.i], ...(await ball(u, { l: y.lit }, h))]); u.lit = y.lit; return [200, { y, ...(await solved(1, u, now, h)), top: await above(y.lit, h) }];
  }
  if (a === "show") { const y = h.parse((await h.redis([["GET", "w:yr:" + u.a]]))[0]); if (!y) return [400, { error: "year" }]; await h.redis([["SET", "w:ys:" + u.i, JSON.stringify({ ...h.face(u), ...y }), "EX", 200 * 86400]]); return [200, { ok: 1 }]; }
  if (a === "peek") {                                                           // with few people one ball holds several letters, so the word is always whole
    const w = s.words[1], p = Number(b.p) || 0, [keys] = await h.redis([["HKEYS", "w:b"]]), L = (keys || []).map(Number).sort((x, y) => x - y), at = L.indexOf(p); if (at < 0) return [400, { error: "nobody" }]; const m = Math.min(L.length, w.length), l = [...w].map((c, j) => [j, c]).filter(([j]) => j % m === at % m), k = "w:pk:" + u.a;
    const [, all] = await h.redis([["SADD", k, ...l.map(x => x[0])], ["SMEMBERS", k], ["EXPIRE", k, 30 * 86400]]), got = [...new Set((all || []).map(Number))].sort((x, y) => x - y).map(j => [j, w[j]]); return [200, { l, got, len: w.length, ...(got.length === w.length ? await solved(2, u, now, h) : {}) }];
  }
  if (a === "play") { const t = now.toString(36); return [200, { t: t + "." + h.sign(`play|${u.a}|${t}`) }]; }
  if (a === "push") { const n = Math.max(0, Math.min(40, Number(b.n) | 0)), [all] = await h.redis([["INCRBY", "w:cr", n]]); return [200, { cr: Math.min(S.crowd, all), done: all >= S.crowd ? 1 : undefined }]; }
  if (a === "find") {
    if (u["s" + d]) return [200, await solved(d, u, now, h)]; const v = b.v; let ok = false; if (d === 7) { const [cr] = await h.redis([["GET", "w:cr"]]); if (Number(cr) < S.crowd) return [400, { error: "crowd" }]; return [200, await solved(7, u, now, h)]; } if (d < 3) return [400, { error: "action" }];
    if (d === 5) { const [t, sg] = String(b.t || "").split("."), age = now - parseInt(t, 36), n = Number(v) | 0; if (!t || !h.same(h.sign(`play|${u.a}|${t}`), sg || "") || !(age > 24000 && age < 9e5) || n < 0 || n > 260) return [400, { error: "late" }]; await h.redis([["ZADD", "w:ar", "GT", n, u.i]]); if (n < S.score) return [200, { miss: 1, s: n }]; return [200, { s: n, ...(await solved(5, u, now, h)) }]; }
    if (await tries(u.a, d, d === 3 ? 8 : 15, h)) return [400, { error: "tries" }]; if (d === 3) ok = Array.isArray(v) && s.photo.length === 2 && s.photo.every((x, i) => Number(v[i]) === x); if (d === 4) ok = Array.isArray(v) && s.cocoa.length > 2 && v.map(low).join() === s.cocoa.join(); if (d === 6) ok = low(v).trim() === s.words[5]; return ok ? [200, await solved(d, u, now, h)] : [200, { miss: 1 }];
  }
  if (a === "key") {
    if (found(u).length < 7) return [400, { error: "words" }]; const o = (Array.isArray(b.order) ? b.order : []).map(low); if (!u.key) { const [free] = await h.redis([["SET", "w:kt:" + u.a, 1, "NX", "EX", 3]]); if (!free) return [429, { error: "fast" }]; }
    if (o.join() !== s.pass.join()) { const t = s.pass, x = o.slice(); let swap = 0; if (o.length === 7) { const bad = o.map((w, i) => w !== t[i] ? i : -1).filter(i => i >= 0); swap = bad.length === 2 && x[bad[0]] === t[bad[1]] ? 1 : 0; } return [200, { miss: 1, swap: swap || undefined }]; }
    if (!u.key) { const nn = await history(u, h); if (nn !== null && nn < S.nonce) return [400, { error: "young" }]; const ipn = h.sign("ip|" + h.ip).slice(0, 8), late = now >= DRAW; const [first] = await h.redis([["HSETNX", "w:keys", u.i, `${now}|${ipn}`]]); await h.redis([["HSET", "w:u:" + u.a, "key", now], ...(await ball(u, { g: 1 }, h)), ...(first ? h.say({ y: "key", p: Number(u.i), n: u.n, f: u.f, v: Number(u.v) || undefined }) : [])]); u.key = now; await h.publish(now); return [200, { key: now, late: late ? 1 : undefined }]; }
    return [200, { key: Number(u.key) }];
  }
  return [400, { error: "action" }];
}
async function above(lit, h) { const [under, all] = await h.redis([["ZCOUNT", "w:lt", "-inf", "(" + lit], ["ZCARD", "w:lt"]]); return all > 4 ? Math.round(under / all * 100) : undefined; }
async function ball(u, o, h) { const b = h.parse((await h.redis([["HGET", "w:b", u.i]]))[0]); return b ? [["HSET", "w:b", u.i, JSON.stringify({ ...b, ...o })]] : []; }
// the name on top of the tree stays from midnight on
let crowned = 0; async function crown(now, h) { if (crowned || now < NY || !secrets()) return; const [star, top] = await h.redis([["GET", "w:star"], ["ZREVRANGE", "w:tm", 0, 0]]); if (!star && top && top[0]) await h.redis([["SET", "w:star", top[0], "NX"]]); if (star) crowned = 1; }
const leave = u => [["HDEL", "w:keys", u.i], ["ZREM", "w:lt", u.i], ["ZREM", "w:ar", u.i], ["DEL", "w:pk:" + u.a, "w:yr:" + u.a, "w:ys:" + u.i]];
module.exports = { ACTS, PUB, pub, mine, read, act, draw, crown, leave, secrets, seal };
