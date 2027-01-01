---
name: netsuite-pdf-designer
description: Use when a task needs to view, preview, validate, edit, redesign, or create a NetSuite Advanced PDF/HTML template — a template URL (pdftemplate.nl?id=…), id, scriptid (CUSTTMPL_…/STDTMPL…) or name, "what does this invoice PDF look like", "move the PO number", "add a column to the statement", "build a new invoice template", "a PDF of this saved search", "a printout for this custom record", "will this render in NetSuite?" — in any account where Creative Planning's cp_pdf_template_rl RESTlet is installed. Covers the RESTlet's JSON contract (called via netsuite-cli restlet call), previewing the real PDF against a real record or saved search results, NetSuite's FreeMarker and the BFO HTML/CSS subset, a local validator, and saving or creating templates through a scratch SDF project (bash, awk, jq, xmllint; no Python or Node).
---

# Advanced PDF/HTML templates via the cp_pdf_template_rl RESTlet

`cp_pdf_template_rl` is a RESTlet Creative Planning installs into NetSuite accounts, CP's own and
clients' (script/deploy ids are the same everywhere): `customscript_cp_pdf_template_rl` /
`customdeploy_cp_pdf_template_rl`. It describes a template with its source, renders a saved or
draft template to a PDF plus NetSuite's merged markup against a real record, and backs a template
up to the File Cabinet. **It never writes templates**: NetSuite has no API for that, so saves and
new templates deploy through a scratch SuiteCloud (SDF) project with `scripts/sdf-template.sh`.

## Before the first call in an account

1. **Pick the account.** Every call takes `--account <alias>`, the `netsuite-cli` alias for the
   target account. Never fall back to the CLI's default account: if the user hasn't said which
   account, ask.
2. **Confirm the RESTlet is installed there** (once per account per session):

   ```bash
   netsuite-cli suiteql --account <alias> "SELECT scriptid FROM script WHERE scriptid = 'customscript_cp_pdf_template_rl'"
   ```

   - One row: go ahead.
   - No rows: it isn't installed. Don't call the RESTlet; ask the user whether they'd like you
     to install it, following "Installing the RESTlet" below.
   - The query itself errors (unknown alias, auth failure): report that error. It says nothing
     about whether the RESTlet is installed.

**Install, redeploy, save or create only after the user says yes for that account.** If the
RESTlet is missing, ask whether they'd like you to install it. If it's there but a call fails
because the deployment is undeployed or not released, report what you found and ask whether to
redeploy the package. An `{error}` the RESTlet itself returns, or a permission error on the calling
role, isn't an install problem and a redeploy won't fix it. A request to view or edit a template
isn't a yes, neither is a "do whatever it takes" said before the user knew an install or save was
needed, and a yes for one account isn't a yes for another. Deploying the package is the only change
you make to scripts: never edit a script or deployment record by hand (UI or API), in any account.

Define a helper and a work folder once per shell (zsh does not word-split `$VARS`, so the helper
is a function; `$SP` is the session scratchpad folder, `$PD` this skill's real path):

```bash
rl() { netsuite-cli restlet call --account <alias> --script customscript_cp_pdf_template_rl --deploy customdeploy_cp_pdf_template_rl "$@"; }
SP=<session scratchpad directory>/pdf-designer; mkdir -p "$SP"
PD="$(cd "<this skill's base directory>" && pwd -P)"
NS_HOST=$(netsuite-cli account list | jq -r --arg alias <alias> '.accounts[] | select(.alias == $alias) | .accountId | ascii_downcase | gsub("_"; "-")')
```

`NS_HOST` is the account's UI host prefix (`1234567_SB1` → `1234567-sb1`). If it comes back empty,
the alias is wrong; stop and check it rather than linking a guessed host.

## How NetSuite renders PDF templates

- A template (`advancedpdftemplate`: id, scriptid, name, printtype, trantype, preferred, inactive)
  is FreeMarker 2.3.34 over BFO Report Generator XML. FreeMarker merges first, then BFO parses the
  XML and draws the PDF. Syntax and roots: `references/freemarker.md`. Supported HTML/CSS, page
  setup, macros, tables, fonts and what BFO ignores: `references/bfo.md`. Read the relevant one
  before editing; don't guess syntax.
- Roots: `record` (the transaction) plus `companyInformation`, `user`, `preferences` and `nsfont`,
  which NetSuite fills itself. `subsidiary` is **not** filled by NetSuite's render API; the RESTlet
  adds it from the transaction's subsidiary. Statement templates loop
  `<#list statements as statement>` inside `<pdfset>`; a draft statement render gets the customer
  as `record` and `customer`, its subsidiary as `subsidiary`, and rebuilt `statements` data.
  Saved-search (`SEARCH`) templates list `results`, one row per search result
  (`references/freemarker.md` → Saved-search results). Each other print type reads its own data
  (`references/freemarker.md` → Roots); a template saved under the wrong type prints blank.
- A missing field (`${record.nosuchfield}`) renders as an empty string, silently. A broken
  FreeMarker construct (unclosed `<#if>`, unknown `?built-in`) fails with `UNEXPECTED_ERROR` and no
  detail, which the RESTlet translates into a hint to run the validator. So do a `<tr>` or `<td>`
  outside its `<table>` or `<tr>`, `position:absolute` or `position:fixed` directly inside `<body>`,
  a barcode value its code type can't encode, and a `gradient(…)` used as a `background-color`.
  Malformed XML usually comes back with a clear "Error Parsing XML" message, as does a printed
  string literal with a bare `&`.
- Other FreeMarker **runtime** mistakes don't fail at all: an out-of-range index, a division by
  zero, `?number` on text and a missing `<#include>` each print nothing, and `x!"default"` never
  fires on a record field (`references/freemarker.md` → Null safety). A blank or a wrong total is
  the only sign, so read the preview.
- Unsupported tags and CSS that parse (`display:flex`, `grid`, `border-radius`, `rem`, `<svg>`,
  `linear-gradient`) are ignored silently. `scripts/pdf-validate.sh` catches these, plus FreeMarker
  structure and XML errors.
- BFO's own drawing works in NetSuite: `<piegraph>` and `<bargraph>` with `<gdata>`, `<shape>`
  paths, `<circle>`, `corner-radius` for rounded corners and `rotate` (`references/bfo.md` →
  Graphs and vector shapes). Charts also draw in pure markup, from cells whose widths FreeMarker
  computes.
- A draft render of a template's own source gives the same PDF as the saved render, so draft
  previews are faithful.
- Standard templates (scriptid `STDTMPL…`, `isStandard: true`) can be read and rendered but not
  edited: "editing" one creates a custom copy.

## RESTlet contract

Bodyless GET returns a JSON **string** (NetSuite quirk; `restlet call` parses it). Caller mistakes
come back as `{"error": "…"}` (unknown keys are rejected, naming the allowed ones); NetSuite
failures pass through with their message, except `UNEXPECTED_ERROR` during a render (see above).
Ids and `limit` may be JSON numbers or digit strings (`"456"`); `native` must be JSON `true`, so a
`"true"` string can't switch modes by accident. `printType` is matched without regard to case.

### GET `?id=<n>` or `?scriptid=<CUSTTMPL_…|STDTMPL…>` — describe + source

```bash
rl --method GET --param id=123 > "$SP/get-123.json" \
  && { jq -e 'has("error") | not' "$SP/get-123.json" >/dev/null || { jq -r .error "$SP/get-123.json"; false; }; } \
  && jq -j .source "$SP/get-123.json" > "$SP/pdf-base-123.xml"     # -j: no added newline
```

```json
{ "id": 123, "scriptid": "CUSTTMPL_EXAMPLE_INVOICE", "name": "Example Invoice", "printType": "TRANSACTION",
  "tranType": "CustInvc", "isPreferred": false, "isInactive": false, "isStandard": false, "source": "<?xml…" }
```

Exactly one of `id` / `scriptid`. Pass only the numeric id, never the `pdftemplate.nl` URL. The
`scriptid` lookup ignores case.

### POST — render

```bash
rl --method POST --data '{"templateId": 123, "record": {"type": "invoice", "id": 456}}'    # saved (or "scriptId")
rl --method POST --data @"$SP/draft.json"   # draft: {"source": "<?xml…", "templateId": 123, "record": {…}}
rl --method POST --data '{"printType": "STATEMENT", "entityId": 789, "formId": 210}'       # saved statement
rl --method POST --data @"$SP/draft.json"   # draft statement: {"printType": "STATEMENT", "source": "<?xml…", "entityId": 789}
rl --method POST --data '{"printType": "SEARCH", "templateId": 453, "searchId": "customsearch_cp_balances", "limit": 50}'   # saved search
rl --method POST --data '{"printType": "TRANSACTION", "native": true, "record": {"type": "invoice", "id": 456}, "formId": 159}'   # what the form prints
rl --method POST --data '{"printType": "GLIMPACT", "templateId": 45, "record": {"type": "invoice", "id": 456}}'                  # GL impact (saved; or source)
rl --method POST --data '{"printType": "GLIMPACT", "native": true, "record": {"type": "invoice", "id": 456}}'                    # GL impact as NetSuite prints it
rl --method POST --data '{"printType": "BOM", "templateId": 22, "record": {"type": "workorder", "id": 3824098}}'               # bill of materials (saved; or source)
rl --method POST --data '{"printType": "BOM", "native": true, "record": {"type": "workorder", "id": 3824098}}'                   # bill of materials as NetSuite prints it
rl --method POST --data '{"printType": "PICKINGTICKET", "templateId": 8, "record": {"type": "salesorder", "id": 789}}'           # picking ticket
rl --method POST --data '{"printType": "PACKINGSLIP", "templateId": 41, "record": {"type": "itemfulfillment", "id": 987}}'      # packing slip
rl --method POST --data '{"printType": "ITEMLABEL", "templateId": 26, "itemIds": [101, 102], "startLabel": 1}'                 # item labels
rl --method POST --data @"$SP/labels.json"   # synthetic labels: {"printType": "SHIPPINGLABEL", "source": "<?xml…", "labels": [{"refNumber": 12345, "shipAddress": "1 Test Street"}]}
rl --method POST --data @"$SP/raw.json"   # raw BFO XML, no data: {"xml": "<?xml…"}
```

- **Transaction** (default when `printType` is absent): `record {type, id}` is required; `type` is
  the SuiteScript record type (`CustInvc` → `invoice`, `CustCred` → `creditmemo`, `SalesOrd` →
  `salesorder`, `PurchOrd` → `purchaseorder`, `CashSale` → `cashsale`, `Estimate` → `estimate`,
  `VendBill` → `vendorbill`, `Check` → `check`). `source` makes it a draft; `templateId` alongside
  it is accepted and ignored.
  - **Billable time, expenses and items** (an invoice that bills a project): NetSuite's own print
    lists them in `record.item` after the items, but a loaded record keeps them on the `time`,
    `expcost` and `itemcost` sublists. When the transaction has such lines and the template reads
    `record.item`, the RESTlet points its copy of the source at a merged list (`record.item` plus
    the billed lines, as the record's own line objects, so amounts, dates and `@label` captions
    are NetSuite's) and overrides what the print fills differently: item and job names, decimal
    hours in `quantity`, an expense's memo as its `description`, and the names of the list columns
    (`custcol_…`) the template reads. The result is `"approximate": true`; `adaptations` gives the
    counts (`billable lines added to record.item: 11 expense, 307 time`) and the list columns
    named, and `notes` says lines billed on the same day can print in another order than
    NetSuite's. Compared in a sandbox (2026-12-15) on a 320-line project invoice, a draft of the form's
    own template matched the native print's text line for line apart from that order. A native
    render (`native: true`) is the reference. Not merged: a square-bracket (`[#ftl]`) template.
  - **Custom records** use the same body: `type` is any record type `record.load` accepts, custom
    record script ids included (`{"type": "customrecord_cp_example", "id": 10}`). `${record@title}`
    prints the record type's name. NetSuite's own errors pass through: "The record type [X] is
    invalid." or "That record does not exist."
- **Search**: `searchId` (required: a saved search's internal id or script id), `limit` (default
  50; a whole number from 1 to 1000, anything else is refused, not clamped) and `resultsAlias`
  (default `results`, the name the template lists over: `<#list results as result>`), with
  `templateId` / `scriptId` (saved) or `source` (draft). The alias must be the name the template
  reads: when the source never mentions it, the PDF is blank and `notes` says so, naming what the
  template does list. `record`, `companyInformation`, `user`, `preferences`, `nsfont` and
  `subsidiary` are refused as aliases, because NetSuite fills those names itself. The
  RESTlet loads the saved search, takes its first `limit` rows and renders the template against
  them. This is the same render path a script printing the search uses, so the preview is exact.
  `record` in the response is `{"searchId": …, "searchType": "customer", "resultCount": 50,
  "truncated": true}`; `truncated` means the search had more rows than were shown (exact, also at
  the 1000-row maximum). `record` is not accepted.
- **Native** (`"native": true`, JSON `true` only): NetSuite's own print through a form, with no
  template in the body (`templateId`, `scriptId` and `source` are refused); `mode` is `native`.
  - Transactions: `record` plus an optional `formId` (without it, the record's own form decides,
    as the Email button's "attach PDF" does). Returns the PDF and the merged `xml`.
  - Picking tickets (`formId`, `shipgroup`, `location` optional) and packing slips (`formId`
    optional): PDF only, `xml` is `null`.
  - GL impact (`GLIMPACT`): `record` only (no `formId`). Returns the PDF and the merged `xml`, and
    `notes` says NetSuite prints the account's preferred GL impact template (or its basic layout
    when none is set), so it can't choose the template being edited. A non-posting transaction (a
    sales order) prints its non-posting lines.
  - Bill of materials (`BOM`): `record` is a **work order** — NetSuite prints a work order's bill of
    materials (customer, assembly, quantity, then each component's quantity, item, options and
    inventory detail). A BOM, BOM revision or assembly id is refused (`a bill of materials prints a
    work order — record N is not a work order`). Returns the PDF and the merged `xml`, with a note
    that NetSuite prints the account's preferred BOM template, or its basic layout when none is set
    (a demo account printed "Bill Of Materials" with an Inventory Detail column and no page
    numbers). Sample: `SELECT id, tranid FROM transaction WHERE type = 'WorkOrd' ORDER BY id DESC FETCH FIRST 5 ROWS ONLY`.
    An account with no work orders (Creative Planning's own have none) can't preview a BOM in any
    mode: say so, and ask for an account that has them (a manufacturing sandbox or demo). Reading,
    validating and saving a BOM template still work. The `templateId` 22 and work order id in the
    examples above come from another account.
  - A form that isn't set to an advanced template prints NetSuite's basic layout, so a native
    render shows what the form prints, not necessarily the template being edited.
  - When NetSuite prints its basic layout, its HTML mode returns a NetSuite web page instead of BFO
    markup. Native transaction, GL impact and BOM renders and saved statements then return
    `xml: null`, and `notes` says NetSuite printed its basic layout; the PDF is still what it prints.
- **Picking ticket** (`PICKINGTICKET`): `record` is the sales order (`salesorder` only). Saved and
  draft render the template with the sales order as `record`.
- **Packing slip** (`PACKINGSLIP`): `record` is an `itemfulfillment` (loaded as `record`, its
  created-from sales order as `salesorder`) or a `salesorder` alone, which stands in for the
  fulfillment and makes the result `"approximate": true`, with a note that ship date, method and
  tracking come from the order. A fulfillment with no created-from sales
  order is refused. `returnForm` is never supplied, so the template's return-form section stays
  hidden; when the source reads it, `notes` says so.
- In picking tickets and packing slips, `${record@title}` would print the loaded record's type
  ("Sales Order"), so the RESTlet swaps in "Picking Ticket" / "Packing Slip" on its copy of the
  source and lists that in `adaptations` (the saved template is never changed).
- **Raw XML** (`{"xml": "<?xml…"}`, nothing else): renders BFO markup as is, with no record and no
  FreeMarker, through `render.xmlToPdf`; `mode` and `printType` are `raw` / `RAW`, `record` is
  `null`. The input must be an `<?xml …?>` document with a `<pdf>`, `<pdfset>` or `<html>` root
  and no `<#`/`${` (FreeMarker is refused: send a template as `source` with a record). Merged markup from a native transaction render
  or a saved statement names its documents `<html>`, which `xmlToPdf` refuses, so the RESTlet
  renames them to `<pdf>` and lists `root: html → pdf` in `adaptations`; `pdf-validate.sh --merged`
  accepts either form.
- **Labels** (`SHIPPINGLABEL`, `MAILINGLABEL`, `ITEMLABEL`): NetSuite has no label render function,
  so the RESTlet builds the label rows and injects them into its copy of the source, right after
  `<body …>`, as `<#assign records = [ … ]><#assign startlabel = N>`. Every label preview is
  `"approximate": true`. Pass exactly one data input, at most 100 entries:
  - record ids: `transactionIds` (shipping), `entityIds` (mailing: customers, vendors or contacts)
    or `itemIds` (item), read with SuiteQL. Labels keep the order of the ids, and every id that
    doesn't resolve is named in the error;
  - or `labels`, rows you write yourself (no customer data), checked against the type's fields:

    | Type | Fields (default) |
    |---|---|
    | `SHIPPINGLABEL` | `refNumber` (whole number, 0 hides the ref line; rows built from `transactionIds` always use 0), `shipAddress` (text) |
    | `MAILINGLABEL` | `address` (text) |
    | `ITEMLABEL` | `id`, `price`, `serialnumber` (text), `upc` (true/false), `skuUpcBarcode` (text, defaults to `id`) |

  `startLabel` (whole number, default 1) leaves the first slots blank. Data never runs as
  FreeMarker or markup: text is XML-escaped, unless the template's `<#ftl>` header auto-escapes
  (the standard item label does: `output_format="XML" auto_esc=true`), in which case NetSuite
  escapes it. Line breaks become `<br />` in `shipAddress` and `address` (spaces in auto-escaping
  templates) and spaces in every other field, which may sit in an attribute. `${label.X@label}`
  captions become fixed English text (`Ref #`, `Ship To`, `Address`, `Price`, `UPC`, `Item`; any
  other X prints as X) and are listed in `adaptations`. `record` in the response is
  `{"labelCount": 2, "startLabel": 1}`. A source that never reads `records`, or has no `<body>`,
  is refused. A numeric 12- or 13-digit item code draws as a Code 128 barcode in the preview (NetSuite
  draws UPC-A or EAN-13), and `notes` says so.
- **GL impact** (`GLIMPACT`), saved (`templateId` / `scriptId`) and draft (`source`), with `record`
  {type, id} (no `formId`): `render.glImpact` can't print a template you choose, so the RESTlet
  rebuilds the GL data with SuiteQL and injects `<#assign record = {…}><#assign label = {…}>` right
  after `<body …>`. `record` carries the header (date, posting period, the account's name for the
  transaction type, number, exchange rate, currency) and `record.line`, one per primary-book
  accounting line in line order: account (number and full name), memo, subsidiary, and numeric
  debit/credit amounts with their `accountingtransaction_*` twins. `label` holds NetSuite's captions
  ("GL Impact", "Posting Period", …). `${record.X@label}` and `line.X@label` become fixed captions
  ("Date", "Document Number", "Account", "Memo", "Exchange Rate"), and the four line-amount
  interpolations print through `nsformat_currency`, blank when 0, as NetSuite's do. Both are listed in
  `adaptations`. Always `"approximate": true`: secondary accounting books aren't shown; a
  foreign-currency transaction shows its base amounts and base currency in both column groups; the
  exchange rate is rounded to two decimals; any other `X@label` prints as the field name X; and
  `noLinesMessage` ("No GL impact lines") is a guess that can't be checked: in four accounts (2026-12-15) every transaction, non-posting ones included, has accounting lines, so NetSuite never
  prints the message. `notes` gives the short version. Compared with NetSuite's own print in a sandbox
  (2026-10-26), an invoice and a journal match on header, captions, accounts, memos, subsidiaries,
  amounts and totals.
- **Bill of materials** (`BOM`), saved (`templateId` / `scriptId`) and draft (`source`), with `record`
  {type, id} of a **work order** (no `formId`; any other id is refused as for native): the work order
  is loaded as `record`, so the template reads its header, assembly, quantity and `record.item`
  components itself. `${record@title}` becomes "Bill of Materials" (the loaded record's own title is
  "Work Order"), and the quantity caption of `record` and of each `<#list record.item as …>` variable (sorted or filtered too)
  (`${item.quantity@label}`) becomes "Qty. Required", NetSuite's caption (a string literal where a built-in
  or directive uses it); `adaptations` lists both. The assembly-detail table's caption stays "Quantity",
  as NetSuite prints it. Always `"approximate": true`, and `notes` says what's missing: the components'
  inventory-detail lots and the assembly-detail table (`record.assemblydetail`) are filled only by
  NetSuite's own print, so they print empty. Compare with the native render of the same work order.
- Other print types answer `<printType> has no preview yet — supported: TRANSACTION, STATEMENT, SEARCH, PICKINGTICKET, PACKINGSLIP, SHIPPINGLABEL, MAILINGLABEL, ITEMLABEL, GLIMPACT, BOM`.
- **Statement**: `entityId` (customer) is required; `statementDate` (default today), `startDate`
  (default none: the whole history) and `openTransactionsOnly` (boolean, default false) are
  optional, dates in the user's NetSuite format (`MM/DD/YYYY` in CP's accounts). Saved and draft
  renders both refuse a date that doesn't parse, a `startDate` after the statement date, and an
  `openTransactionsOnly` that isn't a JSON boolean.
  - **Saved**: `formId`, the id of an existing statement form that prints with the template, is
    required, and the form decides the template. SuiteQL has no table that lists transaction
    forms, so ask the user for the form id (Customization → Forms → Transaction Forms, type
    Statement; the id is in the form's URL). In Creative Planning's own accounts, production and
    Sandbox 2, statement form **163** works (checked 2026-12-15); other accounts have their own ids.
    To tell which template a form prints, render it saved and compare the static text of its
    merged `xml` (captions, headings, footer lines, with the `${…}` values left out) with the source
    of each `STATEMENT` template (GET them by id): the one whose fixed lines all appear is the
    form's template.
  - **Draft**: `source` and **no** `formId` (a `formId` next to `source` is refused). NetSuite can't
    run a draft through its statement engine, so the RESTlet rebuilds the statement with SuiteQL
    and the response adds `"approximate": true`. `adaptations` lists what it changed in its copy of
    the source (`statements: rebuilt statement data`, `title: Statement`, `captions: amountDue, …`),
    and `notes` names the main gaps. What is rebuilt and what isn't: see "Draft statements" under
    Gotchas.

```json
{ "mode": "saved" | "draft" | "native" | "raw",
  "printType": "TRANSACTION" | "STATEMENT" | "SEARCH" | "PICKINGTICKET" | "PACKINGSLIP" | "SHIPPINGLABEL" | "MAILINGLABEL" | "ITEMLABEL" | "GLIMPACT" | "BOM" | "RAW",
  "record": { "type": "invoice", "id": 456, "formId": 159 } | { "entityId": 789, "formId": 210 } | { "entityId": 789 }
          | { "searchId": "customsearch_…", "searchType": "customer", "resultCount": 50, "truncated": false }
          | { "labelCount": 2, "startLabel": 1 } | null,
  "pdf": "<base64>", "pdfBytes": 41318, "xml": "<merged BFO markup>" | null,
  "approximate": true,                     // draft statements; a packing slip from a sales order; labels; saved/draft GL impact and BOM; a transaction with billable lines merged in
  "notes": ["returnForm isn't supplied…"], // what isn't previewed or was rebuilt, and why xml is null
  "adaptations": ["title: Packing Slip"] } // what the RESTlet changed on its copy of the source
```

A saved statement's `xml` is a `<pdfset>` holding one `<html>` child per statement; a draft
statement's keeps the source's `<pdf>` children. `pdf-validate.sh --merged` accepts either. Empty
source, or the literal `null`/`undefined`, is refused (a shell pipeline lost its input).

### PUT `{id}` or `{scriptid}` — backup

```bash
rl --method PUT --data '{"id": 123}' > "$SP/backup-123.json"
```

The RESTlet reads the current source itself and writes it to
`/SuiteScripts/CreativePlanning/pdf-template-backups/<id>-<scriptid>-<yyyyMMdd-HHmmss>.xml`:
`{"id": 123, "scriptid": "…", "backup": {"id": 2468, "path": "/SuiteScripts/…"}}`. The timestamp
is in the account's (server's) time zone, not the user's local time.

Restore = step 6 with the backup's contents as the draft:
- the backup's file id is `backup.id` in the PUT response;
- download it with the netsuite-file-cabinet skill (`--param id=<backup.id> --param contents=T`) and
  write it with `jq -j .contents` (not `jq -r`) as the draft;
- draft-render it (step 5) like any other draft, and back up the current state before staging, as
  step 6 always does, so the restore itself can be undone;
- pass `stage --base` the source NetSuite holds **now** (a fresh GET, `jq -j .source`), not the old
  base, or `stage` refuses it as stale.

## Workflow

1. **Resolve the template.** From a URL take the `id=`; from a name fragment list matches:
   ```bash
   netsuite-cli suiteql --account <alias> "SELECT id, scriptid, name, printtype, trantype, preferred FROM advancedpdftemplate WHERE inactive = 'F' AND LOWER(name) LIKE '%invoice%'"
   ```
   `GET` it, keep the source as `$SP/pdf-base-<id>.xml` (with `jq -j`), and tell the user the name,
   print and transaction type, whether it's the preferred template, and the source size. For a
   standard template, say that saving will create a custom copy.

   **Choosing the print type for a new template.** An existing template's `printType` comes from
   its GET. A new one needs a type before anything else: `create --printtype` fixes it, it decides
   where NetSuite offers the template (a form's picking-ticket slot lists only `PICKINGTICKET`
   templates), and it decides which data a preview supplies. Map the request:

   | The user asks for | `--printtype` | `--trantype` |
   |---|---|---|
   | an invoice, credit memo, estimate, sales order, purchase order, cash sale, bill, check… | `TRANSACTION` | the upper-cased `tranType` (`CUSTINVC`, `CUSTCRED`, `SALESORD`…) |
   | a statement | `STATEMENT` | — |
   | a PDF of saved search results | `SEARCH` | — |
   | a picking ticket / a packing slip | `PICKINGTICKET` / `PACKINGSLIP` | — |
   | a shipping / mailing / item label | `SHIPPINGLABEL` / `MAILINGLABEL` / `ITEMLABEL` | — |
   | a GL impact page / a bill of materials / a price list | `GLIMPACT` / `BOM` / `PRICELIST` | — |
   | a custom record's printout | `CUSTOMRECORD` | none; it belongs to one record type (see below) |

   When the request doesn't say ("a label", "a printout"), ask. A copy of an existing template
   takes that template's type.

   **Custom records.** NetSuite stores a custom record's template with print type `CUSTOMRECORD`,
   tied to one record type (checked 2026-12-15 on a dozen such templates in two accounts): SuiteQL's
   `advancedpdftemplate.customrecordtype` holds the type's internal id, the SDF object carries
   `<recordtype>[scriptid=customrecord_…]</recordtype>` with `<trantype>CUSTOM</trantype>`, and the
   templates read `record`. List them with
   `SELECT template.id, template.scriptid, recordType.scriptid AS recordtype FROM advancedpdftemplate template JOIN customrecordtype recordType ON recordType.internalid = template.customrecordtype WHERE template.printtype = 'CUSTOMRECORD'`.
   GET, validate (`--printtype CUSTOMRECORD`) and preview work as for a transaction: render with
   `record` {type: the record type's script id, id}. `sdf-template.sh create` refuses this print
   type, because it can't write the `<recordtype>` reference: have the template created in NetSuite
   for that record type, then edit it. Saving an edit through `stage` and `deploy` has not been tried
   on one (the scratch project may need the record type as a manifest dependency): tell the user
   that before the first save, and keep the backup. A template a script prints for a custom record
   can be of any print type; ask how it's printed today.

   `TRANSACTION`, `CUSTOMRECORD`, `STATEMENT`, `SEARCH`, `PICKINGTICKET`,
   `PACKINGSLIP`, the three label types, `GLIMPACT` and `BOM` can be previewed in this version (step 3);
   `PRICELIST` can't.
2. **Pick a sample record** of the template's `tranType`. If the user named one, use it. Otherwise
   list five recent candidates that have lines and ask the user to choose:
   ```bash
   netsuite-cli suiteql --account <alias> "SELECT txn.id, txn.tranid, txn.trandate, BUILTIN.DF(txn.entity) AS entity, COUNT(line.id) AS linecount FROM transaction txn JOIN transactionline line ON line.transaction = txn.id WHERE txn.type = 'CustInvc' AND line.mainline = 'F' AND line.taxline = 'F' GROUP BY txn.id, txn.tranid, txn.trandate, BUILTIN.DF(txn.entity) ORDER BY txn.id DESC FETCH FIRST 5 ROWS ONLY"
   ```
   Prefer a sample where the fields the template uses are filled in (read its `${record.…}` paths).
   For a statement, a customer with open invoices:
   `SELECT customer.id, customer.entityid, COUNT(txn.id) AS openinvoices FROM transaction txn JOIN customer ON customer.id = txn.entity WHERE txn.type = 'CustInvc' AND txn.status = 'A' GROUP BY customer.id, customer.entityid ORDER BY openinvoices DESC FETCH FIRST 5 ROWS ONLY`
   (`ORDER BY COUNT(*)` fails with `UNEXPECTED_ERROR`; order by the alias). A saved statement
   render also needs the statement form id from the user; a draft doesn't.
   For a `SEARCH` template, the sample is a saved search: ask which one, and use the
   netsuite-saved-search skill to find candidates. Prefer a search whose columns have custom
   labels, because `${result.x@label}` prints only a custom label (blank otherwise). For a quick
   list without that skill: `SELECT id, scriptid, name, searchtype FROM savedsearch WHERE isinactive = 'F' AND LOWER(name) LIKE '%<word>%'`
   (the table has `name` and `searchtype`, a type code such as `Opprtnty`, but no `title` or
   `recordtype` column).
   For a custom record, list recent ones with
   `SELECT id, name FROM <customrecord_scriptid> ORDER BY id DESC FETCH FIRST 5 ROWS ONLY`, and
   read its `custrecord_…` field ids from `netsuite-cli`'s record schema.
   For a picking ticket, a sales order waiting to be fulfilled:
   `SELECT txn.id, txn.tranid, txn.trandate FROM transaction txn WHERE txn.type = 'SalesOrd' AND txn.status IN ('B', 'D', 'E') ORDER BY txn.id DESC FETCH FIRST 5 ROWS ONLY`.
   For a packing slip, a recent fulfillment and its sales order:
   `SELECT txn.id, txn.tranid, txn.trandate, mainLine.createdfrom, BUILTIN.DF(mainLine.createdfrom) AS salesorder FROM transaction txn JOIN transactionline mainLine ON mainLine.transaction = txn.id AND mainLine.mainline = 'T' WHERE txn.type = 'ItemShip' ORDER BY txn.id DESC FETCH FIRST 5 ROWS ONLY`
   (`createdfrom` lives on the main line; `transaction.createdfrom` is not a SuiteQL column).
   Only a fulfillment created from a sales order can be previewed. If the account has none, use
   a sales order and say the preview is approximate.
   For labels, real records (ask which ones, or list candidates):
   - item: `SELECT item.id, item.itemid, item.upccode FROM item WHERE item.isinactive = 'F' AND item.upccode IS NOT NULL FETCH FIRST 5 ROWS ONLY`
     (no rows: drop the `upccode` condition);
   - mailing: `SELECT customer.id, customer.entityid FROM customer JOIN entityaddress address ON address.nkey = customer.defaultbillingaddress WHERE address.addrtext IS NOT NULL ORDER BY customer.id DESC FETCH FIRST 5 ROWS ONLY`;
   - shipping: `SELECT txn.id, txn.tranid, txn.type FROM transaction txn JOIN transactionshippingaddress address ON address.nkey = txn.shippingaddress WHERE address.addrtext IS NOT NULL AND txn.type IN ('SalesOrd', 'ItemShip') ORDER BY txn.id DESC FETCH FIRST 5 ROWS ONLY`.

   When the user only wants to see the layout, use synthetic `labels` instead and say so.
   For a GL impact, a recent transaction that posts to the GL:
   `SELECT DISTINCT txn.id, txn.tranid, txn.type FROM transaction txn JOIN transactionaccountingline accountingLine ON accountingLine.transaction = txn.id WHERE txn.posting = 'T' ORDER BY txn.id DESC FETCH FIRST 5 ROWS ONLY`
   (`transactionaccountingline` also has non-posting transactions such as opportunities, hence the
   `posting` filter).
3. **Check what can be previewed.** Called from the email designer for an attachment: run the request
   you were given as is (a native render with the sender's form, or a saved statement with its
   form and `openTransactionsOnly`), skip steps 1 and 2, and hand back the PDF. The email
   designer's "Emails that attach a PDF" owns the rest: its `rl` and work folder, the file name,
   the one combined send, and an `{error}` (the email preview still goes out).
   Transactions and custom records: saved and draft. Saved
   searches: saved and draft, against the search's first rows (exact). Picking tickets and packing
   slips: saved and draft (a packing slip from a sales order alone is approximate), plus native.
   **Native** (`native: true`) answers "what will NetSuite actually print or attach": run it when
   the user asks that, or to compare with the template. A form without an advanced template prints
   NetSuite's basic layout, which is not the template being edited; say so when the native PDF
   doesn't look like the template. **Raw XML** is for sketching a layout before there's data and
   for re-rendering merged XML you edited by hand. A change found that way still goes into the
   FreeMarker source. Statements: saved (through a
   form) and draft (rebuilt data, **approximate**). For a statement draft, build the body with
   `jq -n --rawfile source "$SP/pdf-draft-<id>.xml" '{printType: "STATEMENT", source: $source, entityId: 789}'`
   (add `statementDate` / `startDate` / `openTransactionsOnly` when the user asks), label the
   preview `draft (approximate: statement data rebuilt with SuiteQL, not NetSuite's statement engine)`
   in its caption, and tell the user the numbers are rebuilt. When a form for the template exists, a saved render
   through it is the reference to compare against. For a saved search, the body is
   `{printType: "SEARCH", templateId: 453, searchId: "customsearch_…"}` (or `source` for a draft).
   Mention `truncated: true` when the search had more rows than the preview shows. Labels: saved
   and draft, always **approximate**. Their rows are rebuilt with SuiteQL. Compared with NetSuite's
   own Print Shipping Labels output in a sandbox (2026-10-26): the `Ship To` caption and the ship
   address match, and NetSuite printed no ref line for invoices or cash sales, so rows built from
   ids use `refNumber` 0 (what feeds it is unknown; pass `labels` to show the line). That print
   used NetSuite's basic label layout, so it checks the data, not the template's rendering. Still
   **guesses**: the `Ref #` caption, and for item labels the price format and the base-currency
   price at the base price level (no item or mailing label print was compared). They stay guesses
   because the one NetSuite label print on record came out in its basic layout, not through a
   template, and checking them needs a label print through an advanced template, which means
   changing how the account prints labels.
   Say so when you show one. GL impact: saved and draft on rebuilt GL data, captioned `saved (approximate: GL data
   rebuilt with SuiteQL)` / `draft (approximate: …)`; compare with the native render of the same
   transaction (`native: true`, captioned `native (NetSuite's GL impact print)`), which prints
   NetSuite's own data through the account's preferred GL impact template (or its basic layout), not
   the one being edited. Bill of
   materials: `record` is a work order; saved and draft are captioned `saved (approximate: no lots or
   assembly-detail table)` / `draft (approximate: …)`; compare with the native render (`native: true`,
   captioned `native (NetSuite's BOM print)`), which prints through the account's preferred BOM
   template (or its basic layout), not the one being edited. A price list has no preview in this version. Read, validate and save
   still work. **Check templates that loop over `records`** (the
   Print Checks batch list) can't be previewed either: before rendering a `TRANSACTION` template,
   run `grep -Eq '<#list[[:space:]]+records[[:space:]]' "$SP/pdf-base-<id>.xml"` and, on a match,
   say so instead of calling the RESTlet (which refuses them too, naming Print Checks). Validate and
   save still work for them. Label templates also read `records`, even with `<#list records`, and
   are previewed normally: never run this check on them.
4. **Preview.** `POST` (saved mode first), then write the PDF, keeping the merged markup for the
   validator:
   ```bash
   rl --method POST --data '{"templateId": 123, "record": {"type": "invoice", "id": 456}}' > "$SP/render-123.json" \
     && { jq -e 'has("error") | not' "$SP/render-123.json" >/dev/null || { jq -r .error "$SP/render-123.json"; false; }; } \
     && jq -j .pdf "$SP/render-123.json" | base64 -D > "$SP/pdf-preview-123.pdf" \
     && jq -j .xml "$SP/render-123.json" > "$SP/merged-123.xml"
   ```
   Stop on an `{error}`: report it and send nothing. Look at the PDF yourself (Read tool) before
   sending it, so what you tell the user matches what it shows.
   Send it with SendUserFile (render display) as the **last** action of the turn, after the
   explanatory text, so the card sits at the bottom of the chat. The caption names the template,
   the account, the sample record and the mode: `saved`, `draft`, step 3's approximate statement
   label, `native (what the form prints)`, `saved (approximate: sales order stands in for the
   fulfillment)` / `draft (approximate: …)` for any packing slip rendered from a sales order (the
   response says `approximate: true`), `saved (approximate: label rows rebuilt with SuiteQL)` /
   `draft (approximate: …)` for labels (add `synthetic labels` when you passed `labels`), or
   `raw (BFO markup, no data)`. Report any `notes` and `adaptations` in one line
   each. A result with `xml: null` (native picking tickets and packing slips, and any native render or
   saved statement NetSuite drew in its basic layout) has no merged markup,
   so skip `pdf-validate.sh --merged` for it.
   When one turn produces several previews, send them all in that one call and name each in the
   caption. The user can mark up the PDF in Claude and send it back to point at what to change.
   Where SendUserFile is unavailable, give the path. Previews hold real customer data: they live
   only in the scratchpad and are never committed, attached, or published.
5. **Edit loop.** The working copy is `$SP/pdf-draft-<id>.xml` (start as a copy of the base).
   **Most NetSuite-saved sources are CRLF** (the starters are LF), and some mix CRLF and LF lines:
   match the endings of the lines you edit. The Edit tool and whole-file substitutions
   (`perl -0777`, explicit `\r\n`) keep them; line-anchored `sed` silently matches nothing on a CRLF
   line, and `awk` writes LF lines and adds a final newline the source didn't have. Confirm with
   `diff` that the edit changed something before rendering. The body below is for
   transactions; for a new template, leave `templateId` out. Statement drafts use step 3's body.
   After each edit:
   ```bash
   bash "$PD/scripts/pdf-validate.sh" --printtype TRANSACTION "$SP/pdf-draft-123.xml"   # the template's printType; fix every ERROR before rendering
   jq -n --rawfile source "$SP/pdf-draft-123.xml" '{source: $source, templateId: 123, record: {type: "invoice", id: 456}}' > "$SP/draft.json"
   rl --method POST --data @"$SP/draft.json" > "$SP/render-123.json" \
     && { jq -e 'has("error") | not' "$SP/render-123.json" >/dev/null || { jq -r .error "$SP/render-123.json"; false; }; } \
     && jq -j .xml "$SP/render-123.json" > "$SP/merged-123.xml"
   bash "$PD/scripts/pdf-validate.sh" --merged "$SP/merged-123.xml"        # markup FreeMarker produced
   ```
   then write the PDF as in step 4 (mode `draft`) and re-send it. Say in one line what changed.
   Keep `$SP/render-123.json` from the last draft render as it is: saving (steps 6 and 8) hands it
   to `sdf-template.sh mark-rendered` as the proof that this draft rendered.
   Keep the FreeMarker out of the conversation; name changes in plain words. Point out blanks that
   come from the sample record (no ship-to, no PO number) rather than the template, so they aren't
   "fixed" in the wrong place. When the user marks up the PDF, find the marked element in the
   source by its printed text and its place in the layout (a header or footer macro, a table row,
   a totals cell); text inside a FreeMarker loop or `<#if>` comes from one source element however
   often it prints.

   **Triage the validator in plain words**, as the email designer does with its compatibility
   check: for each finding, say what will look different or fail and where, and propose a fix.
   `ERROR` means NetSuite will refuse or fail the render, and `sdf-template.sh` refuses to save it:
   the envelope, FreeMarker structure, an unknown `?built-in` (`freemarker.builtin`), XML (`xml.*`;
   `xml.tag-text` is text such as a `{TOKEN}` inside a tag, and XML structure errors come one at a
   time, so run the validator again after fixing one), a table element outside its parent
   (`bfo.table`), `position:absolute` or `position:fixed` directly inside `<body>`
   (`bfo.position`), a printed FreeMarker string literal with a bare `&` or a stray `<`
   (`freemarker.string-markup`: write `&amp;` or `&lt;` in the literal), a literal barcode value
   its code type can't encode (`bfo.barcode-value`), a code type NetSuite refuses or a `qrcode`
   with no size (`bfo.barcode-codetype`), an element that fails the render (`bfo.element … (breaks)`:
   `<select>`, `<option>`, `<object>`), a built-in NetSuite's FreeMarker lacks (`?wrap`, `?indent`,
   `?dedent`, `?lines`), and CSS that breaks the render
   (`bfo.css-value … (breaks)`, or a `gradient()` background: use stepped tints). `WARN` means
   BFO ignores or only partly supports something (`bfo.css`, `bfo.css-value`, `bfo.unit`,
   `bfo.attribute`; a CSS gradient draws nothing, and a text colour in a `*` rule beats the colour
   cells set, so move it to `body`),
   may drop an element it doesn't know or ignores (`bfo.element`: check the PDF; reported once per
   template), a graph attribute has a value that draws nothing (`bfo.attribute-value`), an at-rule
   costs its whole `<style>` block (`bfo.css @media: NetSuite drops every rule…`), text in a `<div>` won't draw
   (`netsuite.div-text`), an absolute or fixed position in a `<style>` rule couldn't be checked, or
   `position:fixed` inside a cell or block renders misplaced (`bfo.position`), there is no `<head>`
   (`envelope.head`), non-Latin text needs the nsfont link (`netsuite.nsfont`), CJK text has no
   NotoSansCJK font and would be dropped (`netsuite.cjk-font`), square-bracket FreeMarker such as
   `[#if …]` would print as text (`freemarker.square-syntax`), a string literal prints a tag it
   doesn't close (`freemarker.string-markup`), or an image may not load (`netsuite.image-http`,
   `netsuite.image-host`). `freemarker.loop-variable` is a loop
   variable no enclosing `<#list>` or `<#items>` binds, usually `item_index` or `item?counter` left
   behind after renaming `as item` to `as component`: NetSuite renders it without an error but
   silently drops what it guards (a table header, say), so rename it to match the loop. `netsuite.roots` (only with `--printtype`)
   means the source reads data this print type never gets, such as `salesorder` (packing-slip
   data) in an invoice template, so it would print blank: confirm the print type with the user
   before rendering or saving. A clean or WARN-only result is not proof:
   the draft render is the test. Apply fixes only once the user agrees.
6. **Save** an existing custom template, only after an explicit yes that names the account
   ("save to <alias>"). **A production account always gets one more question first**, even when
   the request named production: state the account, the scriptid and whether this is an Update or
   a Create, and wait for the yes ("Save CUSTTMPL_X to production 1234567 as an Update?"). A
   request to save a template "to production" that exists only in the sandbox is a Create there
   (see "Copying a template to another account" under step 8), so say that in the question.
   For previewable print types (transactions, statements), save only a draft whose most recent
   draft render succeeded. Never save after an `{error}` render without telling the user and
   getting their yes. `sdf-template.sh` enforces this with a render receipt: `mark-rendered`
   records the draft only when its render response is a draft render (`mode: draft`) with a `pdf`
   and no `error`, and `deploy`
   refuses a staged source that isn't byte for byte that draft.
   - **SuiteCloud auth id** for that account: `suitecloud account:manageauth --list`, then
     `suitecloud account:manageauth --info <authid>` on each listed id; its Account ID must equal
     the alias's `accountId` (`netsuite-cli account list`). Some CLI versions list browser-login ids
     only with `SUITECLOUD_CI` unset and certificate (M2M) ids only with it set: if the id you need
     is missing, list again with the other setting. Several match (a browser-login id and an M2M
     id): use the M2M one, which never needs a browser login again. None match:
     follow the suitecloud-cli skill's "Authenticate an account netsuite-cli already knows" recipe
     first.
   - Then, with `PROJ="$SP/sdf-<alias>"` and the template's scriptid:
   ```bash
   bash "$PD/scripts/sdf-template.sh" init <authid> "$PROJ"          # once per account; reuses an existing one
   rl --method PUT --data '{"id": 123}' > "$SP/backup-123.json"     # backup first, always
   bash "$PD/scripts/sdf-template.sh" mark-rendered "$PROJ" CUSTTMPL_EXAMPLE_INVOICE "$SP/pdf-draft-123.xml" "$SP/render-123.json"   # step 5's last draft render of this draft
   bash "$PD/scripts/sdf-template.sh" stage "$PROJ" CUSTTMPL_EXAMPLE_INVOICE "$SP/pdf-draft-123.xml" --base "$SP/pdf-base-123.xml"
   bash "$PD/scripts/sdf-template.sh" deploy "$PROJ" CUSTTMPL_EXAMPLE_INVOICE --expect Update --authid <authid>
   rl --method GET --param id=123 > "$SP/get-123.json" && jq -j .source "$SP/get-123.json" | cmp - "$SP/pdf-draft-123.xml"
   ```
   `--authid` is the auth id of the account the user named; `deploy` refuses when `project.json`
   targets any other, when nothing is staged for that scriptid (a refused `stage` or `create`
   leaves nothing), when the staged source has a validator ERROR (it validates again, so an edit
   after `stage` is caught), when the staged source has no matching render receipt, or when the
   dry run shows anything but `Update` of that one scriptid. An edit after the render needs a new
   draft render and a new `mark-rendered`. `deploy --unrendered` skips the receipt: use it only
   for a print type with no preview (a Print Checks batch layout; a `PRICELIST` template is exempt
   without the flag), and tell the user the template was saved unrendered.
   `stage` refuses a draft with a validator ERROR, and refuses when the template changed in
   NetSuite since the base was read: re-read it, merge, and try again (`--force` only if the user
   says to overwrite). Neither can see a WARN-level fault that fails the render, which is why the
   save waits for a successful draft render.
   Import and deploy can each take a minute or more; give the Bash calls a long timeout. After a matching `cmp`, copy the draft over the base
   (`cp "$SP/pdf-draft-<id>.xml" "$SP/pdf-base-<id>.xml"`; the draft is now the base), render once
   in saved mode as the confirmation preview, then report the backup path and the record link
   (step 9). A failed deploy leaves the template unchanged; report the error and the backup.
7. **Which template gets the result.** When the user hands you an existing custom template (URL,
   id, scriptid or name) and asks to change, redo or rebuild it, the result goes back onto **that
   template** (same scriptid), even when rewritten from scratch: forms and scripts reference it.
   Create a new template only when the user asks for one, or when the source is a standard
   template (a custom copy, step 8). "Copy X and change it" is one create: apply the changes to
   the copy's draft, preview it, and `create` it with them (step 8); step 6 is for later edits.
8. **Create.** Start from `references/starter-transaction.xml` (invoice-style layout: logo and
   company header, page x of y footer, Letter, an item table with a `<thead>` of `@label`s,
   totals) or `references/starter-statement.xml` (the same frame over `statement.lines` with the
   aging row), or from a copy of an existing template. Pick the print type first (step 1). Work in
   `$SP/pdf-draft-new.xml`, run `pdf-validate.sh --printtype <that type>` on it, and preview
   transaction and custom-record drafts against a sample (step 5, no `templateId`), statement drafts
   with step 3's body, and saved-search drafts with `source` and a `searchId`. Then, after an
   explicit yes naming the account:
   Find the auth id and `init` the project as in step 6 (for production, ask step 6's
   confirmation question first, naming this as a Create).
   ```bash
   bash "$PD/scripts/sdf-template.sh" mark-rendered "$PROJ" custtmpl_cp_example_invoice "$SP/pdf-draft-new.xml" "$SP/render-new.json"   # the draft's last render response
   bash "$PD/scripts/sdf-template.sh" create "$PROJ" custtmpl_cp_example_invoice "$SP/pdf-draft-new.xml" --title "Example Invoice" --printtype TRANSACTION --trantype CUSTINVC --account <alias>
   bash "$PD/scripts/sdf-template.sh" deploy "$PROJ" custtmpl_cp_example_invoice --expect Create --authid <authid>
   netsuite-cli suiteql --account <alias> "SELECT id FROM advancedpdftemplate WHERE UPPER(scriptid) = 'CUSTTMPL_CP_EXAMPLE_INVOICE'"
   ```
   The scriptid is `custtmpl_` plus lowercase letters, digits and underscores; agree on it and the
   title with the user. `--account <alias>` (optional) makes `create` ask that account first and
   refuse a scriptid it already has, which is an edit (step 6), not a create. `deploy` wants the
   render receipt here too (step 6). `--trantype` is the upper-cased `tranType` (`CUSTINVC`); leave it out for
   print types without one. For a custom copy of a standard template, add
   `--standard <its STDTMPL… scriptid>` (it varies by account; SuiteTax accounts end in `ST`).
   `create` always writes `preferred F`: **never make a template preferred** unless the user asks,
   because that changes what prints by default, and assigning templates to forms is a UI task.
   Then GET it, render once in saved mode, and link it (step 9).
   **Copying a template to another account** (sandbox to production, or one client's account to
   another) is a create in the target, never a save: `GET` the source in the account that has it,
   validate it, preview it as a draft **in the target account** against a record there (field ids,
   forms and logos differ between accounts), then `create` it in the target with the same or a new
   scriptid, `--account <target alias>`, after a yes that names the target account. If the scriptid
   already exists there, it is an edit of that template (step 6), with its own backup.
9. **Link the record.** Every successful save or create ends with a clickable link to the
   template in the account it was written to:
   ```bash
   jq -r --arg host "$NS_HOST" '"https://\($host).app.netsuite.com/app/common/custom/advancedprint/pdftemplate.nl?id=\(.id)&nl=\(if .isStandard then "T" else "F" end)&tt=\(.tranType // "CustInvc")&pt=\(.printType)&e=T"' "$SP/get-123.json"
   ```
   The URL needs `id`, `nl`, `tt` and `pt` (`id` alone gives "An unexpected error has occurred");
   templates with no transaction type still use `tt=CustInvc`. Name the link after the template
   and the account, e.g. `[Example Invoice (sb1)](https://1234567-sb1.app.netsuite.com/…)`. A
   refused or failed save gets no link; report the error instead.

## Gotchas

- **`position:absolute` can't sit directly inside `<body>`**: there the render fails with the
  opaque `UNEXPECTED_ERROR`. Inside a table cell or a block it renders, placed against its parent.
  `position:fixed` fails the same way on a direct child of `<body>`, inline or through a
  `<style>` rule; inside a cell or a block it renders, but misplaced. For a fixed spot on the
  page, use a background macro
  (`references/bfo.md`).
- **Table elements nest strictly**: `<tr>` directly inside `<table>`, `<thead>`, `<tbody>` or
  `<tfoot>`, cells directly inside `<tr>`. A stray one fails the render with `UNEXPECTED_ERROR`.
- **Text directly inside a `<div>` is not drawn.** Wrap it in `<p>`, `<span>` or a table cell.
- `subsidiary` comes from the RESTlet adding the transaction's subsidiary. NetSuite's own print
  fills it too: an invoice's native render through its form gave the same header, logo and address
  from `subsidiary`, as the saved render of that form's template (Sandbox 2, 2026-12-15).
- **One bad line loses the whole `<style>` block.** An at-rule (`@media`, `@import`, `@page`), an
  unbalanced brace or a declaration with an empty value (`color: ;`) makes NetSuite drop every
  rule in that block, with no error: the PDF renders unstyled. Rules in a second `<style>` block
  still apply. And a rule with `:hover` applies to every element it matches. Details:
  `references/bfo.md` → Document model.
- **A bare `>` in an `<#if>` ends the tag**: `<#if a > b>` prints nothing at all. Write `gt`,
  parentheses or `&gt;` (`references/freemarker.md` → Directives and operators).
- **Graph attributes take keywords, not `true`**: `display-barvalues="top"`,
  `display-percentage="inline"`, `display-key="boxed-right"`. `"true"` draws nothing
  (`references/bfo.md` → Graphs).
- Images need absolute, publicly reachable URLs with `&` written `&amp;`; File Cabinet images that
  aren't "available without login" go through `<@filecabinet nstype="image" src="…"/>`.
  The merged XML embeds `<@filecabinet>` images as data URIs, so it can be much larger than the
  source (a 591 KB logo grew it from 132 KB to 920 KB); an image given by a public URL stays a URL.
  A `data:image/png;base64,…` URI in `<img src>` also renders, with no File Cabinet file.
- **Computed numbers print through NetSuite's number format** (`32.50`, `1.78E12`): write a
  computed value in an attribute (a cell width, a graph value) with `?c`, and give display values
  a pattern or `nsformat_currency` (`references/freemarker.md` → Formatting).
- **Invoice item lines have no `memo` field**: `${item.memo}` prints blank and has no label. A
  "Memo column" on an item table means `${item.description}`, which is `transactionline.memo` in
  SuiteQL.
- **Captions come from the loaded record, not the form.** A saved or draft render printed "Tax
  Total" where the form's own print said "Tax" (sandbox, 2026-12-15). When a `@label` caption matters,
  compare with a native render.
- `UNEXPECTED_ERROR` with no detail: run `pdf-validate.sh` on the draft; it catches the causes
  listed under "How NetSuite renders PDF templates". If it's clean, bisect the draft (comment out
  halves with `<#-- -->`) and re-render.
- Merged statement markup is `<pdfset>` with `<html>` children, not `<pdf>`;
  `pdf-validate.sh --merged` accepts it.
- **Draft statements** are rebuilt, not NetSuite's: AR lines in the customer's currency up to the
  statement date (type name + `#` + number, charge or payment by sign, due date), a running
  balance, a `Balance Forward` line from `startDate`, open-only mode, aging by days past due, the
  default billing address, and any `line.custbody_*` field the template reads. In a sandbox test a
  custom statement template's draft matched its saved render line for line. Known gaps: one statement in
  the customer's currency (no consolidated or multi-currency statements); aging uses today's open
  amounts even for a past `statementDate`; same-day transactions may print in a different order,
  so balances within that day can differ (end-of-day balances agree); labels are NetSuite's English
  ones; `remittanceSlip` prints nothing; on Multi-Book accounts only the primary accounting book is
  read; and subcustomers' transactions are left out (only the customer's own). A legacy
  single-statement layout (reads `record.lines`, never `statements`, as NetSuite's
  `STDTMPLSTATEMENT` does) is refused with an `{error}`, as is a template that passes `statements`
  through a macro call (`<@…>`) or a square-bracket tag (`[#…]`): preview those with a saved render
  through a statement form (`formId`). To make the custom data work, the RESTlet adapts the draft
  before rendering: `statements` (in FreeMarker code, not in string literals) points into its data, known
  `${statement.…@label}` / `${line.…@label}` become their label text, `${record@title}` becomes
  "Statement", and every `statement.…` / `line.…` path the template reads is filled (NetSuite
  silently drops a directive that reads a missing key in custom data). The saved template's source
  is never changed by this.
- **Never `echo "$json"` in zsh**: it expands `\r\n` escapes inside JSON strings. Write responses
  to files and read them with jq. Build request bodies with `jq --rawfile source <file>`, never
  `--arg source "$(cat …)"`: a failed `$(…)` yields an empty string or `null`. Extract source with
  `jq -j .source`, never `jq -r` (which adds a newline and breaks the byte-for-byte check).
- A RESTlet call or a deploy occasionally takes over two minutes. Give Bash calls a longer timeout
  rather than killing them; macOS has no `timeout` command. The first render of a session is often
  slow (about 30 s cold, then 2–8 s for the same work): that isn't a hang.
- SDF cannot delete templates; deleting one is a UI task (Customization → Forms → Advanced
  PDF/HTML Templates). `deploy.xml` in the scratch project is rewritten for every stage or create,
  so a deploy never carries another template along.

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

## Maintainers

Source: the private `sdf-creative-planning` repo, `src/RESTlet/cp_pdf_template_rl.ts` and
`src/netsuite_modules/pdf-template/index.ts` (draft statement data in `statement-data.ts`), with
tests under `__tests__/pdf_template/`. Shipped
here via `netsuite/restlets/sync.sh`. Spec:
`docs/superpowers/specs/2026-10-16-netsuite-pdf-designer-design.html` in that repo. Local scripts
are tested by `tests/pdf-validate.test.sh` and `tests/sdf-template.test.sh` (`tests/run.sh` runs all); the allowlist is `data/bfo-support.json`.
