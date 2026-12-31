// The winter tree (/qday/tree/): one ball for one Starknet wallet, cards with greetings, coins and NFTs, a chat.
// Vercel function on the same Upstash Redis as api/qday.js. Everything lives under the prefix w:  Nothing has to be set up.
//
// The safe with the seven words lives in _safe.js and needs one variable, QDAY_SAFE; without it the rest of the party works.
// Optional variables: STARKNET_RPC_URL, QDAY_SECRET, QDAY_ADMIN (the password of /qday/tree/keeper/, where a name or a line can be hidden).
// No private key and no coin is ever kept here. Whoever gives something signs one transfer in the wallet, straight to the person who gets it;
// this file prepares that transfer and then reads the receipt from the chain.
//
//   GET                              -> what everybody sees: how many people, the chat, the last cards. Cached at the edge for 6 seconds
//   GET  ?balls=1                    -> all balls. Cached for 30 seconds
//   GET  ?card=<id>                  -> one card, for whoever has the link
//   GET  ?map=1                      -> the last stories for the globe: who, to whom, which greeting. The words of a card only when the sender allowed it
//   GET  ?av=<number>                -> the picture somebody uploaded for the ball
//   POST {action:"hello", a}         -> {pass, typed}               what the wallet has to sign: words, not a transaction
//   POST {action:"in", a, pass, sig} -> {me}                        and a cookie for thirty days
//   POST {action:"me"}               -> {me, cards}                 the cards that came
//   POST {action:"join", n, f, m, k, c, l} -> {me, i, n, level}     name, face, greeting, community, country, language; {action:"set", c, l, f, img} changes country, language and face
//   POST {action:"card", ...}        -> {id, to} or {id, calls}     with a gift inside it waits for the transaction
//   POST {action:"paid", id, tx}     -> {ok, to} or {wait:1}
//   POST {action:"token", c} | {action:"nft", c, id}                what is behind an address
//   POST {action:"chat", m} | {action:"report", id} | {action:"seen"} | {action:"forget"} | {action:"out"}
//   POST {action:"admin", key, do: "stats"|"hide"|"ban", ..}
//
// Keys: w:u:<address> a person, w:a number -> address, w:b number -> ball, w:nm names that are taken, w:c counters, w:ch chat, w:pub what everybody sees,
// w:el who can get a card from a stranger, w:card:<id>, w:p:<id> a card that waits for its transaction, w:in:<address> cards that came, w:ev stories for the globe, w:av:<number> an uploaded picture, w:tx used transactions
const crypto = require("crypto");
const { clean } = require("./_clean.js");
const { typed, digest } = require("./_sig.js"), SAFE = require("./_safe.js");
const { tree: TREE, games: GAMES } = require("../qday/config.js").QConfig;

const RURL = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").replace(/\/+$/, "");
const RTOK = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const SECRET = process.env.QDAY_SECRET || process.env.QUEST_SECRET || RTOK, ADMIN = process.env.QDAY_ADMIN || "";
const RPCS = (process.env.STARKNET_RPC_URL || "https://starknet-rpc.publicnode.com,https://starknet.publicnode.com,https://api.cartridge.gg/x/starknet/mainnet").split(",").map(s => s.trim()).filter(Boolean);
const DAY = 86400, P = 2n ** 251n + 17n * 2n ** 192n + 1n;
const SEL = { sig: "0x28420862938116cb3bbdbedee07451ccc54d4e9412dbef71142ad1980a30941", sigOld: "0x213dfe25e2ca309c4d615a09cfc95fdb2fc7dc73fbcad12c450fe93b1f2ff9e", owner: "0x3552df12bdc6089cf963c40c4cf56fbfd4bd14680c244d1c5494c2790f1ea5c", ownerOld: "0x2962ba17806af798afa6eaf4aa8c93a9fb60a3e305045b6eea33435086cae9", uri: "0x226ad7e84c1fe08eb4c525ed93cccadf9517670341304571e66f7c4f95cbe54", uriOld: "0x12a7823b0c6bee58f8c694888f32f862c6584caa8afa0242de046d298ba684d", symbol: "0x216b05c387bab9ac31918a3e61672f4618601f3c598a2f3f2710f37053e1ea4", decimals: "0x4c4fb1ab068f6039d5780c68dd0fa2f8742cceb3426d19667778ca7f3518a9", name: "0x361458367e696363fbcc70777d07ebbd2394e89fd0adcaf147faccd1d294d60", transfer: "0x99cd8bde557814842a3121e8ddfd433a539b8c9f14bf31ebf108d12e6196e9" };
const TAKEN = /stark ?net|stark ?ware|proofy|official|admin|support|moderator|helpdesk|cartridge|braavos|argent|xverse|santa ?claus/i;      // nobody may speak for them

const send = (res, status, body, cache) => { res.setHeader("Cache-Control", cache || "no-store"); res.setHeader("Content-Type", "application/json; charset=utf-8"); res.status(status).json(body); };
async function redis(cmds) {
  if (!cmds.length) return [];
  const r = await fetch(RURL + "/pipeline", { method: "POST", headers: { Authorization: `Bearer ${RTOK}`, "Content-Type": "application/json" }, body: JSON.stringify(cmds.map(c => c.map(String))) });
  if (!r.ok) throw new Error("redis " + r.status);
  return (await r.json()).map(x => { if (x && x.error) throw new Error(x.error); return x ? x.result : null; });
}
const parse = j => { try { return JSON.parse(j); } catch { return null; } }, obj = a => { const o = {}; for (let i = 0; i < (a || []).length; i += 2) o[a[i]] = a[i + 1]; return o; };
const sign = s => crypto.createHmac("sha256", SECRET).update("tree|" + s).digest("hex").slice(0, 40), newId = n => crypto.randomBytes(n).toString("base64url"), dayOf = t => new Date(t).toISOString().slice(0, 10);
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const hex = v => { try { const s = String(v).trim(); if (!/^0x[0-9a-fA-F]{1,64}$/.test(s)) return null; const n = BigInt(s); return n > 1000n && n < P ? "0x" + n.toString(16) : null; } catch { return null; } };
const big = v => { try { const s = String(v).trim(); return /^(0x[0-9a-fA-F]{1,64}|\d{1,78})$/.test(s) ? BigInt(s) : null; } catch { return null; } };
const ipOf = req => String(req.headers["x-forwarded-for"] || req.headers["x-real-ip"] || "?").split(",")[0].trim().slice(0, 64);

/* ---------------------------------------------------------------- who is it */
const cookies = req => Object.fromEntries(String(req.headers.cookie || "").split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf("="); try { return [c.slice(0, i), decodeURIComponent(c.slice(i + 1))]; } catch { return ["", ""]; } }));
const secure = req => !/^(localhost|127\.)/.test(String(req.headers.host || ""));
const cookie = (req, v, age) => `wt=${encodeURIComponent(v)}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure(req) ? "; Secure" : ""}`;
const session = (a, now) => { const core = `${a}.${(now + 30 * DAY * 1000).toString(36)}`; return core + "." + sign("s|" + core); };
function who(req, now) { const m = /^(0x[0-9a-f]{1,64})\.([a-z0-9]+)\.([0-9a-f]{40})$/.exec(cookies(req).wt || ""); return m && same(sign(`s|${m[1]}.${m[2]}`), m[3]) && parseInt(m[2], 36) > now ? m[1] : null; }
const passFor = (a, now) => { const t = Math.floor(now / 1000).toString(16).padStart(9, "0"); return "0x1" + t + sign(`p|${a}|${t}`); };                    // the number carries its own time and seal, so nothing has to be kept
const passOk = (a, p, now) => { const m = /^0x1([0-9a-f]{9})([0-9a-f]{40})$/.exec(String(p || "")); return !!m && same(sign(`p|${a}|${m[1]}`), m[2]) && Math.abs(now / 1000 - parseInt(m[1], 16)) < 900; };
const land = v => /^[A-Z]{2}$/.test(v || "") ? v : "", tongue = v => /^(en|uk|tr|es)$/.test(v || "") ? v : "en", from = req => land(String(req.headers["x-vercel-ip-country"] || "").toUpperCase());
const face = u => ({ i: Number(u.i), n: u.n, f: u.f, c: u.c || undefined, v: Number(u.v) || undefined }), show = u => ({ a: u.a, i: Number(u.i) || 0, n: u.n, f: u.f, m: u.m, k: u.k || undefined, c: u.c || undefined, l: u.l || undefined, v: Number(u.v) || undefined, sent: Number(u.sent) || 0, got: Number(u.got) || 0, seen: Number(u.seen) || 0, key: Number(u.key) || undefined });
async function load(a) { const u = obj((await redis([["HGETALL", "w:u:" + a]]))[0]); return Object.assign(u, { a }); }

// a face from a photo: a small square that the page has already cut. Only real JPEG, PNG or WebP, never bigger than 16 KB
function photo(d) { const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]{40,22000})$/.exec(String(d || "")); if (!m) return null; const b = Buffer.from(m[2], "base64"), k = b[0] === 0xff && b[1] === 0xd8 ? "jpeg" : b.slice(1, 4).toString("latin1") === "PNG" ? "png" : b.slice(0, 4).toString("latin1") === "RIFF" && b.slice(8, 12).toString("latin1") === "WEBP" ? "webp" : ""; return k && b.length < 16500 ? k + "|" + m[2] : null; }

/* ---------------------------------------------------------------- what everybody sees */
const levelOf = n => TREE.levels.filter(v => n >= v).length;
let pubAt = 0;
async function publish(now) {
  pubAt = now; await SAFE.crown(now, H); const [c, ch, last, ...sf] = await redis([["HMGET", "w:c", "people", "cards", "gifts"], ["LRANGE", "w:ch", 0, 49], ["LRANGE", "w:last", 0, 11], ...SAFE.PUB]);
  const pub = { t: now, n: Number(c[0]) || 0, cards: Number(c[1]) || 0, gifts: Number(c[2]) || 0, chat: (ch || []).map(parse).filter(Boolean).reverse(), last: (last || []).map(parse).filter(Boolean), sf: SAFE.pub(sf, now, H) };
  await redis([["SET", "w:pub", JSON.stringify(pub)]]); return pub;
}
const say = o => [["LPUSH", "w:ch", JSON.stringify(Object.assign({ i: newId(6), t: Date.now() }, o))], ["LTRIM", "w:ch", 0, 79]];

const story = o => [["LPUSH", "w:ev", JSON.stringify(Object.assign({ at: Date.now() }, o))], ["LTRIM", "w:ev", 0, 89]];

/* ---------------------------------------------------------------- the chain. ask() -> {r} an answer, {e} the chain says no, {} nobody answered */
const why = d => { const m = JSON.stringify(d || "").match(/[a-z]+[a-z0-9]*[\/-][a-z0-9-]+[a-z]/g); return m ? [...new Set(m)].slice(-3).join(" ").slice(0, 120) : ""; };          // the contract's own word for it, such as session/expired
async function ask(method, params) {
  let no = {};
  for (const url of RPCS) try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 7000), r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: ctl.signal }).finally(() => clearTimeout(t)), j = await r.json();
    if (j.result !== undefined) return { r: j.result }; if (j.error && [20, 21, 29, 40].includes(j.error.code)) { no = { e: j.error.code, m: why(j.error.data) }; if (j.error.code !== 29) return no; }
  } catch {}
  return no;
}
const view = (c, sel, data) => ask("starknet_call", { request: { contract_address: c, entry_point_selector: sel, calldata: data || [] }, block_id: "latest" });
async function either(c, a, b, data) { const x = await view(c, a, data); if (x.r) return { ...x, fresh: 1 }; if (x.e === 20) return x; const y = await view(c, b, data); return y.e === 21 ? x : y; }
async function signedBy(a, pass, sig, rev) {
  const list = Array.isArray(sig) ? sig : sig && sig.r != null ? [sig.r, sig.s] : []; if (!list.length || list.length > 800) return "sig"; const s = list.map(big); if (s.some(x => x === null)) return "sig";
  const x = await either(a, SEL.sig, SEL.sigOld, [digest(a, pass, rev), "0x" + s.length.toString(16), ...s.map(v => "0x" + v.toString(16))]); if (x.r) { const v = big((x.r || [])[0] || "0"); return v === 0x56414c4944n || v === 1n ? "" : "sig"; }
  if (x.e && x.e !== 20) console.warn("tree: a wallet refused its own signature, form", rev, "felts", s.length, "error", x.e, x.m || "");
  return x.e === 20 ? "sleeping" : x.e ? "sig" : "chain";                          // sleeping: a wallet that has never sent anything has no contract yet
}
// what a finished transaction moved from one person: {"contract|to|number": 1} for NFTs and {"contract|to": amount} for coins; null while it is not there, false when it failed
async function moved(tx, from) {
  const { r } = await ask("starknet_getTransactionReceipt", { transaction_hash: tx }); if (!r) return null; if (r.execution_status && r.execution_status !== "SUCCEEDED") return false; if (r.finality_status && !/ACCEPTED/.test(r.finality_status)) return null;
  const out = {}; for (const e of r.events || []) { if (!e.keys || !e.keys[0] || BigInt(e.keys[0]) !== BigInt(SEL.transfer)) continue; const v = [...e.keys.slice(1), ...e.data]; if (v.length < 4 || hex(v[0]) !== from) continue; const c = hex(e.from_address), n = BigInt(v[2]) + (BigInt(v[3]) << 128n), k = c + "|" + hex(v[1]); out[k] = (out[k] || 0n) + n; out[k + "|" + n] = 1; }
  return out;
}
const units = (v, dec) => { const m = /^(\d{1,9})(?:[.,](\d{1,18}))?$/.exec(String(v || "").trim()); if (!m) return 0n; const f = (m[2] || "").slice(0, dec); return BigInt(m[1]) * 10n ** BigInt(dec) + (dec ? BigInt((f || "0").padEnd(dec, "0")) : 0n); };
const human = (n, dec) => { const s = n.toString().padStart(dec + 1, "0"), f = dec ? s.slice(-dec).replace(/0+$/, "") : ""; return (dec ? s.slice(0, -dec) : s) + (f ? "." + f : ""); };
const u256 = n => ["0x" + (n & ((1n << 128n) - 1n)).toString(16), "0x" + (n >> 128n).toString(16)];
// a text from the chain: one felt, an array of felts, or a ByteArray
function text(r) {
  const a = (r || []).map(x => big(x) || 0n), w = (v, len) => { let h = v.toString(16); if (h.length % 2) h = "0" + h; if (len != null) h = h.padStart(len * 2, "0"); return v || len ? Buffer.from(h, "hex").toString("latin1") : ""; }; if (!a.length) return ""; if (a.length === 1) return Buffer.from(w(a[0]), "latin1").toString("utf8"); const n = Number(a[0]);
  let s = ""; if (n + 3 === a.length && Number(a[a.length - 1]) < 31) { for (let i = 0; i < n; i++) s += w(a[1 + i], 31); s += Number(a[n + 2]) ? w(a[n + 1], Number(a[n + 2])) : ""; } else for (const v of a.slice(1, 1 + n)) s += w(v); return Buffer.from(s, "latin1").toString("utf8").replace(/\0/g, "");
}
const word = (s, max) => String(s || "").replace(/[^\p{L}\p{N} .#'&+_-]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
async function token(c) {
  const k = TREE.tokens.find(t => hex(t.a) === c); if (k) return { c, s: k.s, d: k.d, known: 1 }; const [was] = await redis([["GET", "w:tk:" + c]]); if (was) return parse(was);
  const [s, d] = await Promise.all([view(c, SEL.symbol), view(c, SEL.decimals)]); if (!s.r || !d.r) return null; const dec = Number(big(d.r[0]) ?? 99n), t = { c, s: word(text(s.r), 12).replace(/\s/g, "") || "TOKEN", d: dec }; if (!(dec >= 0 && dec <= 30)) return null; if (TREE.tokens.some(x => x.s.toLowerCase() === t.s.toLowerCase())) t.s = "?" + t.s;      // a stranger with a famous name
  await redis([["SET", "w:tk:" + c, JSON.stringify(t), "EX", 30 * DAY]]); return t;
}
const web = u => { const s = String(u || "").trim(); if (/^ipfs:\/\//.test(s)) return "https://ipfs.io/ipfs/" + s.slice(7).replace(/^ipfs\//, ""); if (/^ar:\/\//.test(s)) return "https://arweave.net/" + s.slice(5); try { const x = new URL(s); return x.protocol === "https:" && !x.port && !x.username && /[a-z]$/i.test(x.hostname) && x.hostname.includes(".") && !/(^|\.)(local|internal|localhost|home|lan)$/i.test(x.hostname) ? x.href : ""; } catch { return ""; } };
async function nft(c, id) {                                                       // the owner, the name and the picture; without a picture the card draws a frame of its own
  const key = `w:nf:${c}:${id}`, q = u256(id), [own, was] = await Promise.all([either(c, SEL.owner, SEL.ownerOld, q), redis([["GET", key]]).then(r => parse(r[0]))]); if (!own.r) return null; const owner = hex((own.r || [])[0]), t = { c, id: id.toString(), old: own.fresh ? undefined : 1 };
  if (was) return { ...was, owner }; const [uri, nm] = await Promise.all([either(c, SEL.uri, SEL.uriOld, q), view(c, SEL.name)]); t.col = word(text(nm.r), 40); let j = null, u = text(uri.r);
  try {
    if (/^data:application\/json/.test(u)) { const i = u.indexOf(","); j = JSON.parse(/;base64/.test(u.slice(0, i)) ? Buffer.from(u.slice(i + 1), "base64").toString("utf8") : /%7B|%22/i.test(u.slice(i, i + 40)) ? decodeURIComponent(u.slice(i + 1)) : u.slice(i + 1)); }
    else if (web(u)) { const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 5000), r = await fetch(web(u), { signal: ctl.signal, redirect: "error", headers: { Accept: "application/json" } }).finally(() => clearTimeout(tm)); if (r.ok && Number(r.headers.get("content-length") || 0) < 3e5) { const s = await r.text(); if (s.length < 3e5) j = JSON.parse(s); } }
  } catch {}
  if (j) { t.name = word(j.name, 60); const im = String(j.image || j.image_url || j.image_data || ""); t.img = /^data:image\/(svg\+xml|png|jpeg|gif|webp)[;,]/.test(im) ? im.length < 14e4 ? im : "" : /^<svg/i.test(im) && im.length < 1e5 ? "data:image/svg+xml;base64," + Buffer.from(im).toString("base64") : web(im); }
  t.name = t.name || `${t.col || "NFT"} #${t.id.length > 12 ? t.id.slice(0, 6) + "…" : t.id}`; await redis([["SET", key, JSON.stringify(t), "EX", 3 * DAY]]); return { ...t, owner };
}

const H = { redis, parse, obj, face, say, story, load, sign, same, ask, publish }, DRAW = Date.parse(TREE.safe.draw);

/* ---------------------------------------------------------------- how often */
let minute = 0; const calls = new Map();
async function limited(req) { const ip = ipOf(req), m = Math.floor(Date.now() / 60000); if (m !== minute) { minute = m; calls.clear(); } const here = (calls.get(ip) || 0) + 1; calls.set(ip, here); if (here <= 30) return false; const key = `w:rl:${ip}:${m}`, [n] = await redis([["INCR", key], ["EXPIRE", key, 120]]); return n > 90; }

/* ---------------------------------------------------------------- a card goes out */
async function deliver(c, u, now) {
  const by = { ...face(u) }, pub = { id: c.id, by, to: c.to.map(r => r.n ? face(r) : { n: c.name || undefined }), name: c.name, m: c.m, skin: c.skin, tune: c.tune, fx: c.fx, occ: c.occ, g: c.g, tx: c.tx, at: now, l: c.l };
  const mates = c.to.filter(r => r.i), gift = c.g ? c.g.k === "nft" ? { nft: c.g.name } : { v: c.g.v, s: c.g.s } : {};
  await redis([["SET", "w:card:" + c.id, JSON.stringify(pub), "EX", 120 * DAY], ["HINCRBY", "w:c", "cards", Math.max(1, c.to.length)], ["HINCRBY", "w:u:" + u.a, "sent", Math.max(1, c.to.length)], ...(c.g ? [["HINCRBY", "w:c", "gifts", c.to.length], ["HSET", "w:u:" + u.a, "star", 1], ["HINCRBY", "w:u:" + u.a, "gv", 1]] : []),
    ...mates.flatMap(r => [["LPUSH", "w:in:" + r.a, c.id], ["LTRIM", "w:in:" + r.a, 0, 39], ["HINCRBY", "w:u:" + r.a, "got", 1], ...(c.g ? [["HSET", "w:u:" + r.a, "gd", dayOf(now)]] : [])]), ...(mates.length ? story({ y: "card", by, to: mates.slice(0, 6).map(face), more: mates.length > 6 ? mates.length - 6 : undefined, occ: c.occ, m: c.pub && c.m || undefined, g: c.g ? gift : undefined }) : []), ...(mates.length ? say({ y: "card", p: by.i, n: by.n, f: by.f, v: by.v, to: mates.slice(0, 5).map(face), more: mates.length > 5 ? mates.length - 5 : undefined, g: c.g ? gift : undefined }) : [])]);
  if (c.g) { const [b] = await redis([["HGET", "w:b", u.i]]), o = parse(b); if (o && !o.s) await redis([["HSET", "w:b", u.i, JSON.stringify({ ...o, s: 1 })]]); } await publish(now); return pub;
}

module.exports = async function tree(req, res) {
  const now = Date.now(), q = new URL(req.url, "http://x").searchParams;
  try {
    if (!RURL || !RTOK) return send(res, 503, { error: "not_configured" });
    if (req.method === "GET") {
      if (q.get("card")) { const id = q.get("card"), c = /^[\w-]{12}$/.test(id) ? parse((await redis([["GET", "w:card:" + id]]))[0]) : null; return c ? send(res, 200, { card: c }, "public, max-age=0, s-maxage=60") : send(res, 404, { error: "no_card" }); }
      if (q.get("balls")) { const [a] = await redis([["HGETALL", "w:b"]]); return send(res, 200, { balls: Object.values(obj(a)).map(parse).filter(Boolean).sort((x, y) => x.i - y.i) }, "public, max-age=0, s-maxage=30, stale-while-revalidate=120"); }
      if (q.get("av")) { const i = q.get("av"), x = /^\d{1,7}$/.test(i) ? (await redis([["GET", "w:av:" + i]]))[0] : null, m = /^(jpeg|png|webp)\|(.+)$/.exec(x || ""); if (!m) return send(res, 404, { error: "no" }, "public, max-age=0, s-maxage=60"); res.setHeader("Content-Type", "image/" + m[1]); res.setHeader("X-Content-Type-Options", "nosniff"); res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox"); res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400"); res.statusCode = 200; return res.end(Buffer.from(m[2], "base64")); }
      if (q.get("map")) { const [a] = await redis([["LRANGE", "w:ev", 0, 89]]); return send(res, 200, { ev: (a || []).map(parse).filter(Boolean) }, "public, max-age=0, s-maxage=20, stale-while-revalidate=120"); }
      if (q.get("live") || q.get("top") || q.get("year")) { const [st, body, cache] = await SAFE.read(q, now, H); return send(res, st, body, cache); }
      let pub = parse((await redis([["GET", "w:pub"]]))[0]) || await publish(now); if (now > DRAW && pub.sf && !pub.sf.off && !pub.sf.win && await SAFE.draw(now, H).catch(() => 0)) pub = await publish(now); return send(res, 200, pub, "public, max-age=0, s-maxage=6, stale-while-revalidate=30");
    }
    if (req.method !== "POST") return send(res, 405, { error: "method" }); if (!/json/.test(String(req.headers["content-type"] || ""))) return send(res, 400, { error: "json" });      // a form on somebody else's page cannot send this
    const b = typeof req.body === "string" ? (parse(req.body) || {}) : (req.body || {}), act = b.action, live = TREE.on && now >= Date.parse(TREE.start) && now < Date.parse(TREE.end); if (await limited(req)) return send(res, 429, { error: "slow_down" });
    if (act === "admin") return admin(req, res, b, now); if (act === "out") { res.setHeader("Set-Cookie", cookie(req, "", 0)); return send(res, 200, {}); }

    if (act === "hello") { const a = hex(b.a); if (!a) return send(res, 400, { error: "addr" }); const pass = passFor(a, now); return send(res, 200, { pass, typed: typed(pass, b.rev === 1 ? 1 : 0) }); }
    if (act === "in") {
      const a = hex(b.a); if (!a || !passOk(a, b.pass, now)) return send(res, 400, { error: "late" }); const lk = "w:li:" + ipOf(req), [n] = await redis([["INCR", lk], ["EXPIRE", lk, 3600]]); if (n > 40) return send(res, 429, { error: "slow_down" });
      const no = await signedBy(a, b.pass, b.sig, b.rev === 1 ? 1 : 0); if (no) return send(res, no === "chain" ? 502 : 401, { error: no }); const u = await load(a); if (u.ban) return send(res, 401, { error: "ban" }); res.setHeader("Set-Cookie", cookie(req, session(a, now), 30 * DAY)); return send(res, 200, { me: show(u), cc: from(req) || undefined });
    }
    const a = who(req, now), u = a ? await load(a) : null; if (!u || u.ban) return send(res, 401, { error: u ? "ban" : "who" }); const key = "w:u:" + a, day = dayOf(now);

    if (act === "me") { const [ids] = await redis([["LRANGE", "w:in:" + a, 0, 29]]), cards = (ids || []).length ? (await redis([["MGET", ...ids.map(i => "w:card:" + i)]]))[0].map(parse).filter(Boolean) : []; return send(res, 200, { me: show(u), cards, cc: from(req) || undefined, sf: u.i ? SAFE.mine(u, now) : undefined }); }
    if (act === "seen") { await redis([["HSET", key, "seen", now]]); return send(res, 200, {}); }
    if (act === "forget") {                                                      // the ball, the name and the words go. The number stays, so that nobody hangs a hundred balls from one wallet
      if (u.i) { await redis([["HDEL", "w:b", u.i], ["HDEL", "w:a", u.i], ["SREM", "w:el", a], ["HDEL", "w:nm", String(u.n).toLowerCase()], ["DEL", "w:in:" + a, key, "w:av:" + u.i], ...SAFE.leave(u), ...(u.n ? [["HINCRBY", "w:c", "people", -1]] : [])]); const [ch, la, ev] = await redis([["LRANGE", "w:ch", 0, 79], ["LRANGE", "w:last", 0, 11], ["LRANGE", "w:ev", 0, 89]]), of = x => { const o = parse(x); return o && (o.i === Number(u.i) || o.by === Number(u.i) || (o.to || []).some(r => r.i === Number(u.i))); }, mine = [...(ch || []).filter(x => { const o = parse(x); return o && (o.p === Number(u.i) || of(x)); }).map(x => ["LREM", "w:ch", 0, x]), ...(la || []).filter(of).map(x => ["LREM", "w:last", 0, x]), ...(ev || []).filter(x => { const o = parse(x); return o && (o.by && o.by.i === Number(u.i) || of(x)); }).map(x => ["LREM", "w:ev", 0, x])]; if (mine.length) await redis(mine); await publish(now); }
      res.setHeader("Set-Cookie", cookie(req, "", 0)); return send(res, 200, {});
    }
    if (act === "token") { const c = hex(b.c), t = c ? await token(c) : null; return t ? send(res, 200, { t }) : send(res, 400, { error: "token" }); }
    if (act === "nft") { const c = hex(b.c), id = big(b.id); if (!c || id === null) return send(res, 400, { error: "nft" }); const t = await nft(c, id); if (!t) return send(res, 400, { error: "nft" }); const mine = t.owner === a; delete t.owner; return send(res, 200, { nft: t, mine }); }
    if (act === "paid") {
      const tx = hex(b.tx), id = String(b.id || ""); if (!tx || !/^[\w-]{12}$/.test(id)) return send(res, 400, { error: "tx" }); const c = parse((await redis([["GET", "w:p:" + id]]))[0]); if (!c || c.by !== a) return send(res, 404, { error: "late" }); const m = await moved(tx, a); if (m === null) return send(res, 200, { wait: 1 });
      if (!m || !c.to.every(r => c.g.k === "nft" ? m[`${c.g.c}|${r.a}|${c.g.id}`] : (m[`${c.g.c}|${r.a}`] || 0n) >= BigInt(c.raw))) return send(res, 400, { error: "not_it" }); const [fresh] = await redis([["SADD", "w:tx", tx]]); if (!fresh) return send(res, 400, { error: "used" });
      await redis([["DEL", "w:p:" + id]]); const pub = await deliver({ ...c, id, tx }, u, now); return send(res, 200, { ok: 1, card: pub });
    }
    if (act === "set") {
      if (!u.i) return send(res, 401, { error: "join" }); const c = b.c === undefined ? u.c || "" : land(b.c), l = b.l === undefined ? u.l || "en" : tongue(b.l), f = TREE.faces.includes(b.f) ? b.f : u.f, im = b.img ? photo(b.img) : null; if (b.img && !im) return send(res, 400, { error: "photo" }); if (im && u.noav) return send(res, 400, { error: "mute" }); if (im) { const ck = `w:ac:${a}:${day}`, [n] = await redis([["INCR", ck], ["EXPIRE", ck, 2 * DAY]]); if (n > 8) return send(res, 429, { error: "slow_down" }); }
      const v = im ? Math.floor(now / 1000) : b.f !== undefined ? 0 : Number(u.v) || 0, o = parse((await redis([["HGET", "w:b", u.i]]))[0]); await redis([["HSET", key, "c", c, "l", l, "f", f, "v", v], ...(im ? [["SET", "w:av:" + u.i, im]] : v ? [] : [["DEL", "w:av:" + u.i]]), ...(o ? [["HSET", "w:b", u.i, JSON.stringify({ ...o, f, c: c || undefined, v: v || undefined })]] : [])]); return send(res, 200, { me: show({ ...u, c, l, f, v }) });
    }
    if (!live) return send(res, 400, { error: now < Date.parse(TREE.start) ? "soon" : "over" });

    if (act === "join") {
      if (u.i) return send(res, 400, { error: "one" }); const n = clean(b.n, { min: 2, max: 18 }), m = clean(b.m || "Happy New Year!", { max: TREE.words }); if (!n.ok) return send(res, 400, { error: n.why === "short" || n.why === "long" ? "name" : n.why }); if (TAKEN.test(n.text)) return send(res, 400, { error: "taken" }); if (!m.ok) return send(res, 400, { error: m.why });
      const f = TREE.faces.includes(b.f) ? b.f : TREE.faces[0], c = land(b.c), l = tongue(b.l), im = b.img ? photo(b.img) : null, v = im ? Math.floor(now / 1000) : 0; if (b.img && !im) return send(res, 400, { error: "photo" }); let k = String(b.k || "").trim().replace(/^@/, ""); if (!GAMES.some(g => g.slug === k)) k = /^\w{2,15}$/.test(k) && clean(k).ok ? "@" + k : "";
      const [free, ip] = await redis([["HSETNX", "w:nm", n.text.toLowerCase(), a], ["INCR", "w:ji:" + ipOf(req)], ["EXPIRE", "w:ji:" + ipOf(req), DAY]]); if (!free) return send(res, 400, { error: "taken" }); if (ip > 12) { await redis([["HDEL", "w:nm", n.text.toLowerCase()]]); return send(res, 429, { error: "slow_down" }); }
      const [i] = await redis([["HINCRBY", "w:c", "no", 1]]), [first] = await redis([["HSETNX", key, "i", i]]); if (!first) { await redis([["HDEL", "w:nm", n.text.toLowerCase()]]); return send(res, 400, { error: "one" }); }
      const ball = { i, n: n.text, f, m: m.text, k: k || undefined, c: c || undefined, v: v || undefined, t: now }, j = JSON.stringify(ball), [, , , cnt] = await redis([["HSET", key, "n", n.text, "f", f, "m", m.text, "k", k, "c", c, "l", l, "v", v, "t", now], ["HSET", "w:b", i, j], ["HSET", "w:a", i, a], ["HINCRBY", "w:c", "people", 1], ["SADD", "w:el", a], ["LPUSH", "w:last", j], ["LTRIM", "w:last", 0, 11]]), up = TREE.levels.indexOf(cnt);
      await redis([...(im ? [["SET", "w:av:" + i, im]] : []), ...story({ y: "ball", by: { i, n: n.text, f, c: c || undefined, v: v || undefined }, m: m.text }), ...say({ y: "ball", p: i, n: n.text, f, v: v || undefined, m: m.text }), ...(up >= 0 ? say({ y: "level", v: up + 1 }) : [])]); await publish(now); return send(res, 200, { me: show({ ...u, i, n: n.text, f, m: m.text, k, c, l, v }), i, n: cnt, level: up >= 0 ? up + 1 : undefined });
    }
    if (!u.i) return send(res, 401, { error: "join" });
    if (SAFE.ACTS.includes(act)) { const [st, body] = await SAFE.act(act, b, u, now, { ...H, ip: ipOf(req) }); return send(res, st, body); }
    if (act === "card") {
      const pick = (v, list) => list.includes(v) ? v : list[0], m = String(b.m || "").trim() ? clean(b.m, { min: 1, max: TREE.card }) : { ok: 1, text: "" }; if (!m.ok) return send(res, 400, { error: m.why }); const nm = String(b.name || "").trim() ? clean(b.name, { min: 1, max: 24 }) : { ok: 1, text: "" }; if (!nm.ok) return send(res, 400, { error: nm.why });
      const g = b.gift && typeof b.gift === "object" ? b.gift : null, raw = String(b.to == null ? "" : b.to).trim(); let to = [];
      if (raw === "link") { if (g) return send(res, 400, { error: "link_gift" }); }
      else if (raw === "random") {
        const n = g && g.k === "nft" ? 1 : pick(Number(b.count), TREE.many), [ids] = await redis([["SRANDMEMBER", "w:el", 90]]), pool = (ids || []).filter(x => x !== a); if (!pool.length) return send(res, 400, { error: "nobody" });
        const rows = (await redis(pool.map(x => ["HMGET", "w:u:" + x, "i", "n", "f", "gd", "ban", "c", "v"]))).map((r, i) => ({ a: pool[i], i: Number(r[0]), n: r[1], f: r[2], gd: r[3], ban: r[4], c: r[5] || undefined, v: Number(r[6]) || undefined })).filter(r => r.i && r.n && !r.ban); to = (g ? [...rows.filter(r => r.gd !== day), ...rows.filter(r => r.gd === day)] : rows).slice(0, n);      // coins go first to whoever got none today
        if (!to.length) return send(res, 400, { error: "nobody" });
      } else if (/^\d{1,7}$/.test(raw)) { const [x] = await redis([["HGET", "w:a", raw]]), r = x ? await load(x) : null; if (!r || !r.n || r.ban) return send(res, 400, { error: "nobody" }); if (x === a) return send(res, 400, { error: "self" }); to = [{ a: x, ...face(r) }]; }
      else { const x = hex(raw); if (!x || TREE.tokens.some(t => hex(t.a) === x)) return send(res, 400, { error: "addr" }); if (x === a) return send(res, 400, { error: "self" }); const r = await load(x); to = [r.n && !r.ban ? { a: x, ...face(r) } : { a: x }]; }
      to = to.map(r => ({ a: r.a, i: r.i, n: r.n, f: r.f, c: r.c, v: r.v })); const id = newId(9), c = { id, by: a, to, name: nm.text || undefined, m: m.text, skin: pick(b.skin, TREE.skins), tune: pick(b.tune, TREE.tunes), fx: pick(b.fx, TREE.fx), occ: pick(b.occ, TREE.occ), l: tongue(b.l), pub: b.pub ? 1 : undefined };
      const [mark] = await redis([["SET", "w:cs:" + a, 1, "NX", "EX", 3]]); if (!mark) return send(res, 429, { error: "fast" });
      if (!g) {
        if (u.mute) return send(res, 400, { error: "mute" }); const dk = `w:fd:${a}:${day}`, [n] = await redis([["HINCRBY", dk, "all", Math.max(1, to.length)], ["EXPIRE", dk, 2 * DAY]]); if (n > TREE.free.day) return send(res, 400, { error: "many" }); if (to.length === 1 && to[0].i) { const [s] = await redis([["HINCRBY", dk, to[0].i, 1]]); if (s > TREE.free.same) return send(res, 400, { error: "many_same" }); }
        const pub = await deliver(c, u, now); return send(res, 200, { ok: 1, card: pub });
      }
      let calls;
      if (g.k === "nft") {
        const x = hex(g.c), n = big(g.id); if (!x || n === null || to.length !== 1) return send(res, 400, { error: "nft" }); const t = await nft(x, n); if (!t) return send(res, 400, { error: "nft" }); if (t.owner !== a) return send(res, 400, { error: "not_yours" });
        c.g = { k: "nft", c: x, id: n.toString(), name: t.name, col: t.col, img: t.img || undefined }; calls = [{ contract_address: x, entry_point: t.old ? "transferFrom" : "transfer_from", calldata: [a, to[0].a, ...u256(n)] }];
      } else {
        const x = g.c ? hex(g.c) : hex((TREE.tokens.find(t => t.s === g.s) || {}).a), t = x ? await token(x) : null; if (!t) return send(res, 400, { error: "token" }); const v = units(g.v, t.d); if (v <= 0n || v >= 1n << 128n) return send(res, 400, { error: "amount" });
        c.raw = v.toString(); c.g = { k: "coin", c: x, s: t.s, v: human(v, t.d), odd: t.known ? undefined : 1 }; calls = to.map(r => ({ contract_address: x, entry_point: "transfer", calldata: [r.a, ...u256(v)] }));
      }
      await redis([["SET", "w:p:" + id, JSON.stringify(c), "EX", 5400]]); return send(res, 200, { id, calls, to: to.map(r => r.n ? face(r) : { a: r.a }), g: c.g });
    }
    if (act === "chat") {
      const m = clean(b.m, { chat: true, max: TREE.chat }); if (!m.ok) return send(res, 400, { error: m.why }); if (u.mute) return send(res, 400, { error: "mute" }); const [ok] = await redis([["SET", "w:ct:" + a, 1, "NX", "EX", 6]]); if (!ok) return send(res, 429, { error: "fast" }); if (u.lm === m.text) return send(res, 400, { error: "same" });
      await redis([["HSET", key, "lm", m.text], ...say({ p: Number(u.i), n: u.n, f: u.f, v: Number(u.v) || undefined, m: m.text, s: u.star ? 1 : undefined })]); return send(res, 200, { chat: (await publish(now)).chat });
    }
    if (act === "report" && b.p) {                                               // three people against a picture: the picture goes, the ball stays
      const p = Number(b.p) || 0, rk = "w:rp:a" + p, [x] = await redis([["HGET", "w:a", p]]); if (!x || x === a) return send(res, 200, {}); const [, n] = await redis([["SADD", rk, a], ["SCARD", rk], ["EXPIRE", rk, 30 * DAY]]); if (n >= 3) { const o = parse((await redis([["HGET", "w:b", p]]))[0]); await redis([["DEL", "w:av:" + p], ["HSET", "w:u:" + x, "v", 0, "noav", 1], ...(o ? [["HSET", "w:b", p, JSON.stringify({ ...o, v: undefined })]] : [])]); await publish(now); } return send(res, 200, { ok: 1 });
    }
    if (act === "report") {                                                      // a line of the chat, or a card that came
      const id = String(b.id || "").slice(0, 16), card = /^[\w-]{12}$/.test(id) ? parse((await redis([["GET", "w:card:" + id]]))[0]) : null, rk = "w:rp:" + (card ? "u" + card.by.i : id); if (card) { if (!(await redis([["LREM", "w:in:" + a, 0, id]]))[0]) return send(res, 200, {}); }
      const [, n] = await redis([["SADD", rk, a], ["SCARD", rk], ["EXPIRE", rk, 10 * DAY]]); if (n < 3) return send(res, 200, { ok: 1 });
      if (card) { const [x] = await redis([["HGET", "w:a", card.by.i]]); if (x) await redis([["HSET", "w:u:" + x, "mute", 1]]); } else { const [ch] = await redis([["LRANGE", "w:ch", 0, 79]]), raw = (ch || []).find(x => { const o = parse(x); return o && o.i === id && !o.y; }); if (raw) { await redis([["LREM", "w:ch", 0, raw]]); await publish(now); } } return send(res, 200, { ok: 1 });
    }
    return send(res, 400, { error: "action" });
  } catch (e) { console.error("tree", e); return send(res, 500, { error: "server" }); }
};

/* ---------------------------------------------------------------- the owner */
async function admin(req, res, b, now) {
  const k = "w:at:" + ipOf(req), [tries] = await redis([["INCR", k], ["EXPIRE", k, 600]]); if (tries > 40 || !ADMIN || !same(b.key || "", ADMIN)) return send(res, 404, { error: "not_found" }); await redis([["DEL", k]]);
  if (b.do === "hide" || b.do === "ban") {                                        // a line by its id, or a person by the number of the ball
    const p = Number(b.p) || 0, [ch, ball, la, x] = await redis([["LRANGE", "w:ch", 0, 79], ["HGET", "w:b", p], ["LRANGE", "w:last", 0, 11], ["HGET", "w:a", p]]), cut = (ch || []).filter(r => { const o = parse(r); return o && (b.id ? o.i === b.id : p && (o.p === p || o.i === p)); });
    await redis([...cut.map(r => ["LREM", "w:ch", 0, r]), ...(ball && !b.id ? [["HDEL", "w:b", p], ["HINCRBY", "w:c", "people", -1], ["SREM", "w:el", x], ["DEL", "w:av:" + p], ...(x ? SAFE.leave({ i: p, a: x }) : []), ...(la || []).filter(r => (parse(r) || {}).i === p).map(r => ["LREM", "w:last", 0, r])] : []), ...(b.do === "ban" && x ? [["HSET", "w:u:" + x, "ban", 1]] : [])]); await publish(now); return send(res, 200, { chat: cut.length, ball: ball && !b.id ? 1 : 0 });
  }
  const [c, balls, keys, win] = await redis([["HGETALL", "w:c"], ["HGETALL", "w:b"], ["HGETALL", "w:keys"], ["GET", "w:win"]]), pub = await publish(now), s = SAFE.secrets(); return send(res, 200, { safe: s ? { on: 1, prize: s.prize, words: s.words, seal: SAFE.seal(s), found: pub.sf.c, shakes: pub.sf.cr, keys: Object.entries(obj(keys)).map(([i, v]) => ({ i: Number(i), t: Number(v.split("|")[0]), from: v.split("|")[1] })), win: parse(win) || undefined } : { on: 0 }, c: obj(c), balls: Object.values(obj(balls)).map(parse).filter(Boolean).sort((x, y) => y.i - x.i).slice(0, 300), chat: pub.chat });
}
