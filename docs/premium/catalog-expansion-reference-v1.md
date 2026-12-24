# Premium: expansion of the 1703 kcal reference catalog (24 December 2026)

**Authoring and source-review package only. Not a published menu, dietary advice,
verified recipe catalog, or a request to change the Free goal.** No database,
website, APK, account, entitlement, or runtime flag was changed. The 1703 target is
the recorded test fixture (145 g protein, 65 g fat, 134 g available carbohydrates).
The same four simultaneous inclusive bands are retained.

## What was recovered and proved

The actual Library source `POTOK_consolidated_candidate_catalog_20261104.json`
matches the SHA-256 already pinned by the earlier repository selection:
`485da00522a3014c7722a7443b63b45fd3ddfcf05ec8f0186fe7d1ca704d50af`.
It has 132 recipes and 730 ingredient rows. Historical entries and source notes
are not current authorizations. Only rows with complete recorded ingredient
reference arithmetic (or the independently checked later fixed authoring
catalog) enter the offline screen. Later exact Stage beef nutrition wins over its
obsolete 90/10 reference. Control-specific excluded recipes stay excluded.

- 85 reference candidates (15 breakfasts, 44 mains, 26 snacks).
- 368,940 distinct fixed original-serving day combinations, treating two
  different mains without regard to lunch/dinner order. Only 16 hit all four
  bands. Every one requires the same beef patty; at most two days satisfy the
  previous repeat limit. Hence merely importing more old cards is insufficient.
- Nine separate **proposed** breakfast/snack formulations use explicit edible
  input quantities, existing retained ingredient references, whole eggs, and
  draft preparation steps; no cooked yield or serving weight was invented.
  No existing recipe was silently resized or overwritten.
- The expanded screen has 557,194 combinations, 1,392 qualifying *reference*
  combinations. Four disjoint day patterns give seven days by adjacent two-day
  batches and a single last day. Sixteen distinct recipes total, seven of the
  new proposals and nine existing references including the two previously
  published Stage meals. Fourteen selected recipes still need review/publication.
- The week below is arithmetic feasibility, **not an execution of the server
  generator**. Lunch-to-dinner reuse is reference-only until explicit meal-type
  admission exists. No restriction/allergy, composition pairing, batch/yield,
  repeat-family, accessibility, or full production policy validator is represented
  as passed.

| Days | kcal | Protein | Fat | Available carbs | Fiber |
|---|---:|---:|---:|---:|---:|
| 1–2 | 1735.300 | 138.272 | 67.307 | 122.170 | 25.410 |
| 3–4 | 1703.720 | 148.153 | 62.272 | 125.387 | 23.950 |
| 5–6 | 1734.800 | 153.100 | 60.916 | 122.487 | 33.865 |
| 7 | 1722.350 | 133.449 | 60.142 | 135.446 | 39.640 |

Target ranges: 1653–1753 kcal, 130.5–159.5 g protein, 58.5–71.5 g fat,
113.9–154.1 g available carbohydrates. No fiber target was specified.

## Real ingredient source work

The companion review queue covers all 68 unbound ingredient occurrences in the
selected 14 not-yet-published recipes. A read-only Stage lookup compared 21
existing shared core identity candidates (six explicitly searchable; all 21 lack
fiber in the legacy Free row) with the eight current reviewed food evidence
heads and one approved nonfood nutrition head. Exact identity/state/review is
not inferred from a title or a matching number.

25 occurrences have an exact five-field numerical match to a current evidence
head: olive oil 8, water 6, salt 4, chicken breast 3, carrot 3, zucchini 1.
This is a prioritized reuse proposal only. The six water matches additionally
require process-input/retained/discarded-water review; zero macros do not establish
retained yield. The remaining 43 occurrences require exact identity/source or
nutrition review; they are not 43 necessarily distinct foods.

Seven primary USDA source records were rechecked (pear 09252, raspberries 09302,
almonds 12061, broccoli 11090, egg 01123, banana 09040, avocado 09037; URL,
edition, 100 g edible basis, all five source fields and conversion retained in
the queue). The accepted apple NDB 09003 and dry oat NDB 08120 remain separate
existing retained inputs. Reference carbohydrate by difference includes fiber;
available carbohydrate is total minus fiber from the same source. Source kcal
are not replaced by a 4/9/4 calculation.

The live core gives 5% tvorog 121/17.2/5/1.8/fiber NULL; older provisional authoring
uses 121/17/5/1.8/0, with owner decision to make fiber 0 for the reference. These
are **not equivalent evidence records**; preserve the ambiguity and do not
average or patch Free. Generic Greek 2% yogurt likewise requires exact source and
identity review. Other examples: lean beef cut, fish species, breadcrumb product,
whole-grain bread, grain preparation and weighed identity. No dietary suitability
or absence of cross-contact inferred from a missing allergen field.

## Next implementation gate

1. Review the 25 reuse candidates by exact identity, source digest, state and
   component policy; issue no new UUID merely for a matching title or number.
2. Resolve remaining 43 source rows in groups by exact product and state, starting
   with the selected breakfast/snack dairy, eggs, oat, nuts and fruit. Keep distinct
   evidence revisions; do not make silent substitutions. Recalculate all recipes
   and the week whenever a source changes; do not relax four target bands.
3. Review proposed input quantities, actual recipe instructions, ingredient
   state, food safety, allergens and portion rules. Authoring estimates are
   suitable for offline development; any physical yield/portion checks needed
   for publication remain visible and deferred to the appropriate gate.
4. Only with separate permission: install the scoped Stage goal-target package,
   publish a genuinely reviewed Stage catalog and exact approved policy vector,
   then run the real worker end-to-end for an isolated test account. Require
   seven persisted days, four checked axes, no duplicate generation, no automatic
   consumed-food fact and no effect on Free. Production is not authorized.

## Reproduce

```sh
node scripts/contracts/premium-catalog-expansion-reference-v1.mjs /path/to/POTOK_consolidated_candidate_catalog_20261104.json
POTOK_PINNED_AUTHORING_FILE=/path/to/POTOK_consolidated_candidate_catalog_20261104.json node --test scripts/contracts/premium-catalog-expansion-reference-v1.test.mjs
```

The original 2.2 MB Library export is retained outside git; the immutable SHA
is required. CI tests the 16 selected rows, nine proposed source-linked
formulations, review queue, exact arithmetic and fail-closed boundaries without
access to Library or any hosted database. A local full-source replay also
compares every output byte. The two JSON files are deliberately draft-only and
must never be used as automatic import payloads.

## Supplemental official archive reconciliation (same date)

Downloaded the exact [USDA SR28 May 2016 abbreviated ASCII archive](https://www.ars.usda.gov/ARSUserFiles/80400535/DATA/SR/sr28/dnload/sr28abbr.zip)
from its official [release page](https://www.ars.usda.gov/northeast-area/beltsville-md-bhnrc/beltsville-human-nutrition-research-center/methods-and-application-of-food-composition-laboratory/mafcl-site-pages/sr11-sr28/).
The archive, data, documentation and selected raw record hashes are pinned;
Table 16 defines the exact columns. Only targeted records are retained, no
bulk catalog import was done. The source review queue now accounts for **all 43**
of the remaining occurrences: 36 five-field matches to exact official rows
(still need identity/state and server review), four conflicts (three yogurt
occurrences and one bread occurrence), three generic 5% curd occurrences without
an admitted complete primary source. The beef reference NDB 23359 was verified
against the exact roast record, not a similarly named steak.

Greek lowfat plain yogurt NDB 01287 in this edition has 73/9.95/1.92/3.94/0;
the historical reference 73/9.5/2/3.6/0 is not the same vector. Commercial
whole-wheat bread NDB 18075 has 252/12.45/3.50/42.71/6 including fiber, versus
historical total carbs 43.1. No automatic replacement: Russian retail product/
generic identity still needs review. A non-published sensitivity recalculation
with those four changed reference occurrences still fits all four bands on
7/7 days. The three curd occurrences remain provisional. Nothing was changed
in any actual user recipe, Free catalog, confirmed goal or hosted database.
