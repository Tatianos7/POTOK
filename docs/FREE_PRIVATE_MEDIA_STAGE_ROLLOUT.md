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

## Cohort cutover candidate (22 December, second package)

The later combined real temporary Stage probe passed: progress and recipe
photos (including replace), valid 4,194,561-byte MP4 across two S3 ranges,
two revoked A sessions and unaffected B, exact synthetic object/row cleanup
and original policy inventory restored. No permanent Stage route installed.
GitHub draft #442 ran all web and five original Android checks successfully.

**Do not install the older all-user policies.** The new Stage-only plan
`scripts/security/private-media-stage-cohort-plan.mjs` composes four reviewed
draft SQL files into one transaction, with an initially empty, private cohort.
It cannot target any project other than Staging. Enrollment is sticky,
independent of live-session validity. The only browser RPC returns the current
caller's enrollment AND live-session status, never an owner list. Protected
preview fails closed on unknown/unenrolled/revoked access; ordinary flag-off
web/APK remains unchanged. The scope is two new explicitly marked synthetic
users, with no active sessions at enrollment, no existing real accounts.
Readiness blocks unknown/inline/orphan/missing files and checks ownership,
paths, metadata and bindings. Blank legacy placeholders are allowed;
nonempty inline images are not silently discarded. The seven measurement table
triggers also fence SECURITY DEFINER legacy write RPCs for enrolled stale
sessions (the real Stage replace/ack functions previously check auth.uid()
but not the live session). The album-revision table is also guarded because even an empty legacy replace call advances its revision. SQL and the initial empty-cohort rollback are
locally verified; rollback deliberately refuses once enrollment exists.

Stage trial approval/sequence:
1. Update only existing draft PR #442, run web and Android CI. New
   `media-preview` matrix mode uses an isolated `.mediatrial` application ID,
   Stage-preview flags, synthetic public key and synthetic Android WebView
   fixture. It is not the installed production app, nor a live-Stage device
   test; no artifact for real users or release deployment in this lane.
2. Select exact isolated Vercel Stage origin, use existing verified public
   legacy anon JWT (not service role, no paid key), and prepare the three Edge
   bundles through the plan builder; exact CORS origins only. Optional
   `https://localhost` is Android WebView's origin, not proof of client
   identity. Cohort + live session is the server authority. Do not copy
   provider keys into GitHub or production.
3. Recheck Stage schema, original storage/metadata policy inventory, and
   zero permanent cohort; install the empty schema/policies, verify all
   existing Stage accounts retain their old path and no new grants expose
   data. Deploy three exact Stage routes. No enrollment yet. Build isolated
   test preview with actual Stage public config *only after approval*.
4. Create two fresh, marked synthetic identities, canonical registration
   and exact trial ID. Seed old-format synthetic canonical measurement
   original/thumb through authenticated upload only if desired; never sign
   or read through cached legacy route before enrollment. Revoke their
   sessions, verify zero sessions, metadata readiness, then atomically enroll.
   A new login can use protected preview. Normal existing Stage accounts
   remain non-enrolled. Test upload/download/replace/delete and compare two
   active sessions and second account. Test actual Android trial build,
   old enrolled APK denied (expected), nonenrolled APK unchanged, no stale
   signed path. Keep synthetic trial fixtures only with consent; no real media.
5. Pre-enrollment rollback removes only newly created rules, functions and
   empty cohort table. Once enrolled, never remove membership to restore old
   access. If blocked, leave cohort restrictions in place and stop route/app
   rollout; separately authorize safe synthetic cleanup and session closure.

New production read-only metadata findings: there are 4 nonempty inline
photo slots across three old measurement stores (current: 2, measurement
history: 1, photo history: 1). These may refer to the same image; no content
was accessed and no deduplication can be assumed. 16 canonical progress
objects remain valid. All 3 recipe objects are valid/current. All 16 linked
workout objects match resolver metadata (13 image/3 video); 1 legacy row
has no workout entry, 23 objects have no current workout-media row.
Retain everything pending explicit reconciliation, not automated deletion.
An old installed production APK cannot safely stay on the old access path
after being enrolled. Before general release require compatible update,
verified old URL invalidation (expiry alone does not evict cached entries),
owner-specific migration/retirement proof, and actual Android device test.
Recipe row deletion may leave a file; implement durable deterministic
retirement with metadata/physical readback before claiming deletion.
No account erasure or managed backup restore claim based on this package.
