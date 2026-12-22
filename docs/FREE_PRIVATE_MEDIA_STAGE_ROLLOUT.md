# Free: protected media rollout (22 December, draft only)

## Evidence and bounds

The one-off hosted Staging measurement probe proved the S3 **user JWT**
session path, not cached REST: both old sessions lost GET after global
logout, stale upload failed, another user kept working. Temporary policies,
objects and rows were removed; no live policy/route currently enabled.
All three new clients are explicit opt-in Staging preview only. No APK or
Production flag; no service-role/secret key in frontend. S3 uses the already
existing legacy public anon JWT through server env POTOK_S3_LEGACY_ANON_KEY,
not generated S3 credentials. No paid component.

Read-only aggregate inventory:
- Stage: 0 current measurement asset references and 0 nonempty legacy days.
  Recipe bucket 0; workout bucket 0. No user media contents inspected.
- Production: 16 referenced measurement objects, none invalid by owner,
  metadata, ETag and version check. One legacy-only date contains exactly
  one inline image in the old history table. Preserve and reconcile it
  with consent before activating gateway-only reads; do not silently hide it.
  Canonical closure accounts table absent in Production.
- Production: 3 recipe path references, 3 recipe objects, 0 inline recipe
  images. Workout: 16 live references, all present, 39 physical files,
  including 23 with no reference in current workout-media table. Do NOT
  delete those files automatically: independently establish ownership,
  restore/retention obligations, other references and upload retry state.
- Already issued, potentially cached signed links may remain readable
  until invalidated/expired; user bytes already delivered cannot be recalled.
  No claim of complete Free account erasure or backup restore based on this.

## Test deployment sequence, separately authorized

1. Recheck exact Stage schema, current prior policy hashes, canonical active
   account registration, bucket metadata and candidate migration prerequisites.
   Stage only. Use synthetic A/B, temporary photos/video only. No real data.
2. Install read-grant RPCs (service-role only) and explicit Stage-only function
   candidates, exact allowed preview origin, without changing production.
   Current measurement candidate in function_drafts, recipe and workout
   candidate likewise deliberately outside auto-deploy directories. The
   browser flags are disabled by default; activate only an isolated preview.
3. Exercise normal UI: measurement upload original + thumb, save/load, old
   and new, delete/retirement; recipe image upload/replace/delete and local
   draft; workout photo and a playable video crossing 4 MB chunk boundary,
   open individual item, playback/seek, close/reopen, edit/delete. Simulate
   transient failures: no stale fallback, no lost confirmed data, clear error,
   pending local work retained. Preserve actual prior records.
4. Compose restrictive policies with existing owner/immutable/queue policies,
   initially only synthetic identities/objects and hard TTL (no broad install
   until approved). Verify S3 operation classifier and regular upload/
   upsert/list/delete metadata paths, actual range 206 and ETag, both old
   A sessions after global logout, no stale signing/direct REST/S3 read or
   writes, B unchanged, provider CDN status. Include recipe metadata/legacy
   inline cases and session-level owner gating. Clean all temporary objects
   and rules; independently verify exact rollback.
5. Before permanent activation, reconcile the legacy measurement record
   without losing history, validate upload/replacement races and object
   references, verify Android/device support and expiry/purge of old signed
   links. Production canonical registration/schema and migration need
   independent approval. Full account deletion and managed restore remain
   separate gates; no broad writes or production release in this packet.
