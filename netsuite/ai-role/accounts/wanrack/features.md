# WANRack production (Gateway Fiber, account 8018999)

Role: `customrole_cp_readonly` ("CP Support (Read Only)"), internal id 1704. The sandbox (`accounts/wanrack-sb/`)
was done first. SuiteCloud names the account "Gateway Fiber". A client account: Jon confirmed the client's
written approval on 2026-12-09 and approved the production deploy, the role on the login and the RESTlet
package the same day.

Support cases come in under CP's customer 441390 ("WANRack LLC").

## Survey (2026-12-09)

- 16 subsidiaries (`<subsidiaryoption>ALL</subsidiaryoption>`).
- About 309,000 transactions. In 2026: custom transactions (Fixed Assets, NetAsset and NetLease entries) lead,
  then vendor bills, journals, vendor payments and expense reports.
- 200 custom record types with "Use Permission List" (the sandbox has 15 approval-workflow types production
  doesn't, and production has 4 the sandbox doesn't); the same 23 custom transaction types.
- Four CP RESTlets were installed; the package added the PDF template RESTlet and updated the others on
  2026-12-09, and `verify.sh wanrack` passed.

## Custom records and transaction types

158 record types and all 23 custom transaction types are on the role at View. Left out, as in the sandbox: the
five bank-detail record types, Charted OCR Settings (holds an OCR API token) and Automate License Key. 35 record
types are not reachable through SDF (listed at the end of `custom-records.txt`).

## Deploy (2026-12-09, role internal id 1704)

10 attempts, the same nine refused keys as the sandbox (`dropped.txt`). The re-import holds 505 keys; not at View:
`REPO_ANALYTICS` Edit, `LIST_OTHER_ADDRESS` Full (step 11's address write was refused), `ADMI_LOGIN_OAUTH2`,
`ADMI_RESTWEBSERVICES`, `ADMI_APP_DEPLOYMENT` and `ADMI_WORKFLOW` Full. `coreadminpermission` is on; two-factor
is `OFF` on the role.

Role 1704 was added to employee 2221 ("CPES Support-1"), which also holds Administrator, two Gateway Fiber roles
and NetSuite 360.

## Verification (step 11, 12, 14), as `wanrack-ai`

- Reads work: transactions (all 309,268, the same as the admin alias), scripts (1,681), workflows (69),
  ScriptNote (420,925), customers.
- Writes refused with `INSUFFICIENT_PERMISSION` ("Lists -> Customers"): one customer's comments and one address
  line, each rewritten with the value it already had.
- Employees are not visible ("Record 'employee' was not found").
- RESTlets: saved search 131 ran (43 rows), the CP RESTlet folder listed, an `isOnline` rewrite was refused.
- SDF as `8018999_AI`: 60 workflows listed, `customscript_cp_saved_search_rl` exported.

## Browser (step 13, 2026-12-09): past single sign-on

- `totp-cli` account `netsuite-ai-wanrack` and vault login `netsuite-ai-wanrack` are saved. Opening any app page
  without a session redirects to the client's Microsoft login (`login.microsoftonline.com/…/saml2`). Neither
  Administrator nor role 1704 is single-sign-on only, so the account's own login page still takes a password.
- `agent-browser auth login` opens the vault login's saved URL before filling unless given `--url`, and the saved
  home page bounced to Microsoft. case-triage-agent #21 passes the open login page as `--url`. (The vault login's
  saved URL is `system.netsuite.com/pages/customerlogin.jsp`, from an approach #21 replaced; it no longer matters.)
- After a trusted-device login as Administrator, switching to role 1704 lands on the login page; #21 signs in again
  there, which lands in role 1704.
- Live with #21, from a brand-new browser profile: Microsoft redirect, account login page, two-factor (the code field
  took about 6 seconds to render), then "logged in from vault with 2FA, switched to role 1704". The employee list
  was refused.

- Administrator is CPES Support-1's default role (My Roles), and the account allows multiple sessions per user, so
  the agent's browser doesn't sign anyone out (Jon, 2026-12-09).

## Logins on Jon's Mac

- Admin: `wanrack-login` (browser), `wanrack` (M2M) and SuiteCloud `8018999_M2M`, employee 2221 with Administrator.
- Agent: `wanrack-ai` (M2M) and SuiteCloud `8018999_AI`, employee 2221 with role 1704.
