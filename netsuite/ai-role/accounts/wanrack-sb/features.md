# WANRack sandbox (Gateway Fiber, account 8018999_SB1)

Role: `customrole_cp_readonly` ("CP Support (Read Only)"), internal id 1710. Sandbox, done before production
(`accounts/wanrack/`). SuiteCloud names the account "Gateway Fiber". A client account: Jon confirmed the
client's written approval (role, certificate logins, browser login, SuiteCloud access) on 2026-12-09 and
approved the sandbox deploy, the role on the login and the RESTlet package the same day.

Support cases come in under CP's customer 441390 ("WANRack LLC").

## Survey (2026-12-09)

- 16 subsidiaries, so the header keeps `<subsidiaryoption>ALL</subsidiaryoption>`.
- About 171,000 transactions. In 2026: custom transactions (Fixed Assets, NetAsset and NetLease entries)
  lead, then vendor bills, vendor payments, expense reports and journals.
- 583 custom record types, 211 of them "Use Permission List"; 23 custom transaction types.
- Four CP RESTlets were installed; the package (`netsuite/restlets`) added the PDF template RESTlet and
  updated the others on 2026-12-09, and `verify.sh wanrack-sb` passed.

## Custom records and transaction types

193 record types and all 23 custom transaction types are on the role at View.

- Left out: Company Bank Details, Bank Details, Bill EFT Payment Information, Transaction Bank Details (ALF) and
  Entity Bank Details (FI) (bank account details); Charted OCR Settings (`customrecord_sw_settings`, holds an OCR
  API token); Automate License Key.
- Not reachable through SDF ("not in the account"), 34 record types: listed at the end of `custom-records.txt`.

## Deploy (2026-12-09, role internal id 1710)

`view-role.py deploy` took 10 attempts (`dropped.txt`, the same nine keys as SageView). The re-import holds 515
keys. Not at View: `REPO_ANALYTICS` Edit, `LIST_OTHER_ADDRESS` Full (added by NetSuite as usual; step 11's address
write was refused), `ADMI_LOGIN_OAUTH2`, `ADMI_RESTWEBSERVICES`, `ADMI_APP_DEPLOYMENT` and `ADMI_WORKFLOW` Full.
`coreadminpermission` is on; two-factor is `OFF` on the role.

Role 1710 was added to employee 2221 ("CPES Support-1"), which also holds Administrator and the GWF roles.

SuiteCloud rejects a certificate id that starts with `-` ("Value is expected here instead of …", with or without
`=`). The first SuiteCloud certificate got such an id; it was revoked and a new one uploaded.

## Verification (step 11, 12, 14), as `wanrack-sb-ai`

- Reads work: transactions (all 171,108, the same as the admin alias), scripts (1,522), workflows (60),
  ScriptNote (18,182), customers.
- Writes refused with `INSUFFICIENT_PERMISSION` ("Lists -> Customers"): one customer's comments and one address
  line, each rewritten with the value it already had. A customer with no email fails earlier with "Please enter
  value(s) for: Email", which proves nothing; the check needs a customer that has one.
- Employees are not visible ("Record 'employee' was not found").
- RESTlets: saved search 966 ran (870 rows), the CP RESTlet folder listed, and an `isOnline` rewrite was refused
  ("Lists -> Documents and Files").
- SDF as `8018999_SB1_AI`: 51 workflows listed, `customscript_cp_saved_search_rl` exported.

## Browser (step 13, 2026-12-09)

- Jon copied the login's authenticator secret into `totp-cli add netsuite-ai-wanrack-sb` and saved vault login
  `netsuite-ai-wanrack-sb` (with the settings key, after `agent-browser close`).
- The first `ensureBrowserSession` stopped with "unexpected page after login": the two-factor page
  (`loginchallenge/entry.nl`) had not rendered its code field yet. The second run returned "logged in from vault
  with 2FA, switched to role 1710"; the employee list was refused.

- Administrator is CPES Support-1's default role (My Roles), and the account allows multiple sessions per user, so
  the agent's browser doesn't sign anyone out (Jon, 2026-12-09).

## Logins on Jon's Mac

- Admin: `wanrack-sb-login` (browser), `wanrack-sb` (M2M) and SuiteCloud `8018999_SB1_M2M`, employee 2221 with
  Administrator.
- Agent: `wanrack-sb-ai` (M2M) and SuiteCloud `8018999_SB1_AI`, employee 2221 with role 1710.
