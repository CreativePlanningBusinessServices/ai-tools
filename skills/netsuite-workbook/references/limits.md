# What cannot be done, and what behaves differently

Found by trying it in a NetSuite account, release 2026.2. Messages of the RESTlet that explain themselves
are not repeated.

- [Only in NetSuite's own page](#only-in-netsuites-own-page)
- [Not possible at all](#not-possible-at-all)
- [What the page shows and scripts cannot run](#what-the-page-shows-and-scripts-cannot-run)
- [Where the page differs from a preview](#where-the-page-differs-from-a-preview)
- [What a deploy changes by itself](#what-a-deploy-changes-by-itself)
- [Messages](#messages)

## Only in NetSuite's own page

- **Sharing with single roles, employees or groups.** A definition only has `sharedWithAll`, and a deploy
  removes the single ones from an object that exists.
- Groups other than `{"group": "me"}` in criteria. They can be saved, but scripts cannot run them.
- Datasets that belong to a SuiteApp: `pull` says that SuiteCloud does not export them. A workbook can use
  one as it is, and the RESTlet can describe and run it.

## Not possible at all

- A workbook on a dataset that comes with NetSuite (`stddataset…`). Describe it, save the definition under
  an id of your own, and use that.
- Chart types other than column, bar, line and area. A chart with a `group` in it breaks the page.
- Changing the `id` of an object or the `type` of a dataset. Make a new one and delete the old one.
- Relative days and accounting periods in the filters of pivots and charts. Put them in the dataset.
- Long texts, and formulas of the type `PERCENT`, in pivots and charts.
- Pivots and charts on a dataset whose criteria compare names that somebody typed in on its page ("Custom
  Values"). Neither the page nor a script can show them. The message has a formula that does the same and
  works, to put in the dataset.
- Counting combinations of columns in a measure. Join them in a formula column and count that.
- A formula of the type `CURRENCY`, and `NVL` or `NULLIF` straight on a currency field. Use the type
  `FLOAT` and `NVL(TO_NUMBER({amount}), 0)`.
- Numbers and functions in calculated measures.
- Pivots on a few record types. The message says so; a table works.

## What the page shows and scripts cannot run

Scripts are weaker than NetSuite's page. A preview goes without the part, and says so in a note:

| In the definition | In a preview |
|---|---|
| `"hierarchy": "levels"` sorted by name | not sorted |
| `"hierarchy": "path"` next to a `measureFilter` that compares | names instead of paths |
| `measureFilter` that compares a duration | not filtered |

These stop a preview. Leave the part out to check the rest, then deploy with `--unpreviewed`, and ask the
user to look at the tab:

- One column in two places, such as a row and a column. The same date in different parts (`year` in a row,
  `month` in a column) is fine, and so is the same column inside one `group`.
- A few combinations of calculated measures.
- A pivot with more cells than a script may have; 600,000 still ran in a test. It is enough to preview it
  with one more filter.

After the deploy, "not run after saving" is about the same parts, and about filters of a tab that compare
with a decimal or a duration. It does not mean that something is wrong with the saved tab.

Scripts do not say whether a filter of a saved table compares a record by its id, its name or its path. When
a saved tab finds nothing, a note names what `run` took it for, and `wb pull` shows what is really saved.

Other scripts that run a saved dataset (`query.load`, `workbook.load`) round the limits in its criteria:
7.5 becomes 8 in a pivot, -205.01 becomes -205. This RESTlet works around that, and the page is right too.
If somebody's script returns other numbers than the workbook, that is the first thing to look at.

## Where the page differs from a preview

- **Two groups among the rows (or columns)**: the page sorts only the first. Use one group, or plain
  columns.
- When somebody saves a pivot with a group in the page, the page afterwards only applies the sort of the
  group's first column. Deploying the tab with any change repairs that.
- A relative date shows in the page without its unit, "30" for 30 days ago: NetSuite drops it on every save,
  also its own. In the page's own dialog only days, weeks, months and years ago have one. The result is
  right for all of them.
- A filter with alternatives (`any`, or a list with `null`) can show its first one twice. NetSuite adds
  that on every save; it changes nothing, and a deploy takes the surplus out again.
- The page rounds to the `format` of a measure. A preview has all decimals.
- The page shows a total only where there is a `total`. A preview always has all of them.

## What a deploy changes by itself

- A new link between datasets gets another id. `deploy` writes it into the definition.
- Sharing with single roles and employees is gone (see above).
- Names, labels and titles move into a translation collection, `custcollectiontranslations_…`. The
  definition still shows the texts. NetSuite keeps those collections after the workbook is deleted; they
  do no harm.
- **Changes that NetSuite does not accept are dropped, while SuiteCloud reports success.** That is why
  `deploy` compares afterwards. What it prints as a difference was not saved. Mostly NetSuite ignores the
  whole change, and then your definition stays as you wrote it. When it saved something else, the definition
  now holds that, and what you sent is in `results/<id>.sent.json`. Correct it and deploy again.

## Messages

| Message | Cause |
|---|---|
| `An unexpected SuiteScript error has occurred` or `Invalid or unsupported search` on a preview | NetSuite gives no reason. With a formula in the dataset, it often fails on some of the rows: a division by zero, or `TO_NUMBER` of a text that is no number. Otherwise take out filters, sorts and measures until it runs |
| `SuiteCloud did not export …` | with a text of SuiteCloud behind it: that is the cause, such as an expired login, or an object that NetSuite itself can no longer open. Without one: the object is not there, belongs to a SuiteApp, or the auth id is not an Administrator |
| `… was changed in NetSuite after it was pulled` | somebody saved it in the page, and the lines below say what. `pull --force` gets that version; make your edits again in there. If the last deploy ended with "could not be read back", it is your own change: `pull --force` and go on |
| `SuiteCloud did not report success, so this looks at what NetSuite has now` | the connection broke, or NetSuite refused. The lines after it say whether everything was saved all the same, or what is there now |
| `SuiteCloud reported success, but … is what it was before` | NetSuite found something wrong in the definition and ignored all of it. The cause is among the differences below, often a formula or a filter that it takes for invalid. Change one thing at a time |
| `the last deploy here was stopped before it saw what NetSuite saved of …` | no error: a timeout or a closed terminal ended that command. What is "as it was sent" is done. For what is "not in NetSuite" or "what it was before", deploy again |
| `another workbook.sh (process …) is at work in …` | one command at a time in a folder. In other folders they can run together and take turns with SuiteCloud |
| `… is new, and these ids are shared by all workbooks of the account` | leave `id` out of a new tab |
| `{memo#display} is not valid on …` | `compare` only goes with a field that points to a record, and `path` only with one that has parents |
| `the dry run would do […], but […] was expected` | the object exists already although there is no pull of it, or somebody deleted it. `pull` or `restore` it, and then make the change. On `restore`: it is still there |
| `keychain write failed … already exists` | two calls renewed the login at the same moment. Nothing was sent. Call again |
| `there is no workbook …, or this role cannot see it` | permissions and sharing count for the role of the `netsuite-cli` account as they do for a person with that role. It needs the permission SuiteAnalytics Workbook (level Edit) |
| `Field '…' for record '…' was not found`, although NetSuite has it | it is on another level (`transactionlines.class`, not `class`), or belongs to a feature this account does not have |
