const { pathToFileURL } = require("url");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const src = fs.readFileSync(path.join(__dirname, "..", "site", "key-sync.js"), "utf8");
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k,v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const ctx = { console, Buffer, btoa, atob, localStorage };
ctx.globalThis = ctx;
vm.runInNewContext(src, ctx);
const S = ctx.MOKeySync;
let fails = 0;
function eq(a, b, msg) {
  const sa = JSON.stringify(a), sb = JSON.stringify(b);
  if (sa !== sb) { console.error("FAIL", msg, "\n got", sa, "\n want", sb); fails++; }
  else console.log("OK  ", msg);
}
function ok(c, msg) { if (!c) { console.error("FAIL", msg); fails++; } else console.log("OK  ", msg); }

// merge: union of adds
eq(S.mergeKeys({ add: ["SB1"] }, { add: ["HB31"] }).add.sort(), ["HB31", "SB1"], "union adds");

// last-write removal wins
const t1 = 1000, t2 = 2000;
const a = { add: ["SB1"], ts: { SB1: t1 } };
const b = { del: ["SB1"], ts: { SB1: t2 } };
eq(S.mergeKeys(a, b), { add: [], del: ["SB1"], ts: { SB1: t2 } }, "newer delete wins");
eq(S.mergeKeys(b, a), { add: [], del: ["SB1"], ts: { SB1: t2 } }, "newer delete wins either order");

// later add beats earlier delete
eq(S.mergeKeys(
  { del: ["SB1"], ts: { SB1: t1 } },
  { add: ["SB1"], ts: { SB1: t2 } }
).add, ["SB1"], "newer add beats older delete");

// no timestamps: union adds, ignore del if other added
eq(S.mergeKeys({ add: ["SB1"], del: ["HB1"] }, { add: ["HB1"] }).add.sort(), ["HB1", "SB1"], "untimed: add wins over del");
eq(S.mergeKeys({ del: ["SB2"] }, { del: ["SB3"] }).del.sort(), ["SB2", "SB3"], "untimed: dels union when no add");

// hash round-trip
const sessions = { "2027": { add: ["SB1", "HB31"], del: ["SB2"], ts: { SB1: 9, HB31: 8, SB2: 7 } } };
const decoded = S.decodeHash("#" + S.encodeHash(sessions));
eq(decoded["2027"].add.sort(), ["HB31", "SB1"], "hash add");
eq(decoded["2027"].del, ["SB2"], "hash del");

ok(!S.decodeHash(""), "empty hash");
ok(!S.decodeHash("#foo"), "junk hash");

// redact
S.setToken("secret-token-xyz");
ok(S.redact("failed secret-token-xyz here").indexOf("secret-token-xyz") < 0, "redact token");
ok(S.redact("failed secret-token-xyz here").indexOf("[token]") >= 0, "redact placeholder");
S.clearToken();
ok(!S.getToken() && !S.getGistId(), "disconnect clears token and gist id");

// describe constants — no username or hardcoded gist id
ok(S.DESC.indexOf("Earl") < 0 && S.DESC.indexOf("earlsimms") < 0, "description is not user-specific");
ok(!S.DESC.match(/gist_[a-z0-9]+/i), "no gist id in description");

if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("all unit tests passed");

// ---- positions (Supported / Opposed / Neutral) stored in the same gist JSON ----
const strip = o => { const c = JSON.parse(JSON.stringify(o)); if (c.positions && !Object.keys(c.positions).length) delete c.positions; return c; };
eq(strip(S.mergeKeys({ add: ["SB1"] }, { del: ["SB1"] })).add, ["SB1"], "old gist without positions: stars unchanged");
eq(S.norm({ add: ["HB1"] }).positions, undefined, "old gist: no positions key added");

const L = { add: ["SB1"], positions: { SB1: { p: "supported", ts: 100 }, HB9: { p: "opposed", ts: 500 } } };
const R = { positions: { SB1: { p: "opposed", ts: 200 }, HB9: { p: "neutral", ts: 300 }, SB7: { p: "neutral", ts: 50 } } };
const m = S.mergeAll({ "2027": L }, { "2027": R })["2027"];
eq(m.positions.SB1, { p: "opposed", ts: 200 }, "newer remote position wins");
eq(m.positions.HB9, { p: "opposed", ts: 500 }, "newer local position wins");
eq(m.positions.SB7, { p: "neutral", ts: 50 }, "remote-only position kept");
eq(m.add, ["SB1"], "stars survive alongside positions");

// clearing a position (back to no position) syncs if it is newer
const cleared = S.mergePos({ SB1: { p: "supported", ts: 100 } }, { SB1: { p: "", ts: 400 } });
eq(cleared.SB1, { p: "", ts: 400 }, "newer clear wins");
eq(S.mergePos({ SB1: { p: "", ts: 100 } }, { SB1: { p: "neutral", ts: 400 } }).SB1.p, "neutral", "newer set after clear wins");
// tie keeps local
eq(S.mergePos({ SB1: { p: "supported", ts: 100 } }, { SB1: { p: "opposed", ts: 100 } }).SB1.p, "supported", "tie keeps local");
// invalid values ignored
eq(S.normPos({ SB1: { p: "maybe", ts: 1 } }).SB1.p, "", "invalid position treated as none");

// hash backup round-trips positions
const hs = S.decodeHash("#" + S.encodeHash({ "2027": { add: ["SB1"], positions: { SB1: { p: "supported", ts: 5 } } } }));
eq(hs["2027"].positions.SB1, { p: "supported", ts: 5 }, "hash link carries positions");
if (fails) { console.error(fails + " failed"); process.exit(1); }
console.log("position tests passed");
