# Test-only photo retirement cutover
This branch is for a separate POTOK Staging preview. Do not merge this branch or apply the SQL to Production as-is. The staging cutover depends on the earlier staging bootstrap and disables legacy direct photo writes intentionally. Production requires a reviewed migration, client update/compatibility plan, and separate owner approval.
- Local SQL acceptance simulated two accounts, older mutable paths, CAS conflicts, per-file and full album retirement, confirmed path tombstones, owner and service-role permissions.
- Physical deletion uses Storage API only. SQL is for metadata, access control, and confirmation.
- The worker is authenticated by a dedicated server-only secret, needs an approved cron/pg_net configuration, and receives only the pending queue (not arbitrary paths from request bodies).
- No real user photos should be used in testing.
