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
