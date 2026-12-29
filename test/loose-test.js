"use strict";
// Loose-car matching: casting name from the base, year ignored, variants listed, toy code trusted.
const assert = require("node:assert");
const scan = require("../lib/scan");
const ai = require("../lib/ai");
const mk = (name, year, toy) => ({ id: `${name}-${year}`, name, casting: name, year, toyNumber: toy, _toy: toy, series: "S", color: "" });
const items = [mk("'55 Chevy", 1982, "5179"), mk("'55 Chevy", 1996, "15255"), mk("'55 Chevy", 2009, "P2360"), mk("'55 Chevy Panel", 2006, "J3278"), mk("HW50 Concept", 2018, "FJW02"), mk("HW50 Concept", 2019, "FYD34")];
const byToy = new Map(); for (const i of items) { byToy.set(i._toy, [i]); }
const catalog = { items, byToy };
const base = { rarityItems: [], ownedCars: [], upcMaps: [], catalog, loose: true };
let r = scan.lookupScan({ ...base, query: "", text: "'55 Chevy" });
const names = r.candidates.map((c) => `${c.name}|${c.year}`);
assert.deepStrictEqual(names, ["'55 Chevy|2009", "'55 Chevy|1996", "'55 Chevy|1982"], "all releases of the casting, newest first, no Panel");
r = scan.lookupScan({ ...base, query: "FJW02", text: "HW50 Concept\nFJW02" });
assert.strictEqual(r.candidates[0].year, 2018); assert.strictEqual(r.candidates[0].matchReason, "catalogToy");
const clean = ai.cleanResult({ name: "HW Test Ride", year: 2026, toyNumber: "JJH68", color: "Red", confidence: 0.9 });
assert.strictEqual(clean.toyNumber, "JJH68");
assert.strictEqual(ai.cleanResult({ toyNumber: "V18N" }).toyNumber, "");
assert.strictEqual(ai.cleanResult({ toyNumber: "1186 MJ" }).toyNumber, "");
console.log("loose-test ok");
