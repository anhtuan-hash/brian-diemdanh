# PEK Admin practice preview
This isolated prototype is intentionally synthetic: no real student names, credentials, snapshots, or remote API calls. It is not the original admin workspace and does not change production authorization or MFA.
- Standalone preview: /admin-demo/index.html. It is public sample content only.
- In the authenticated site, an existing real admin can preview it after the standard MFA gate; a separately provisioned, approved teacher login with the reserved username `pek-demo-admin` and explicit zero attendance permissions may open the mock host. No account has been provisioned by this commit. Verify backend access is denied for the new account before provisioning it.
- The embedded document has an opaque sandbox origin, CSP blocking network connections, no persistence, and reset by reloading the document. The mock is a reimplementation of selected workflows (attendance, schedule, classes, history, reports, archive, permission toggles and time settings), not a complete replica of all production screens.
- The existing Sandbox Admin project and account are untouched. Do not remove real account MFA or live authorization controls.
