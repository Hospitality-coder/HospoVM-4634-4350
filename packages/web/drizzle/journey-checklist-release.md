# Journey and checklist release prerequisites

These instructions are for a separately approved release. The preview database and object store are isolated and are not deployment sources.

1. Back up the target database and apply `journey-checklist-preview.sql`. The migration is additive; do not copy preview data or test fixtures.
2. Provision a **private** object-storage bucket for checklist proofs. Disable public access, including anonymous reads and listings. Ensure the configured S3 service identity can upload, HEAD and read proofs. Allow browser `PUT` from the application origin with the `Content-Type` header; verify signed uploads and reads work and unsigned reads fail.
3. In Tigris, configure an enabled object expiration rule for the exact prefix `private/checklist-proofs/` with **90 days**. This applies to all proofs, including uploads that never became attached and photos later replaced or removed. If versioning is enabled, also ensure noncurrent versions expire; do not let deleted proofs remain recoverable indefinitely. Do not replace unrelated lifecycle rules. See [Tigris lifecycle rules](https://www.tigrisdata.com/docs/buckets/object-lifecycle-rules/).
4. Set `CHECKLIST_PROOF_BUCKET` to that private bucket and set `CHECKLIST_PROOF_RETENTION_READY=true` only once its privacy and lifecycle policy have been checked. Do not rotate the bucket name without migrating the objects. The app independently stops granting downloads after 90 days and limits signed links to five minutes or the remaining lifetime, whichever is shorter.
5. Verify one real installed PWA with notifications enabled on a test account before relying on roster alerts. A push service accepting an alert is not confirmation that a device displayed it.
