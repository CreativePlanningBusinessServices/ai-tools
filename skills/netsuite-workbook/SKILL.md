---
name: netsuite-workbook
description: Use when a task needs to build, change, describe, run or delete a NetSuite SuiteAnalytics workbook or dataset — "make me a workbook of hours by class", "add a pivot / a chart / a column to this workbook", "build a dataset of open invoices", "link these two datasets", "what does this workbook show", "which workbooks use this dataset", a report.nl?workbook=… or dataset.nl?dataset=… link, or a custworkbook…/custdataset… id — in any account where Creative Planning's cp_workbook_rl RESTlet is installed (CP's own accounts or a client's). Also for a pivot over NetSuite data that should NOT be saved. Covers the RESTlet's JSON contract (called via netsuite-cli restlet call), the JSON definition of datasets, tables, pivots, charts and linked datasets, previewing them with real data before anything is saved, and saving workbooks through a scratch SuiteCloud project (bash and jq; no Python or Node).
---

# Datasets and workbooks via the cp_workbook_rl RESTlet

`cp_workbook_rl` is a RESTlet Creative Planning installs into NetSuite accounts, CP's own and
clients' (script/deploy ids are the same everywhere): `customscript_cp_workbook_rl` /
`customdeploy_cp_workbook_rl`. It reads, runs, creates and deletes SuiteAnalytics objects from a JSON
definition. A **dataset** is the query: a record type, its columns and its criteria. A **workbook** shows
one or more datasets in tabs: tables, pivots and charts.

NetSuite has no API that saves a workbook or changes a saved dataset. For those two the RESTlet turns the
definition into a SuiteCloud (SDF) object, and `scripts/workbook.sh` deploys it:

| To do | Use |
|---|---|
| list, describe, run, see who uses a dataset | RESTlet, GET |
| answer a question with a pivot, without saving anything | RESTlet, POST with `"run": true` |
| create a dataset on its own | RESTlet, POST |
| create or change a workbook, change a dataset | `scripts/workbook.sh` |
| delete, and bring back | `scripts/workbook.sh`, which keeps a copy |

**Workbook, saved search or SuiteQL?** For a number you only have to report, `netsuite-cli suiteql` is the
quickest. A saved search is for lists that NetSuite itself has to use: email alerts, reminders, KPIs,
sublists. A workbook is for what people open and explore: pivots, charts, several views of the same data.

## Before the first call in an account

1. **Pick the account.** Every call takes `--account <alias>`, the `netsuite-cli` alias for the
   target account. Never fall back to the CLI's default account: if the user hasn't said which
   account, ask.
2. **Confirm the RESTlet is installed there** (once per account per session):

   ```bash
   netsuite-cli suiteql --account <alias> "SELECT scriptid FROM script WHERE scriptid = 'customscript_cp_workbook_rl'"
   ```

   - One row: go ahead.
   - No rows: it isn't installed. Don't call the RESTlet; ask the user whether they'd like you
     to install it, following "Installing the RESTlet" below.
   - The query itself errors (unknown alias, auth failure): report that error. It says nothing
     about whether the RESTlet is installed.

**Install, redeploy, save, change, delete or restore only after the user says yes for that account.** If the
RESTlet is missing, ask whether they'd like you to install it. If it's there but a call fails because the
deployment is undeployed or not released, report what you found and ask whether to redeploy the package.
An `{error}` the RESTlet itself returns, or a permission error on the calling role, isn't an install
problem and a redeploy won't fix it. A request to look at or design something isn't a yes, neither is a
"do whatever it takes" said before the user knew what would be saved, and a yes for one account isn't a
yes for another. Deploying the package is the only change you make to scripts: never edit a script or
deployment record by hand (UI or API), in any account. Previews save nothing and need no yes.

Define these first. zsh does not word-split `$VARS`, so the helpers are functions. Where every command
starts a new shell, put them in a file and `source` it each time:

```bash
rl() { netsuite-cli restlet call --account <alias> --script customscript_cp_workbook_rl --deploy customdeploy_cp_workbook_rl "$@"; }
wb() { bash "<this skill's base directory>/scripts/workbook.sh" "$@"; }
SP=<session scratchpad directory>/workbooks; mkdir -p "$SP"
```

Answers are JSON. A mistake in a request comes back as `{"error": "…"}` with the place and what is
possible there. Unknown keys are refused, never ignored.

## Look at what is there

```bash
rl --method GET --param list=workbooks --param search=hours      # or list=datasets; search is optional
# → {"items": [{"id": "custworkbook_example_time", "name": "Example: time"}], "count": 1}
rl --method GET --param id=custdataset_example_time               # the whole definition, and the type of each column
rl --method GET --param id=custworkbook_example_time              # an overview: tabs, rows, columns, measures, filters
rl --method GET --param id=custworkbook_example_time --param run=T --param "tab=Hours per month" --param pageSize=100
rl --method GET --param id=custdataset_example_time --param usedBy=T   # the workbooks, tabs and columns that use it
```

- `id` is the script id. A link `report.nl?workbook=…` or `dataset.nl?dataset=…` holds either that or
  a number; for a number, find the name on the list.
- The overview of a workbook is what scripts can see. For everything in it (formats, labels, colours), use
  `wb pull`.
- Only objects that the role of the `netsuite-cli` account can see are on the list. `std…` ones come with
  NetSuite: they can be described and run, not changed.
- `usedBy` opens every workbook of the account, so it takes a minute or more. Workbooks that scripts cannot
  open, or did not get to in time, are in `unchecked`: `wb pull` each into a folder of its own, or ask the
  user to look. A tab without `columns` uses the dataset, but scripts cannot tell which of its columns.
  `hidden` means that the role does not see other people's workbooks; only an Administrator or a role with
  the permission Analytics Administrator does.

**Results.** `pageSize` is 5 to 1000 (1000 without it), `pageIndex` starts at 0, and `hasMore` says whether
there is another page.

- Datasets and tables: `{"columns": […], "items": [{"employee": {"value": 12, "text": "Kim Lee"}, "hours": 7.5}]}`.
- Pivots and charts: `{"rows": ["class"], "columns": [], "measures": ["hours"], "items": [{"row": ["Services"], "values": {"hours": 120.5}}]}`.
  - The measures of a definition go by their `id`, those of a saved tab by what they are: `SUM of hours`.
  - `row`, and `column` when the tab has columns, are paths from the outermost level in. A shorter path
    is the subtotal of what is below it and `[]` the grand total. These totals are always there, also when
    the tab does not show them, so never add up all items.
  - The columns of a group are a list inside the path: `[[2026, 1]]`.
- **Read `notes`.** They say what is different from what NetSuite's own page shows.

## Answer a question without saving

```bash
rl --method POST --data @"$SP/question.json"
```

```json
{
  "run": true,
  "tab": {
    "type": "pivot", "name": "Question", "dataset": "custdataset_example_time",
    "rows": [{"column": "class"}],
    "measures": [{"id": "hours", "column": "hours", "aggregation": "sum"}],
    "filters": [{"column": "trandate", "operator": "WITHIN", "values": [{"range": "LAST_MONTH"}]}]
  }
}
```

`dataset` can be a saved one. For one that is not, send its definition along next to `tab`:
`"datasets": [{"id": "custdataset_question", "name": "Question", "type": "timebill", "columns": [{"field": "class"}, …]}]`.
To run only a dataset, send `{"run": true, "dataset": {…}}`. A pivot with nothing but `measures` returns one
item, the total.

## Create a dataset on its own

```bash
rl --method POST --data @"$SP/dataset.json"      # {"dataset": {"id": "custdataset_…", "name": …, "type": …, "columns": […], "criteria": …}}
```

Run it first (`"run": true` in the same body), then post it without `run`. Always give it an `id` that
says what it is, in the naming convention of the account: it can never change. A few things scripts would
save wrongly, such as limits with decimals or durations and sharing with everyone. Those are refused here;
save such a dataset with `workbook.sh`.

## Create or change a workbook

Everything happens in a folder: one workbook with its datasets, or datasets alone. This needs a
SuiteCloud login for the same account with the Administrator role
(**REQUIRED SUB-SKILL** if there is none yet: `suitecloud-cli`).

```bash
suitecloud account:manageauth --list                                   # the auth ids on this machine
wb init "$SP/time" --authid <auth id> --account <alias>                # refuses two different accounts
wb pull "$SP/time" custworkbook_example_time                           # only to change what exists
```

**Run `deploy`, `delete` and `restore` with a timeout of 10 minutes.** Most take one or two, and a check of all
workbooks takes longer in a big account. If one is stopped all the same, no harm is done: NetSuite finishes
what it was sent, and the next command in that folder waits for that, looks at what was saved, and says so.

1. **Write the definition.** One file per object in `definitions/`, named after its id:
   `custdataset_example_time.json` holds `{"dataset": {…}}`, `custworkbook_example_time.json` holds
   `{"workbook": {…}}`. **Read `references/definition.md` first**: it has complete examples to start from
   and every key. A dataset that is already saved needs no file here; refer to it by its id.
2. **Preview.** `wb preview "$SP/time"` runs every tab with real data, or only the ones you name:
   `wb preview "$SP/time" "Hours per month"`. It prints how many rows there are (for pivots and charts:
   cells, with the totals), the notes and the first two items, and which saved tabs are no longer in the
   definition. `results/` has the first 1000 of each. Nothing is saved.
3. **Check the numbers** (next section), then show the user what it will look like: the tabs with their
   rows, columns and measures, and a few results as a table. Ask two things here: the yes, and **who should
   be able to open it**. A new object belongs to the user of the `netsuite-cli` account, and besides them
   only Administrators can open it. `"sharedWithAll": true` in the workbook opens it to everyone with access
   to workbooks, together with its datasets; each of them only sees the records their own role may see.
   Sharing with some roles or people can only be done in NetSuite's page, after the deploy.
4. **Deploy.** `wb deploy "$SP/time" --expect Create`, or `--expect Update` as soon as anything that exists
   changes, also when the rest is new. It refuses tabs that were not previewed since they or their dataset
   changed, and objects that somebody changed in NetSuite since the pull; it lists those changes. Afterwards
   it exports everything again, compares that with what was sent, runs the saved tabs, and says so when they
   return something else than the preview did. Read all it prints: exit code 1 after "deployed" means that
   NetSuite did not save exactly what was asked for, or that this could not be checked. The text says which.
   From then on the files in `definitions/` hold what NetSuite saved.
5. **Give the user the link** that `deploy` prints after "open it:". The same after every change.

Changing something: `pull`, edit the files, and the same steps. Tabs that do not change stay exactly as
they were saved. Keep the `id` of every tab: a tab without one only counts as the saved one when its name and
type are still the same. Otherwise it is a new tab, and the saved one, now gone from the file, is removed.

- **A copy** of a workbook is its definition with another `id`, in a folder of its own. Its tabs and links get
  new ids by themselves, and it can use the same datasets without files for them.
- `pull` lists what a definition has no words for as "not in the definition". It stays as long as that tab
  does not change. Otherwise `deploy` refuses, and `--accept-losses` drops it: tell the user what goes first.
- `deploy --force` overwrites what somebody else changed in NetSuite. Show the user the list of changes and
  ask. What NetSuite had is kept in `overwritten/`; to go back to it, copy the .json files from there to
  `definitions/` and deploy them.
- One command at a time in a folder. In different folders they can run together.
- **Changing a dataset changes every workbook that uses it.** Look at `usedBy` first, and name those
  workbooks when you ask.
- **A column that a workbook uses** can only go, or become another field under the same alias, together with
  that workbook: put both in one folder, change both files and deploy once. `deploy` refuses it while tabs
  elsewhere use the column, and names them.
- Sharing with single roles or people is lost when a deploy changes an object, and only the UI can set it
  again. Say so before the deploy. `sharedWithAll` stays.
- `--unpreviewed` is for tabs that NetSuite's scripts cannot run, which the preview says
  (`references/limits.md`). Then ask the user to look at the tab in NetSuite.
- Every export starts with Oracle's advice not to change the definition by hand. There is no other way to
  save a workbook from outside the UI. The RESTlet writes what NetSuite's own editor writes, and the
  comparison after the deploy is there because NetSuite reports success even when it ignored a part.

## Check the numbers

A workbook that runs is not yet right. Before you show it, compare at least one total with SuiteQL over the
same period. For the total of a long table, run a pivot on its dataset with nothing but `measures`. For a few
rows of a big pivot, run that tab with one more filter. And look for these; none of them is an error anywhere:

- **Transactions: one row per line as soon as any `transactionlines…` field is used**, also in the criteria.
  - Every transaction has a main line with its total, and often tax lines. Without
    `{"field": "transactionlines.mainline", "operator": "IS", "values": [false]}` the net amounts of a
    transaction add up to zero. Usually `transactionlines.taxline` has to be `false` too.
  - A header amount such as `foreigntotal` is repeated on every line, and its sum is too high. Count
    transactions with `countDistinct`. For one row per transaction use no line field at all, or `mainline`
    `IS [true]`.
  - Revenue is negative there: credits are. Turn it around with a formula column.
- **Not in the books yet**: a `transaction` dataset also has orders, quotes, and invoices that wait for
  approval. `{"field": "posting", "operator": "IS", "values": [true]}` leaves them out. Tell the user which of
  the two the numbers are.
- **A join from the other side** (`customer<timebill.hours`) repeats the record for every match, with the
  same effect on sums.
- **Names find nothing** where a list has texts as ids: `["Invoice"]` instead of `["CustInvc"]`.
- **Children are not included** in datasets and tables. Use `"compare": "path"` with `START_WITH` in the
  dataset, or filter in the pivot with `includeChildren`.
- **`count` skips empty values.** Count `id` for the number of rows.
- **A month has no year.** Put `year` and `month` in a group, or limit the tab to one year.
- **Linked datasets**: numbers only meet on linked columns. With other rows, one of the datasets ends up on
  an empty row. A value that only one of them has is there too, without the other's numbers.
- **Currencies**: a plain sum of amounts in several currencies means nothing. Use `convertTo` or
  `consolidate`.

## Delete, and bring back

```bash
wb delete "$SP/time" custworkbook_example_time
wb restore "$SP/time" custworkbook_example_time
```

Name what would go and whose it is (`owner` in the pulled definition is an employee's internal id), and
ask. `delete` exports the object to `deleted/<id>/` first. It refuses a dataset that a workbook uses:
NetSuite would delete that without a word, and the workbook would stay broken for good. When it names
workbooks that it could not check, look at those in NetSuite, and run it again with `--force` only if none
of them uses the dataset.

`restore` deploys the newest export as it is, under the same ids, together with the datasets of a workbook
if those are gone too. That also works when somebody else deleted the object after the last pull or deploy.
It only brings back what is gone; to undo a change, put the old values into the definition and deploy that.
Only sharing with single roles or people does not come back. All of this needs the folder, so put one that
may still be wanted somewhere safer than a scratchpad.

The RESTlet can delete too (`rl --method DELETE --param id=… --data '{}'`, and the `--data` is needed), but
it keeps no copy.

## When something fails

`references/limits.md` has what NetSuite's page does and scripts cannot, what neither can, and messages
with their causes. In short:

- "An unexpected SuiteScript error" on a preview: NetSuite does not say what is wrong. Leave out filters,
  sorts and measures one by one. If the tab is right, it may still work in the UI.
- A wrong field: the message names it. `netsuite-cli describe <record> --account <alias>` lists the fields
  of a record. SuiteQL has the same field ids, so a small query is a quick test.
- A preview of a pivot is refused as too large: preview it with an extra filter, then take that out again
  and deploy with `--unpreviewed`.

## Installing the RESTlet — only after the user says yes

The RESTlet ships in an SDF package in the `ai-tools` repo, `netsuite/restlets/`, together with
the other CP RESTlets. This skill is a symlink into that clone, so the package is two levels up
from the skill's real path:

```bash
cd "$(cd "<this skill's base directory>" && pwd -P)/../../netsuite/restlets" && pwd -P && ls INSTALL.md
```

Read `INSTALL.md` there before you ask the user about installing, then follow it step by step. It
gives the question to ask, then the SuiteCloud CLI steps that install, upgrade or repair the package
and verify the result. No `INSTALL.md` there: ask the user where their `ai-tools` clone is.

## Maintaining this skill

Source: CP's private `sdf-creative-planning` repo, `src/RESTlet/cp_workbook_rl.ts` and
`src/netsuite_modules/workbook-serializer/`, with tests under `__tests__/workbook/`. The design spec there,
`docs/superpowers/specs/2026-12-31-netsuite-workbook-design.html`, says how to check a new fact about
NetSuite's format. Shipped here via `netsuite/restlets/sync.sh`; `tests/workbook.test.sh` tests the script.
