"use strict";
const assert = require("node:assert");
const { parsePage } = require("../tools/import-catalog");
const scan = require("../lib/scan");

const wt = `{| class="sortable wikitable" style="x
! style="a" |'''Toy #'''
! style="a"|'''Col.#'''
! style="a"|'''Model Name'''
! style="a"|'''Series'''
! style="a"|'''Series #'''
|-
|HCW53
|069
|[[Rocket Box]]
|bgcolor="red"|<font color="white">Compact Kings</font>
|3/5
|-
|HKJ94
|1
|[[Volvo P1800 Gasser]] (2nd Color)
|HW Dream Garage<br>'''New for 2023!'''
|1/5
|}`;
const rows = parsePage(wt, 2022);
assert.strictEqual(rows.length, 2);
assert.strictEqual(rows[0].toyNumber, "HCW53");
assert.strictEqual(rows[0].colNum, 69);
assert.strictEqual(rows[0].series, "Compact Kings");
assert.strictEqual(rows[1].casting, "Volvo P1800 Gasser");
assert.strictEqual(rows[1].variant, "2nd Color");
assert.strictEqual(rows[1].series, "HW Dream Garage");

const items = rows.map((it, i) => ({ ...it, id: `cat-${i}`, _toy: it.toyNumber }));
const catalog = { items, byToy: new Map(items.map((it) => [it._toy, [it]])) };
const r = scan.lookupScan({ query: "HCW53 69/250 2022", text: "", rarityItems: [], ownedCars: [], upcMaps: [], catalog });
assert.strictEqual(r.prefill.name, "Rocket Box");
assert.strictEqual(r.prefill.series, "Compact Kings");
// OCR-style slip: O for 0 in toy number still resolves
const r2 = scan.lookupScan({ query: "", text: "Rokket Box\n2022", rarityItems: [], ownedCars: [], upcMaps: [], catalog });
assert.strictEqual(r2.candidates[0].name, "Rocket Box");
assert.strictEqual(r2.candidates[0].matchReason, "catalogNameFuzzy");
// no catalog = unchanged behaviour
assert.doesNotThrow(() => scan.lookupScan({ query: "HCW53", rarityItems: [], ownedCars: [], upcMaps: [] }));
console.log("catalog tests passed");
