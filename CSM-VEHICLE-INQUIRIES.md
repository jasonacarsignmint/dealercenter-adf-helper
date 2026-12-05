# CSM 2.0 vehicle inquiries (draft integration)

The existing credit-application route is unchanged. The separate vehicle inquiry
route accepts only general contact and vehicle/request fields, authenticated
from a trusted server-side integration. It is unavailable without a random
server-only CSM_INQUIRY_TOKEN of at least 32 characters; delivery is disabled
unless CSM_INQUIRY_LIVE_ENABLED=true. Do not place the token in browser code,
a public URL, a repository, or logs. Use a secure server-side Wix automation or
server endpoint; confirm how it authenticates before deployment.

Required data fields: submissionId (stable Wix submission ID), requestType
(quote, walkaround, test-drive, carfax, records), firstName, lastName, email or
phone, year, make, model, vin, stockNumber. Optional: trim, price, message,
preferredDate (YYYY-MM-DD), preferredTime (HH:mm or HH:mm:ss; test-drive only).
A trusted server-side caller can provide the token in Authorization: Bearer
or in the mapped integrationToken request field, never as a URL parameter.
Request JSON may be nested under data. Do not send financial application fields.
Dry-run returns delivered:false and never connects to SFTP.

`node --test vehicle-inquiry.test.js` runs without network or real customer data.
Before going live: confirm the new lead source and exact DealerCenter XML mapping;
verify the form's server-side authentication, spam controls, submission
persistence, and permissions; check the existing SFTP directory supports rename;
confirm durable deduplication/reconciliation by submission ID across restarts.
Current in-process duplicate tracking is not durable. Do not automatically retry
ambiguous delivery failures. Perform one explicitly authorized synthetic end-to-end
lead test and confirm it appears against the correct vehicle in DealerCenter.
Keep CSM_INQUIRY_LIVE_ENABLED false until all checks pass.
