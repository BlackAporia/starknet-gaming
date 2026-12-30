/* The winter tree: every Starknet wallet behind one door.
 * Installed wallets are found by the official discovery of the ecosystem (vendor/wallets.js): anything that calls itself a Starknet wallet appears by itself.
 * `rev` is the form of the hello to sign: Cartridge signs with the key of its session, and its contract takes that only in the newer form (see api/_sig.js).
 * Cartridge needs no installation and works on phones; its code (vendor/cartridge.js) is loaded only when somebody picks it.
 */
(function (root) {
  "use strict";
  const V = "tree/vendor/", MAIN = /^(0x534e5f4d41494e|SN_MAIN|starknet:0x534e5f4d41494e)$/i, phone = /iphone|ipad|android/i.test(navigator.userAgent), scripts = {};
  const need = f => scripts[f] || (scripts[f] = new Promise((ok, no) => { const s = document.createElement("script"); s.src = V + f; s.onload = ok; s.onerror = () => { delete scripts[f]; no(new Error("net")); }; document.head.append(s); }));
  const here = () => location.href.split("#")[0], chrome = "https://chromewebstore.google.com/detail/";
  // the order on the list; `app` opens this page inside the wallet's own browser on a phone
  const KNOWN = [
    { id: "cartridge", name: "Cartridge", re: /cartridge|controller/i, c: "#ffc52a", t: "C", always: 1 },
    { id: "ready", name: "Ready (Argent)", re: /ready|argent/i, c: "#fff1ea", pad: 1, t: "R", get: "https://www.ready.co/", ids: ["argentX"] },
    { id: "braavos", name: "Braavos", re: /braavos/i, c: "#f5b83d", t: "B", get: "https://braavos.app/", app: () => "https://link.braavos.app/dapp/" + here().replace(/^https?:\/\//, "") , ids: ["braavos"] },
    { id: "xverse", name: "Xverse", re: /xverse/i, c: "#1b1b1f", t: "X", get: "https://www.xverse.app/download", app: () => "https://connect.xverse.app/browser?url=" + encodeURIComponent(here()) },
    { id: "okx", name: "OKX Wallet", re: /okx/i, c: "#101010", t: "O", get: "https://web3.okx.com/download", ids: ["okxwallet"] },
    { id: "metamask", name: "MetaMask", re: /metamask/i, c: "#f6851b", t: "M", get: "https://metamask.io/download/", ids: ["metamask"], desk: 1 },
    { id: "keplr", name: "Keplr", re: /keplr/i, c: "#3a4be0", t: "K", get: "https://www.keplr.app/get", ids: ["keplr"] }
  ];
  let store = null, found = [], hear = () => 0, control = null;
  const safe = u => /^data:image\/|^https:\/\//.test(String(u || "")) ? String(u) : "";
  async function open(onChange) {
    hear = onChange || hear; await need("wallets.js").catch(() => 0); const K = root.StarknetWallets; if (K && !store) { store = K.createStore(); K.known.forEach(k => { const o = KNOWN.find(x => (x.ids || []).includes(k.id)); if (o) o.icon = safe(k.icon); }); const take = l => { found = l.slice(); hear(); }; store.subscribe(take); found = store.getWallets().slice(); [250, 900, 2000].forEach(ms => setTimeout(() => { try { store._refreshInjectedWallets(); found = store.getWallets().slice(); hear(); } catch {} }, ms)); }
    return list();
  }
  function list() {
    const rest = found.slice(), rows = KNOWN.map(k => { const i = rest.findIndex(w => k.re.test(w.name) || (k.ids || []).includes(((w.features || {})["starknet:walletApi"] || {}).id)), w = i >= 0 ? rest.splice(i, 1)[0] : null; return { id: k.id, name: k.name, icon: w && safe(w.icon) || k.icon, c: k.c, pad: !!(k.pad && (w && w.icon || k.icon)), t: k.t, on: !!(w || k.always), w, get: k.get, app: phone && !w && k.app ? k.app() : "", skip: phone && k.desk && !w }; });
    return [...rows.filter(r => r.w), ...rest.map(w => ({ id: "w:" + w.name, name: w.name, icon: safe(w.icon), c: "#5a4a90", t: w.name[0], on: true, w })), ...rows.filter(r => !r.w && r.on), ...rows.filter(r => !r.on && !r.skip)];
  }
  const no = m => Object.assign(new Error(m), { wallet: 1 }), hexed = s => (Array.isArray(s) ? s : s && s.r != null ? [s.r, s.s] : []).map(x => typeof x === "bigint" ? "0x" + x.toString(16) : String(x));
  // Cartridge's window can be closed without an answer, and then its promise never ends. So the window is watched: closed and silent means "no".
  const box = () => { try { return control.iframes.keychain.container; } catch { return null; } }, shown = () => { const c = box(); return !!c && c.isConnected && c.style.display !== "none" && c.style.opacity !== "0"; }, nap = ms => new Promise(r => setTimeout(r, ms));
  async function watched(job) {
    for (let i = 0; i < 8 && shown(); i++) await nap(100);
    return new Promise((ok, bad) => { let seen = false, gone = 0; const end = f => v => { clearInterval(tm); document.body.style.overflow = ""; f(v); }, tm = setInterval(() => { if (shown()) { seen = true; gone = 0; } else if (seen && ++gone >= 8) end(bad)(no("stop")); }, 200); Promise.resolve().then(job).then(end(ok), end(bad)); });
  }
  async function connect(id) {
    if (id === "cartridge") {
      const w = list().find(x => x.id === id).w; if (!w) {
        await need("cartridge.js"); control = control || new root.CartridgeController({ defaultChainId: "0x534e5f4d41494e" }); for (let i = 0; i < 60 && !control.isReady(); i++) await new Promise(r => setTimeout(r, 100)); const a = await watched(() => control.connect()); if (!a || !a.address) throw no("stop");
        return { id, rev: 1, name: "Cartridge", address: String(a.address), sign: async t => hexed(await watched(() => a.signMessage(t))), send: async calls => { const r = await watched(() => a.execute(calls.map(c => ({ contractAddress: c.contract_address, entrypoint: c.entry_point, calldata: c.calldata })))); return r && (r.transaction_hash || r.transactionHash); }, bye: () => control.disconnect() };
      }
    }
    const row = list().find(x => x.id === id), w = row && row.w; if (!w) throw no("gone"); const f = w.features["starknet:walletApi"], ask = f.request.bind(f), acc = await ask({ type: "wallet_requestAccounts" }), a = Array.isArray(acc) ? acc[0] : acc && acc.address; if (!a) throw no("stop");
    const chain = async () => { let c = ""; try { c = String(await ask({ type: "wallet_requestChainId" }) || ""); } catch {} if (c && !MAIN.test(c)) { try { await ask({ type: "wallet_switchStarknetChain", params: { chainId: "0x534e5f4d41494e" } }); } catch { throw no("chain"); } } };
    return { id, rev: id === "cartridge" ? 1 : 0, name: row.name, address: String(a), sign: async t => { await chain(); return hexed(await ask({ type: "wallet_signTypedData", params: t })); }, send: async calls => { await chain(); const now = await ask({ type: "wallet_requestAccounts", params: { silent_mode: true } }).catch(() => null); if (now && now[0] && BigInt(now[0]) !== BigInt(a)) throw no("other"); const r = await ask({ type: "wallet_addInvokeTransaction", params: { calls } }); return r && (r.transaction_hash || r.transactionHash); }, bye() {} };
  }
  root.TreeWallet = { open, list, connect, phone };
})(window);
