# FreeMarker in NetSuite PDF templates

FreeMarker merges data into the template before BFO sees it. NetSuite's help lists FreeMarker 2.3.26, but a draft render in a NetSuite sandbox printed `${.version}` as 2.3.34 and `${.locale}` as en_US [probe], so use the 2.3.34 manual. Name lists for the validator are `freemarker.builtins` and `freemarker.directives` in `data/bfo-support.json`.

Sources (fetched 2026-10-16). A claim marked **unverified** has no fetched source or sandbox render behind it.
- [fm-builtins] https://freemarker.apache.org/docs/ref_builtins_alphaidx.html (and `ref_builtins_string.html`, `_number.html`, `_date.html`, `_boolean.html`, `_expert.html`)
- [fm-directives] https://freemarker.apache.org/docs/ref_directive_alphaidx.html
- [fm-exp] https://freemarker.apache.org/docs/dgui_template_exp.html (missing values, operators)
- [ns-body] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_163585859063.html (body fields, roots, modifiers)
- [ns-sublist] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_163585866237.html
- [ns-join] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_163585876245.html
- [ns-format] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_156624108232.html (`nsformat_*`)
- [ns-file] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_156630695265.html (`<@filecabinet>`)
- [ns-faq] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_159984373188.html
- [probe] NetSuite sandbox probe, 2026-10-15/16 (design spec section 2). It overrides documents.
- [netsuite-probe-2026-10] NetSuite sandbox comparison of saved statement renders with the draft statement data, 2026-10 (design spec section 4).
- [probe-print-types] NetSuite sandbox probe of the other print types and render functions, 2026-10-24 (print-types design spec section 2).
- [probe-stress] NetSuite sandbox stress test of draft renders, 2026-12-15.

## Processing order

On preview or print NetSuite parses FreeMarker, then BFO validates the XML, then generates the PDF [ns-faq]. A FreeMarker syntax error (unclosed `<#if>`, unknown built-in) comes back as UNEXPECTED_ERROR with no detail; malformed XML gives a clear "Error Parsing XML" message [probe]. So validate FreeMarker structure locally first.

## Roots

`${object.fieldId}`; field ids match SuiteScript ids (look them up in the Records Browser), lower or camel case [ns-body].

| Root | What it is | Notes |
|---|---|---|
| `record` | the current transaction | `${record.trandate}`, `${record.entity.email}` (select fields can be dotted into the related record) [ns-body] |
| `companyInformation` | company info | auto-added [probe]; `companyId`, `appDomain`, `customerCenterDomain`, `customerLoginUrl`, `extformsDomain` [ns-body]. `companyInformation.logoUrl` rendered as a broken image in a NetSuite sandbox [probe] |
| `subsidiary` | the transaction's subsidiary | **not** auto-populated, with or without `record` [probe]. The skill's render adds it by loading the record's subsidiary; whether NetSuite's own print fills it the same way was not tested [probe]. `${subsidiary.mainaddress_text}`, `subsidiary.logo` are used by real templates [ns-body; probe] |
| `user` | current user | auto-populated: `user.firstname`, `user.email` filled, `user.entityid` empty [probe] |
| `preferences` | Setup > Company > Printing & Fax | auto-populated for keys like `preferences.RETURNFORM`; `preferences.dateformat`, `DATEFORMAT`, `NUMBERFORMAT` came back empty and `?keys` lists nothing [probe] |
| `nsfont` | font file paths | auto-populated, e.g. `nsfont.NotoSans_Regular` [probe]; see bfo.md |
| `customer` | statement templates only | `${customer.entityId}`, `${customer.subsidiary.legalname}` [ns-body] |
| `statement` | statement documents | `${statement.amountDue}` [ns-body]; statement templates loop `<#list statements as statement>` inside `<pdfset>` [probe], and each statement's lines with `<#list statement.lines as line>` [netsuite-probe-2026-10]. The legacy single-statement layout (NetSuite's own standard statement template) reads `record.lines` instead, one `<pdf>` per `<#if record??>`/`<#else>` arm [netsuite-probe-2026-10] |
| `salesorder` | packing slips | [ns-body] |
| `records` | multiple sources (label, check, statement templates) | [ns-body] |
| `results` | joined saved-search results | `${results[0].customer.phone}`, `<#list results as row>` [ns-join] |

Restrictions: subrecords are not supported except the inventory detail values; address records have their own syntax; fields on a joined record must come from records directly joined to the transaction [ns-sublist; ns-join].

### Roots by print type

Each print type is handed its own data; a template that reads another type's data prints blank
there. `pdf-validate.sh --printtype` warns about that (`netsuite.roots`).

| Print type | Reads | Preview in the skill |
|---|---|---|
| `TRANSACTION` | `record` (the transaction); also `results` when a saved search is joined to the template (NetSuite's joined-search syntax, see the `results` row above) [ns-join] | saved and draft (a joined search isn't supplied by the preview, so `results` prints empty); a transaction that bills time, expenses or items from a project gets those lines merged into `record.item`, approximate [probe-stress]) |
| `TRANSACTION`, custom records | `record` (the custom record; `${record@title}` is the record type's name) | saved and draft [probe-print-types] |
| `STATEMENT` | `statements` (`statement.lines`), `customer`, `record` | saved through a form; draft approximate |
| `SEARCH` | `results`, one row per search result | saved and draft [probe-print-types] |
| `PICKINGTICKET` | `record` (the sales order) | saved, draft and native; `${record@title}` previews as "Picking Ticket" [probe-print-types] |
| `PACKINGSLIP` | `record` (the item fulfillment), `salesorder`, `returnForm` | saved, draft and native; `${record@title}` previews as "Packing Slip"; `returnForm` is filled by NetSuite's own print only, so its section never shows in a preview [probe-print-types] |
| `SHIPPINGLABEL`, `MAILINGLABEL`, `ITEMLABEL` | `records[…]` (one entry per label) and `startlabel` | saved and draft, approximate: the RESTlet injects the rows as FreeMarker literals, because custom data sources turn numbers into strings and break the label grid arithmetic |
| `GLIMPACT` | `record.line` (accounting lines), `label` (captions) | native; saved and draft approximate: the RESTlet rebuilds the GL lines with SuiteQL and injects them as FreeMarker literals |
| `BOM` | `record` (the work order; its components are `record.item`) | native; saved and draft approximate: `${record@title}` previews as "Bill of Materials" and the quantity captions as "Qty. Required", but inventory-detail lots and the assembly-detail table come only from NetSuite's own print |
| Print Checks (`TRANSACTION`, Check) | `<#list records as check>` | never (a batch, not one record) |

### Saved-search results

Probed in a NetSuite sandbox by rendering through `addSearchResults`, the path a script printing a
search uses [probe-print-types]:

- A column is `result.<fieldid>`, lower case as in the search column: `${result.internalid}`
  (`result.internalId` and `result.id` print empty).
- A joined column is `result.<join>.<fieldid>` (`${result.customer.entityid}`). The bare
  `result.<fieldid>` works too while no other column has that name. `result.customer_entityid`
  prints empty.
- Formula columns are `result.formulatext`, `result.formulanumeric` and so on. Later columns of
  the same formula type are numbered by position among them: `result.formulacurrency_1`,
  `_2` and so on. Their `@label` carries the same number: a custom label "1-30 Days" prints as
  "1-30 Days 1", so type header text into the template for those columns.
- A summary search's grouped and summed columns read by their plain names (`result.entity`,
  `result.amount`).
- `${result.x@label}` prints the column's **custom label** and is empty when the search sets none.
  Type header text into the template, or give the search's columns custom labels.
- Values arrive as display text, already formatted: `$2,600.00`, dates in the user's format.
- A wrong column name prints nothing, silently, like a missing record field.

## Sublists

```ftl
<#list record.item as item>
  ${item_index} ${item.item} ${item.quantity} ${item.amount}
</#list>
```

- `record.item` is the item sublist; `<#list record.expense as expense>` has the same shape (the `record.expense.custcol_...` form appears in [ns-body]). `item_index` is zero-based and provided by `#list` [ns-sublist].
- Single line: `${record.item[1].itemName}`. Sort: `<#list record.item?sort_by("quantity") as item>` [ns-sublist].
- Only first-level sublist fields: no sublist inside another sublist's loop [ns-sublist].
- **Billable lines.** On an invoice that bills a project, NetSuite's print puts the billed time, expenses and items into `record.item`, after the items (expenses, then time). A loaded record has them on `record.time`, `record.expcost` and `record.itemcost` instead, each line with `apply` true when billed. There a time line's `item` and `job` are ids (`itemdisp` and `jobdisp` hold the names), `quantity` is `h:mm` (`qty` is decimal hours), an expense keeps its text in `memo`, and a list column prints its id. The skill's saved and draft renders merge those lines into the item list and fix up the fields, so write the template against `record.item` only, as the print sees it; don't loop over `record.time` yourself [probe-stress].
- When a sublist id equals a field id, append `@list`: `<#list customer.currency@list as c>` [ns-sublist].
- `item.inventorydetail` returns the bin and serial listing for the line [ns-sublist].
- Striping: `style="background-color: ${((item_index % 2)==0)?string('#ffffff', '#ccffcc')}"` (NetSuite's striping page https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2866065.html).
- Header row once: `<#if item_index==0><tr>...<th>${item.field@label}</th>...</tr></#if>` [https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_4418819945.html]. Alternative: put `<thead>` outside the loop so BFO repeats it (see bfo.md).

## Modifiers

| Syntax | Result | Source |
|---|---|---|
| `${record.entity@label}` | the field's label on the form ("Customer") | [ns-body] |
| `${record@title}` | the transaction type name; `record` only, blank elsewhere | [ns-body] |
| `${record.hyperlink@url}` | plain URL instead of the `<a>` markup | [ns-body] |
| `customer.currency@list` | sublist whose id equals a field id | [ns-sublist] |

## Formatting

- NetSuite fields print already formatted; arithmetic does not (`${record.custbody_int+1}` gives `1235`). Wrap computed values: `nsformat_number`, `nsformat_currency(10.2, "EUR")`, `nsformat_date`, `nsformat_datetime`, `nsformat_time`, `nsformat_rate`, `nsformat_boolean`, `nsformat_percent`, `nsformat_email`, `nsformat_url`, `nsformat_password`. Empty or null input gives an empty string [ns-format].
- Numbers: `?string` uses the locale and `number_format`; `?string.number`, `?string.currency`, `?string.percent`, `?string.c`; pattern `?string["0.##"]`. `?c` is locale-independent (use it for ids in URLs) and errors on missing values; `?cn` prints `null` instead [fm-builtins `_number`].
- Booleans: `flag?string("yes","no")`, or `flag?then(a, b)` which only evaluates one branch [fm-builtins `_boolean`].
- Dates: `?date`, `?time`, `?datetime`, `?string.short|medium|long` on date values [fm-builtins `_date`]. Whether a NetSuite date field is a date value or a string in a template was not tested: **unverified**. A built-in applied to the wrong kind of value prints nothing instead of failing (`${record.tranid?number}` on a text field printed empty [probe-stress]), so a blank where a formatted value should be usually means a type mismatch. To change case use `?upper_case`; a date format with MONTH does not give an upper-case month (NetSuite help, https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4454200103.html).
- `<@filecabinet nstype="image" src="https://<account>.app.netsuite.com/core/media/media.nl?id=21&amp;c=...&amp;h=..."/>` embeds a File Cabinet image, required when the file is Company-Wide Usage rather than Available Without Login [ns-file; ns-faq]. The page lists no other `nstype` values.
- Escape `&` as `&amp;` inside URLs in the template; FreeMarker does not do it for you.

## Null safety and missing fields

- FreeMarker's rule: a missing variable aborts processing; `x!default` supplies a value, `x??` tests, and a parenthesised chain `(a.b.c)!""` covers a missing `a` too, while `a.b.c!""` only covers a missing `c` [fm-exp]. Never write `x!y + 1`; use `(x!y) + 1` [fm-exp].
- `?has_content` is true for non-empty strings, sequences and hashes, and for numbers, dates and booleans (including 0 and false); `(a.b)?has_content` is safe when `a` is missing [fm-builtins `_expert`].
- **Observed in a NetSuite sandbox, not what the manual says:** `${record.nosuchfield}` and a field on a missing root render an empty string without error [probe]. A typo therefore prints a silent blank, so check the output for blanks.
- **`x!"default"` never fires on record fields**: a field that is empty, and a field that doesn't exist, are both the empty string, not a missing value. `${record.otherrefnum!"no PO"}` on an invoice with no PO number and `${(record.custbody_nosuch)!"missing"}` both printed nothing [probe-stress]. Test record fields with `?has_content`: `<#if record.otherrefnum?has_content>${record.otherrefnum}<#else>no PO</#if>`.
- **FreeMarker runtime errors print empty instead of failing the render** [probe-stress]: an out-of-range index (`${record.item[999].item}`), a division by zero (`${1/0}`) and `?number` on text each printed nothing, and the rest of the page rendered. A missing field in arithmetic counts as nothing: `${record.custbody_nosuch + 1}` printed `1`. So a wrong total or a blank cell is the only sign of these mistakes; compare a computed value with the record.
- Hidden fields: a field not shown on the custom form is a string in the template, a visible one is a boolean. Test both: `<#if (f?is_boolean && f) || (f?is_string && f == "T")>` [ns-faq].
- `?is_string`, `?is_boolean`, `?is_hash` and the rest of the `is_*` family exist [fm-builtins `_expert`]. `preferences` is a hash that answers `?is_hash` true and `?is_hash_ex` false [probe].

## Directives and operators

- Directive names are in `freemarker.directives` [fm-directives]: `if elseif else list items sep break continue assign local global macro nested return function attempt recover switch case default include import setting compress noparse t lt rt nt ftl visit recurse fallback flush stop on escape noescape autoesc noautoesc outputformat`. User-defined directives are called `<@name/>`.
- The validator checks that `<#if>`, `<#list>`, `<#macro>`, `<#attempt>`, `<#switch>` and `<#function>` have matching closers, and that `<#else>`, `<#elseif>`, `<#recover>` and `<#case>` sit inside their parent. Names come from [fm-directives]; the placement rules are in the manual's per-directive pages, which were not fetched: **unverified**.
- `<#attempt>...<#recover>...</#attempt>` is the error-handling pair. NetSuite already swallows runtime errors (see "Null safety and missing fields"), so `<#recover>` has little to catch; whether it runs at all for those was not tested: **unverified**.
- `<#include "file.ftl">` of a file that doesn't exist prints nothing and raises no error [probe-stress]. Don't split a template across includes; keep shared markup in a `<#macro>`.
- **Square-bracket syntax isn't recognised next to angle brackets**: in an ordinary template `[#if x]…[/#if]` is printed as literal text while `<#if>` on the same line runs [probe-stress]. `pdf-validate.sh` warns (`freemarker.square-syntax`).
- Precedence: `?` built-ins bind tighter than `+`; `"a " + "b"?upper_case` upper-cases only `"b"` [fm-exp]. `>` and `<` inside `<#if>` can be mistaken for XML; writing `gt`, `lt` or parentheses is the usual FreeMarker practice, **unverified** here.
- Escaping: NetSuite escapes record field values before the XML parse (a customer name containing `&` arrived as `&amp;` in the merged XML and rendered) [probe-stress]. It does **not** escape your own string literals: `<#assign label = "Alpha & Omega">${label}` fails with "Error Parsing XML: The entity name must immediately follow the '&'". Write `&amp;` and `&lt;` inside a literal that gets printed; `pdf-validate.sh` reports the bare form as an error (`freemarker.string-markup`). `?html` and `?xml` exist but the 2.3.34 manual marks them deprecated [fm-builtins `_string`].
- Names for the validator: `freemarker.netsuiteFunctions` (the `nsformat_*` set), `freemarker.netsuiteModifiers` (`@label @title @url @list`), `freemarker.netsuiteDirectives` (`@filecabinet`).
