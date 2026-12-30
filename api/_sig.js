// The hash that a Starknet wallet signs at the door of the winter tree (SNIP-12), without any package.
// The numbers below are the public constants of the hashes of Starknet; the results are the same as those of starknet.js.
const P = 2n ** 251n + 17n * 2n ** 192n + 1n, md = a => { const r = a % P; return r < 0n ? r + P : r; };
const G = ["49ee3eba8c1600700ee1b87eb599f16716b0b1022947733551fde4050ca6804,3ca0cfe4b3bc6ddf346d49d06ea0ed34e621062c0e056c1d0405d266e10268a", "234287dcbaffe7f969c748655fca9e58fa8120b6d56eb0c1080d17957ebe47b,3b056f100f96fb21e889527d41f4e39940135dd7a6c94cc6ed0268ee89e5615", "4fa56f376c83db33f9dab2656558f3399099ec1de5e3018b7a6932dba8aa378,3fa0984c931c9e38113e0c0e47e4401562761f92a7a23b45168f4e80ff5b54d", "4ba4cc166be8dec764910f75b45f74b40c690c74709e90f3aa372f0bd2d6997,40301cf5c1751f4b971e46c4ede85fcac5c59a5ce5ae7c48151f27b24b219c", "54302dcb0e6cc1c6e44cca8f61a63bb2ca65048d53fb325d36ff12c49a58202,1b77b3e37d13504b348046268d8ae25ce98ad783c25561a879dcc77e99c2426"].map(s => s.split(",").map(x => BigInt("0x" + x)));
const inv = a => { let [x, y, u, v] = [md(a), P, 1n, 0n]; while (x > 1n) { const q = y / x; [y, x] = [x, y - q * x]; [v, u] = [u, v - q * u]; } return md(u); };
// points as X/Z², Y/Z³, so that one hash needs a single division
const dbl = ([X, Y, Z]) => { const YY = md(Y * Y), S = md(4n * X * YY), ZZ = md(Z * Z), M = md(3n * X * X + ZZ * ZZ), T = md(M * M - 2n * S); return [T, md(M * (S - T) - 8n * YY * YY), md(2n * Y * Z)]; };
const add = ([X, Y, Z], [x, y]) => { const ZZ = md(Z * Z), H = md(x * ZZ - X), R = md(y * ZZ * Z - Y), HH = md(H * H), V = md(X * HH), HHH = md(H * HH), X3 = md(R * R - HHH - 2n * V); return [X3, md(R * (V - X3) - Y * HHH), md(Z * H)]; };
const aff = ([X, Y, Z]) => { const i = inv(Z), ii = md(i * i); return [md(X * ii), md(Y * ii * i)]; };
const TAB = [[1, 248], [2, 4], [3, 248], [4, 4]].map(([g, n]) => { const t = []; let p = G[g]; for (let i = 0; i < n; i++) { t.push(p); if (i < n - 1) p = aff(dbl([p[0], p[1], 1n])); } return t; });
function pedersen(a, b) { let q = [G[0][0], G[0][1], 1n]; const put = (v, lo, hi) => { for (let i = 0; i < 252; i++) if ((v >> BigInt(i)) & 1n) q = add(q, i < 248 ? TAB[lo][i] : TAB[hi][i - 248]); }; put(md(a), 0, 1); put(md(b), 2, 3); return aff(q)[0]; }
const chain = a => pedersen(a.reduce((h, x) => pedersen(h, x), 0n), BigInt(a.length));
const word = s => BigInt("0x" + Buffer.from(s, "latin1").toString("hex"));

// Poseidon, the hash of the newer messages (SNIP-12, revision 1): 4 full rounds, 83 partial, 4 full. The round numbers come from SHA-256, as in the definition of the hash
const crypto = require("crypto"), RK = Array.from({ length: 273 }, (_, i) => BigInt("0x" + crypto.createHash("sha256").update("Hades" + i).digest("hex")) % P), cube = x => md(md(x * x) * x);
function hades(a, b, c) { for (let r = 0; r < 91; r++) { a = md(a + RK[r * 3]); b = md(b + RK[r * 3 + 1]); c = cube(c + RK[r * 3 + 2]); if (r < 4 || r > 86) { a = cube(a); b = cube(b); } const t = a + b + c; [a, b, c] = [md(t + 2n * a), md(t - 2n * b), md(t - 3n * c)]; } return [a, b, c]; }
function poseidon(list) { const v = [...list.map(BigInt), 1n]; if (v.length % 2) v.push(0n); let s = [0n, 0n, 0n]; for (let i = 0; i < v.length; i += 2) s = hades(s[0] + v[i], s[1] + v[i + 1], s[2]); return s[0]; }

const NAME = "Proofy Q-Day", PARTY = "The winter tree", CHAIN = "SN_MAIN";
// Two forms of the same hello. The old one (0) is what every wallet has been signing here. The new one (1) is for Cartridge: after a login it signs with the key of the session,
// and its contract takes such a signature only for revision 1 (is_valid_session_typed_data_signature in cartridge-gg/controller-cairo), so the old form was always refused.
const typed = (pass, rev) => rev === 1
  ? { types: { StarknetDomain: ["name", "version", "chainId", "revision"].map(name => ({ name, type: "shortstring" })), Welcome: [{ name: "party", type: "shortstring" }, { name: "pass", type: "felt" }] }, primaryType: "Welcome", domain: { name: NAME, version: "1", chainId: CHAIN, revision: "1" }, message: { party: PARTY, pass } }
  : { types: { StarkNetDomain: [{ name: "name", type: "felt" }, { name: "version", type: "felt" }, { name: "chainId", type: "felt" }], Welcome: [{ name: "party", type: "felt" }, { name: "pass", type: "felt" }] }, primaryType: "Welcome", domain: { name: NAME, version: "1", chainId: CHAIN }, message: { party: PARTY, pass } };
const DOMAIN = chain([0x1bfc207425a47a5dfa1a50a4f5241203f50624ca5fdf5e18755765416b8e288n, word(NAME), 1n, word(CHAIN)]);
const DOMAIN1 = poseidon([0x1ff2f602e42168014d405a94f75e8a93d640751d71d16311266e140d8b0a210n, word(NAME), 1n, word(CHAIN), 1n]);
const digest = (account, pass, rev) => "0x" + (rev === 1
  ? poseidon([word("StarkNet Message"), DOMAIN1, BigInt(account), poseidon([0x20be07b5c4c363ba891af581f765434a70beee9a1920b8a4742c8b12eaf078n, word(PARTY), BigInt(pass)])])
  : chain([word("StarkNet Message"), DOMAIN, BigInt(account), chain([0x1a328e26d25f1853c208c9bf04185e6ec7bf49e718a433452164a281d0c368bn, word(PARTY), BigInt(pass)])])).toString(16);
module.exports = { typed, digest, pedersen, poseidon };
