# Meridiam production (account 9247635)

Role: `customrole_cp_readonly` ("CP Support (Read Only)"), internal id 1544. SuiteCloud names the account
"Meridiam Fiber, LLC". A client account with no sandbox onboarded: Jon confirmed the client's written approval on
2026-12-14 and chose production only, the existing CPES Support login and browser use the same day.

Support cases come in under CP's customer 441353 ("Meridiam").

Accepted by: Jon Lamb, 2026-12-14 (production deploy, the role on the CPES Support login, `LIST_OTHER_ADDRESS` at
Full as NetSuite adds it on every deploy).

## Survey (2026-12-14)

- 16 subsidiaries (`<subsidiaryoption>ALL</subsidiaryoption>`).
- About 52,000 transactions: vendor bills lead, then custom transactions (NetAsset and NetLease entries), vendor
  payments, journals, invoices, item receipts and expense reports.
- 162 custom record types with "Use Permission List"; 17 custom transaction types (NetAsset and NetLease).
- Four CP RESTlets were already installed (saved search, file cabinet, MR driver, email template).

## Custom records and transaction types

147 record types and all 17 custom transaction types are on the role at View. Left out: the three bank-detail record
types (`customrecord_2663_bank_details`, `customrecord_2663_bill_eft_payment`, `customrecord_2663_entity_bank_details`),
as in WANRack. Not reachable through SDF (listed at the end of `custom-records.txt`): the seven NSAPM setup types and
Activity Code, as in WANRack; the IPT Preference, Invoice Presentation Template and Project 360 Dashboard Preference
types ("not in the account" at validation); and the Business Plan Metrics segment record (`customrecord_cseg_board_metrics`),
which the deploy refused as "Invalid custrecord reference key 1126".

## Deploy (2026-12-14, role internal id 1544)

Six attempts after the segment record was removed; five refused keys (`dropped.txt`). The re-import holds 471 keys;
not at View: `REPO_ANALYTICS` Edit, `LIST_OTHER_ADDRESS` Full (step 11's address write was refused),
`ADMI_LOGIN_OAUTH2`, `ADMI_RESTWEBSERVICES`, `ADMI_APP_DEPLOYMENT` and `ADMI_WORKFLOW` Full. `coreadminpermission`
is on; two-factor is `OFF` on the role.

Role 1544 was added to employee 4 ("CPES Support"), which also holds
Administrator, two Meridiam roles and NetSuite 360. It is the same login Jon used for setup (`meridiam-login`,
`meridiam`, `9247635_M2M`).

## Verification (step 11, 12, 14), as `meridiam-ai`

- Reads work and match the admin alias: transactions (51,999), scripts (992), workflows (35), ScriptNote (115,069).
- Writes refused with `INSUFFICIENT_PERMISSION`: one customer's comments and one address line, each rewritten with
  the value it already had.
- Employees are not visible ("Record 'employee' was not found").
- RESTlets: the saved search, file cabinet and email template deployments are open to all roles; the MR driver is
  Administrator only. Saved search 3455 ran (89 rows), the CP RESTlet folder listed (4 files), an `isOnline`
  rewrite was refused ("You need a higher level of the 'Lists -> Documents and Files' permission").
- SDF as `9247635_AI` through `sdf-read`: 26 workflows listed, `customscript_cp_saved_search_rl` exported.

## Browser (step 13, 2026-12-14)

- `totp-cli` account `netsuite-ai-meridiam` (Jon entered the login's existing authenticator secret, no 2FA reset) and
  vault login `netsuite-ai-meridiam` (saved under the key in Claude's settings).
  The first saved password was wrong (LoginAudit: one `WrongPassword`); the second save prompted twice and matched.
- No single sign-on: neither Administrator nor role 1544 is single-sign-on only, and the home page goes to the
  account's own login page.
- Live through case-triage-agent's `ensureBrowserSession`: "logged in from vault with 2FA, switched to role 1544"
  (LoginAudit: passed 2fa as Administrator, then as CP Support (Read Only)). Two-factor is `OFF` on the role, but the
  login starts in Administrator, which always asks for it.
- The CPES Support login is shared: people sign in with it a few times a week, as Administrator. Administrator must
  be its default role (My Roles, ⋮, Make Default), or the next person lands in role 1544 after a pass. Multiple
  sessions per user: not yet checked (step 2); if off, each agent sign-in signs out whoever is using the login.
- case-triage-agent `config/pilot.json`: browserHost `9247635.app.netsuite.com`, browserLogin role 1544; setup-agent
  rerun (deny rules for the session).

## Logins on Jon's Mac

netsuite-cli `meridiam-login` (browser, Administrator), `meridiam` (certificate, Administrator), `meridiam-ai`
(certificate, role 1544); SuiteCloud `9247635_M2M` (Administrator) and `9247635_AI` (role 1544). Keys under
`~/.config/netsuite-cli/meridiam*` and `~/.suitecloud-sdk/keys/9247635[_AI]/`.
