# Controlled DealerCenter test (not production)

This branch is separate from the existing production branch and the draft inquiry pull request.
The Render Blueprint adopts only the existing free preview service and references existing SFTP
configuration from the original service within Render. It must be reviewed and approved before
deployment. No secret values are committed. The original credit application service is not
managed by this Blueprint. Automatic sync and deployment should stay off.

The ordinary inquiry route remains dry-run. The controlled test route is disabled unless the
test flag, a newly generated private token, exact authorized normalized sample digest, numeric
vendor ID and existing SFTP settings are configured. Use only the existing synthetic Wix test-drive
record. Obtain the one-process challenge using the server-only Bearer token; send that challenge
with one POST containing the exact authorized sample. Do not place the token in browser code,
a URL, logs, or a repository. The synthetic test has no financing information.

The server consumes the challenge before attempting an upload. A failed or ambiguous upload
must not be repeated until the CRM is reconciled. This is an operator-supervised one-shot gate,
not a persistent production idempotency system. The remote filename is deterministic; upload
a temporary file then rename it to prevent exposing incomplete XML. SFTP acknowledgement
is not confirmation that DealerCenter imported the lead. Verify the marked test record in
DealerCenter before any live forwarding, disarm the test endpoint, and remove temporary
credential copies from the preview. Before production, independently verify host identity,
lead-source mapping, live inventory validation, durable deduplication and retry policy.
