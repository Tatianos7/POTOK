# Photo retirement rollout (POTOK Free)

Test proof: Staging accepted the immutable-path cutover. Real two-account Storage API and exact-build mobile-viewport UI tests proved partial replacement, stale write denial, whole album deletion for both legacy and immutable paths, private preview revocation, and server cleanup after closing the client. No real photos were used.

## Production sequence (requires explicit owner authorization)
1. Inspect Production schema/permissions and only aggregate photo metadata; confirm exact current repository master and no unexpected migration. Do not expose user photo contents.
2. Publish the compatible frontend after CI passes. The new web/mobile client uses private authenticated previews and the legacy mutation path only while the exact capability RPC is absent. A false or failed response blocks mutations rather than falling back after activation. Verify working website and rollback path before database cutover.
3. Deploy the reviewed worker to Production, verify its gateway and dedicated secret authentication, provision a separate server-only secret in Edge Secrets and Vault, and prepare Cron. The worker must target only the production project's own queue; do not copy staging secrets.
4. Insert the project-specific pg_net/Cron setup into the reviewed cutover transaction after confirming the existing extension permissions. Only start the capability RPC when background cleanup is ready. Set cron to run once per minute only when pending rows exist; there is no paid service to subscribe to.
5. Apply production-cutover-review.sql as one reviewed transaction, including job setup. It adds queue/tombstones, protects immutable paths, revokes old direct photo writes, validates exact owner-owned files, and atomically retires prior known paths. Validate grants, active-file metadata totals and background worker health. Never SQL-delete storage.objects; use Storage API only.
6. Existing pre-release Android APKs and stale browser tabs can still read photos, but must update/reload before saving/deleting photo albums after cutover. Nutrition, training, authentication, and measurement data are not changed by the cutover. Do not publish a new APK without separate approval.
7. For post-cutover incidents, pause photo mutation capability (return false) and roll forward; do not re-enable mutable writes or remove confirmed path tombstones while the worker is active. The worker can safely drain already-pending paths when new mutations are paused. Do not claim instant deletion of third-party cached copies or backups.

The SQL review file is deliberately outside auto-applied migration directories. The actual Production migration must be recorded with exact preflight and owner approval. Do not merge the earlier test-only preview branch, which has a preview-specific build command.

Only synthetic photo data may be used for testing; Production verification should use metadata and authorized test data, not inspect or modify existing photos.
