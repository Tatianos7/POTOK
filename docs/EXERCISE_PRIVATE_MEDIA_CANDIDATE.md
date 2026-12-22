# Workout private media (22 December, draft only)

## Verified read-only on Staging

The `user-exercise-media` private bucket permits JPEG/PNG/WebP/MP4/QuickTime,
with a 50 MiB upload cap; it has no objects at the time checked. Existing
storage RLS allows reads by first path component matching auth.uid(). The
application signs a one-hour URL for every visible file. The signed URL is
not tied to a live session. Staging has the canonical account state and
live auth.sessions required by the candidate.

## Candidate

- A service-only resolver takes **a media ID** and verified caller identity;
  it joins the media row, exact owned object, provider ownership evidence,
  MIME, size, version and ETag. Active, nonanonymous, unbanned canonical
  account and live session are required. No raw caller path or signed URL.
- User-session S3 GET with a bounded 4 MiB Range and If-Match retrieves bytes.
  Each chunk requires exact HTTP 206 / Content-Range / ETag / MIME / size,
  checks a stable revision across chunks and reauthorizes after reading.
  Up to 50 MiB videos take at most 13 sequential chunks; images at most 3.
  A direct full S3 GET can still start while the owner session is active;
  policy rejects a new stale-token GET after revocation. Bytes already
  delivered or a previously authorized in-flight direct transfer cannot be
  retracted. No cached REST or signed URL fallback.
- The draft browser loader opens one selected file at a time, verifies the
  same owner and session before/after, stops on denial, replacement, abort,
  or malformed response, and exposes a session-local blob only after all
  bytes arrive. Video seeking works once the selected file is downloaded.
  Avoids a multi-video album's potentially 450 MiB bulk prefetch.
- The gated UI is wired to both workout card and workout progress album:
  metadata-only list, existing video glyph and explicit photo opening tile
  (no dedicated thumbnails exist; eager full-resolution photos avoided),
  and the selection loader in the full-screen viewer. Close, account
  change, logout, failed loads and unmount cancel/revoke the blob.
  Unavailable media is an error, not deleted. Local draft previews and
  the legacy mode remain unchanged. The new mode has no signed fallback.
  It is enabled only with staging-preview + the exact Stage project +
  VITE_POTOK_EXERCISE_PRIVATE_MEDIA_V1=true; normal web and mobile builds
  stay off. Confirm the photo tile change visually in Staging; if true
  thumbnails are needed, use dedicated small owner-protected derivatives
  rather than eagerly downloading every original. Do not enable the
  policy until the client is deployed. Browser diagnostics no longer
  log owner/path, token subject, raw payload or backend error details.

## Next verification (new scoped authorization)

Use two synthetic Staging owners; upload tiny valid fixtures plus a real
video big enough to cross a chunk boundary, check normal insert, read,
delete and playback and 206 range response. Confirm denied stale-session
range, direct REST/sign and S3 requests, cross-owner access, second owner's
unchanged behavior, no CDN cache HIT, and exact cleanup. S3 metadata in
workout bucket and Range provider behavior have not been verified live.
The existing measurement S3 proof is not a workout video proof.
Check the signed URL lifetime/purge and legacy client compatibility before
making any bucket-wide policies. Gate activation to a staging preview;
verify supported Android and browser formats, CORS (exact approved
origins), slow networks, memory use and real UI lifecycle. Verify no stale
canonical account registrations. Test production metadata separately, no
production mutation authorized. No new paid service or generated S3 key. The local browser test exercises
actual viewer selection/close/retry and chunk loader with a synthetic
transport; it does not validate provider Range or actual video decoding.

## Cohort cutover preparation (exact PR 442 head b57c169f)

Read-only metadata check after temporary diagnostics and cleanup:

- Stage: 0 workout media rows, 0 objects, 21 active canonical accounts
  and 21 nonanonymous Auth users. No existing Stage workout photos/videos
  need to be migrated for the isolated trial. Existing accounts must not
  be enrolled automatically.
- Production: 16 linked rows (13 images, 3 videos); all 16 pass the current
  exact path/owner/version/ETag/MIME/size binding; no linked object missing
  and no foreign workout entry owner/exercise. **15** filenames differ
  from metadata row UUID: this is legitimate before deterministic UUIDv8
  upload identity; do not rename, copy, or insist filename equals row ID.
  One row lacks a workout-entry link and is already hidden by entry-based
  UI. Preserve it; require a reviewed decision before broad enrollment.
  **23 unlinked storage objects** are not safely attributable to a visible
  row; no automatic deletion, publication or guessing a workout entry.
  Production canonical account table is absent. Metadata check does not
  prove byte content/decoding, current access policies, backups or cleanup.
- Both environments currently have legacy path-owner policies. The existing
  Android source uses versionCode 1/versionName 1.0, bundled web mode
  mobile, and the protected exercise flag is deliberately disabled in
  that mode. The actually installed APK build(s) and update uptake are
  unverified. No existing APK should be enrolled or assumed compatible.

The new **Staging-only cohort draft** is
supabase/migration_drafts/20261222_exercise_private_media_stage_cohort_candidate_v1.sql.
It is an alternative to, not an addition to, the original all-owner
candidate. The service-only resolver takes a media ID, verifies enrollment
and real live session, then exact byte metadata. Restrictive policies apply
only to enrolled *callers* and compose with existing owner policies. A
nonenrolled caller continues legacy access; an enrolled caller's old REST
or signed URL request is denied at origin even after logout. Membership
must remain sticky while access protection is needed; revocation, closing,
unknown live state, or an expired session must never turn membership off.
The actual helper's session-independent membership predicate is essential.

The owner-specific enrollment readiness function is metadata-only. It
rejects missing/orphan/duplicate/foreign/unknown object metadata and
null/foreign workout entries, without touching bytes or editing rows.
Call only at enrollment, **not each upload** (uploads precede row attach).
The protected browser build additionally requires an affirmative fresh
own-account enrollment+live-session RPC before listing, uploading,
deleting or opening any media; false, errors or account changes cannot
fall back to legacy or present a misleading empty album.

### Proposed safe deployment order, subject to a separate approval

1. Verify exact Stage schema and common enrollment/live helpers, keep the
   cohort empty, deploy only the staged gateway and scoped exercise rules
   (no all-owner rule). Confirm ordinary legacy access for a separate
   synthetic nonenrolled control. Confirm no Production changes.
2. Enroll only newly authorized synthetic IDs with the common readiness
   gate; never existing accounts or a caller selected through an
   untrusted device-side flag. Start from known-empty media so no prior
   signed URL/CDN object cache can precede the protected path.
3. Build a separate Stage preview with explicit flag and exact Stage
   project, not the normal site or released Android mode. Confirm both
   workout-card and progress screens with real valid image/video uploads,
   open and play, seek, close, reopen, duplicate retry, delete, error
   recovery, stale sessions and other-owner isolation. Confirm enrolled
   old API requests denied and nonenrolled control unchanged; inspect
   exact synthetic object/row inventories and no CDN HIT.
4. The present user exercise delete flow removes row then object, with
   a best-effort restore if storage removal errors. Session revocation
   or uncertain replies can leave an orphan. In the trial verify physical
   object absence independently after each synthetic delete; do not
   claim verified physical deletion from a UI success alone. A durable
   delete/retirement protocol is needed before general release.
5. For any future Android rollout, build/test the actual updated native
   APK with an explicit Stage-only configuration, validate real WebView
   playback (H.264/MP4 and supported formats), memory/network behavior,
   account switching, permission/recovery paths; identify installed APK
   versions and prepare enforceable upgrade behavior first. Existing
   APKs sign one-hour URLs; enabling strict policies for their account
   breaks media access (old saves may persist rows but fail preview).
   Do not enroll them. Browser cache/direct CDN and already issued signed
   links need verified expiry/purge before broad cutover. No client can
   revoke bytes already delivered while authorized.
6. Only after explicit separate approval, a reviewed architecture for
   canonical accounts in Production, legacy/null-entry and orphan
   reconciliation and actual mobile rollout, consider broad protection.
   Keep the 16 linked files and 23 unlinked objects unchanged until
   provenance and retention are independently resolved; do not use
   destructive repair as a cutover shortcut.
