const assert = require("node:assert");
const { parseReleases, rarityOf } = require("../lib/releases");
const t = `{| class="wikitable"
!Year
!Series
!Color
!Toy #
!Notes
!Photo
|-
| rowspan="2" |2009
| rowspan="2" |[[x|Treasure Hunts]]
|Gold
|P2370
|''Super Treasure Hunt''
|[[File:a.jpg|75px]]
|-
|Black
|P2358
|
|[[File:Image Not Available.jpg|75px]]
|}`;
const r = parseReleases(t);
assert.deepStrictEqual(r.map((x) => [x.year, x.color, x.toyNumber, x.rarity, x.file]), [[2009, "Gold", "P2370", "STH", "a.jpg"], [2009, "Black", "P2358", "TH", ""]]);
assert.strictEqual(rarityOf("Mainline", "Also has a Super Treasure Hunt version"), "");
console.log("releases ok");
