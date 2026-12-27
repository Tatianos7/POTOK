# Preparation reuse (draft, no policy publication)

New independently admitted balance-policy contract `potok-adaptive-balance-policy-v1.1` preserves
the historical v1 decoder, subject bytes and default behavior. It needs a new revision
and trusted policy digest; never change an existing policy row or auto-activate it.

- Partial main or non-anchor carb/vegetable/salad/sauce/extra may occur in two different
  meal compositions on the same day. Complete recipes and beverages retain the old daily
  count. Within one meal no duplicate revision; identical combination of recipe revisions
  is invalid even at different portion quantities.
- The daily two portions both contribute their full quantities and five nutrition axes.
  Repeated preparation counts once per day for the recipe/family/dominant repeat counters.
  At most two consecutive calendar days for the reused preparation. Specialty and
  expensive-meal limits still count actual meals; goal, safety and allergy rules unchanged.
- Manifest-bound role/anchor is used by validators and exact search. There is no client
  permission toggle; only the trusted policy revision enables reuse. Legacy pilot stays pinned
  to its existing 24 complete recipes and old policy. Any staging publication requires
  explicit approval; no production change.
- This is selection/validation support, not a cooking/inventory or storage claim.
  The actual cooked batch, safe storage and shopping conversion remain separate gates.
