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

## Portion and exact source preparation (25 December)

The companion fixed-portion packet is a review worksheet generated from the
exact original authoring bytes, source queue and two already published Stage
recipe snapshots. It groups all 68 occurrences into **30 evidence leads** (not
30 verified interchangeable foods). It retains original component amounts,
state, units, whole egg constraints and the prior authored steps. Stage
snapshot amounts are checked against the actual retained manifest, not the
obsolete beef 90/10 recipe instructions.

For the 14 new recipe cards, **4 require only a cold assembly check and 10
require thermal preparation checks** before final content release. The other
two recipes already have a fixed one-portion Stage publication with unknown
cooked yield. Physical checks for those two are still deferred. This is not a
request that the owner cook all 16 now. The server already supports
`totalYieldGrams=null` and only one assigned serving in the Stage pilot.
A technical rehearsal can use fixed, exact recipe portions without pretending
to know finished grams, once the distinct source/authority/policy gates pass.
The real product must not allow weight-based scaling, or present per-100-g
cooked nutrition, from input weights alone. No diary/consumed record is written.

Each card now carries a recipe-specific measurement checklist: raw edible
input weights (for grains dry; meat/fish edible raw; no peel/shell/bones),
separate dry-weight water input(s), actual finished yield, retained/discarded
liquid and oil, and how to split the components evenly. Two eggs in the new
recipes means 100 g of edible raw egg in the *reference*; actual egg size is
not presumed to be exactly 50 g. Any measured deviation requires recomputation.
No measured values or physical review approvals were fabricated.

The seven reference days were independently recomputed without rounding
intermediate totals (integer micro-units). All four bands still pass. The
Day 5/6 fat total is 60.915500 g, rather than assuming input grams are an exact
finished weight. Manufacturer label comparisons are retained separately:
[TEOS Greek 2% lab/label report](https://rskrf.ru/goods/yogurt-grecheskiy-teos-massovoy-doley-zhira-2-0-savushkin-/),
[Prostokvashino Greek 2%](https://prostokvashino.ru/product/yogurt-prostokvashino-grecheskiy-2---235g/),
[Prostokvashino curd 5%](https://prostokvashino.ru/product/tvorog-5-200-g/).
Day 7 protein would fall to **130.449 g** (below 130.500) with TEOS. The
Prostokvashino yogurt gives 131.849 g; neither is an allowed automatic
substitution because full fiber/available-carb semantics and product identity
remain unresolved. All seven original days contain dairy; the fixture proves
no restriction coverage. A test excluding declared milk must remain blocked
until safe, verified restriction support exists.

The remaining review work is not to cook 14 recipes before coding: approve
exact food source/identities and state, keep the seven discrepant occurrences
blocked, allocate reviewed servings/meal types, explicitly publish the Stage
only policy and catalog, and then execute the real test worker. For the
eventual release, perform the small cold assemblies and cooked yield checks
in the portion worksheet and record real observations. No data or tariff
change, actual publication, hosted policy or worker activation in this packet.

## Independent 1703 control week without disputed product classes (25 Dec)

To unblock **technical** verification without silently changing the earlier
recipes, a separate control-1703-source-bound-week-v1.json is prepared. The
official FDC mirror provided the same exact SR28 May 2016 archive bytes
(SHA-256 already pinned); 28 targeted raw source records match byte-for-byte.
There is no bulk import. No generic curd, yogurt or bread is used in this
control week. This is not a restriction-support declaration, or a recommendation
for a person to adopt this diet. The original recipes remain unchanged.

The prior two Stage recipes keep their exact already published fixed portions.
The new separate menu has 18 candidate recipes (20 total), 28 meal slots across
seven days, five day patterns (two adjacent repeated pairs; three single days),
and checks exact recipe <=2, repeat family <=3 and meaningful dominant family
<=4, which are already existing Balance validator limits. All four daily
nutrition bands hold on exact micro-unit arithmetic and the actual runtime's
three-decimal ingredient rounding.

| Day | kcal | Protein g | Fat g | Available carb g |
|---|---:|---:|---:|---:|
| 1–2 | 1736.600 | 135.557 | 61.5315 | 140.8355 |
| 3 | 1737.800 | 137.413 | 61.251 | 131.887 |
| 4 | 1731.900 | 137.7435 | 60.128 | 138.882 |
| 5–6 | 1723.450 | 133.7555 | 63.343 | 123.701 |
| 7 | 1729.120 | 132.873 | 67.153 | 117.734 |

The packet retains exact raw/cooked/dry/as-sold state and fixed edible input
grams, not estimated finished weight. Two or three whole eggs are the reference
weight (actual weighed edible weight must be checked); cooked lentil and
chickpea records are explicitly boiled without salt, **not dry shopping
weights**. No dry conversion or invented finished yield. The existing Stage
pepper source has 26 kcal per 100 g, while historical SR28 has 31; keep both
records separate, use the admitted Stage value for the control. Do not equate
USDA top round roast with an arbitrary Russian rump cut.

Read-only Stage comparison verified the current two-entry manifest revision
and digest and the existing exact evidence heads. Of the 28 source keys for
the 18 new formulations, 6 point to current food heads and 1 to current
approved nonfood water. **21 primary source records have not yet been issued
as reviewed server evidence**: 20 have existing legacy identity leads (only
one explicitly searchable), and the exact lean top-round cut lacks a confirmed
identity. A generic name or a complete USDA vector does not create review
authority and is not a permission to expose hidden catalog rows. The packet
does not overwrite Free values, bind to a different product, change
searchability, create UUIDs for reviewed evidence, or publish a catalog.

### Actual code path, disposable fixture

premiumSourceBoundControlWeekV1.test.ts exercises actual portion scaling,
the seven-day trusted validator and day/week generation with real source
numbers. Its seven-day, 28-slot case passes, including exact portion totals,
and the declared-milk restriction case remains blocked before warning reads.
The fixture uses isolated synthetic test identities, scoped synthetic evidence,
one selected recipe per slot and synthetic slot bounds from the control day;
this verifies code and arithmetic, **not independently authorized eligibility,
the real production policy, broad candidate search or a hosted worker**.
No service keys, network access, actual account, database writes or fake
PUBLISHED claims in the source packet. Negative tests reject changed totals,
incorrect roles, duplicate recipes and falsely promoted draft flags.

Next, with separate Stage-only authorization, complete precise canonical
review/issuance for the 21 records (preserve original search/data from the
working Free app; no Production), independently admit a real Stage test
policy and catalog, then run the server with an isolated account. If the
policy/candidate pool cannot satisfy the real constraints, return truthful
insufficiency rather than relaxing nutrition or safety. No cooking required
for the isolated technical test; physical review and actual cooked weights
remain separate pre-release work.

### 2026-12-25 — similarity-aware isolated control week v2

The initial source-bound witness grouped the fruit/almond snack variants as independent
repeat families. At a declared ingredient/preparation level, apple and pear with almonds
are similar; two differently weighted pear/almond cards are not distinct recipes. The
new reference removes the redundant pear/almond variant, retains one, and adds **tomato,
cucumber and egg salad** (weighed edible input, no inferred cooked yield) using only
sources already in the control packet. It also groups lean-beef-with-side and cod-with-side
variants. The exact fixed-point feasibility search enumerates allowed breakfast/lunch/
dinner/snack choices and enforces daily four-macro bands, max two occurrences of any
exact recipe on adjacent days, maximum three similar-family occurrences and four
dominant-family occurrences. With the old set, an exact integer feasibility check
cannot meet the tightened family coverage; with one new recipe there is a feasible
7/7-day witness. No product threshold is relaxed.

The v2 packet has 20 candidates and 17 distinct recipes in the 28 selected slots.
Existing two Stage dinner snapshots and source identities are unchanged. This is
a reference-only test catalog; the selected witness is not a trusted runtime policy,
publication receipt, clinical/allergen clearance or production menu. Full search
through the runtime must independently admit candidate and warning evidence; a
preselected fixture does not establish a general live worker route.
