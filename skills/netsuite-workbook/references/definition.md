# Datasets and workbooks as JSON

The format that `definitions/*.json` holds and that the `cp_workbook_rl` RESTlet reads and writes.
Every key not marked required may be left out. An unknown key, operator or name is refused with the
ones that exist, and a field that is wrong is named, so trying a definition is cheap.

A file holds one object: `{"dataset": {…}}` or `{"workbook": {…}}`, and its name is the object's id.

- [Dataset](#dataset) · [Conditions and values](#conditions-and-values) · [Workbook](#workbook)
- [Table tab](#table-tab) · [Pivot tab](#pivot-tab) · [Chart tab](#chart-tab)
- [Linked datasets](#linked-datasets) · [Tabs a definition cannot describe](#tabs-a-definition-cannot-describe)

## Dataset

```json
{
  "dataset": {
    "id": "custdataset_example_time",
    "name": "Example: time entries",
    "description": "Time of this fiscal year, one line per entry",
    "type": "timebill",
    "columns": [
      {"field": "id"},
      {"field": "trandate", "label": "Day"},
      {"field": "employee"},
      {"field": "customer"},
      {"field": "class"},
      {"field": "class.fullname", "alias": "class_path", "label": "Class path"},
      {"field": "employee^employee.entityid", "alias": "employee_id", "label": "Employee ID"},
      {"field": "isbillable", "label": "Billable"},
      {"field": "hours", "alias": "duration", "label": "Duration"},
      {"formula": "TO_NUMBER({hours})", "type": "FLOAT", "alias": "hours", "label": "Hours"},
      {"field": "memo"}
    ],
    "criteria": {"all": [
      {"field": "trandate", "operator": "WITHIN", "values": [{"range": "THIS_FISCAL_YEAR"}]},
      {"any": [
        {"field": "isbillable", "operator": "IS", "values": [true]},
        {"field": "hours", "operator": "GREATER_OR_EQUAL", "values": [0.25]}
      ]}
    ]}
  }
}
```

| Key | Meaning |
|---|---|
| `id` | `custdataset_…`, lowercase letters, digits, underscores. Cannot change later. Required in a file |
| `name` | required, at most 50 characters |
| `description` | at most 500 characters |
| `type` | required: the record, as SuiteQL names it: `transaction`, `timebill`, `customer`, `customrecord_…`. Cannot change later |
| `columns` | required, at least one |
| `criteria` | which rows are in; see below |
| `sharedWithAll` | `true`: everyone can use it. Sharing with roles or people is only possible in the UI |
| `owner` | internal id of an employee; without it, whoever saves it first |

**A column** is a `field` or a `formula`:

- `field` is a path. The last part is the field, and every part before it a join:
  `transactionlines.class`, `transactionlines.accountingimpact.debit`, `class.fullname`.
- A field that can point to several kinds of records needs the kind after `^`:
  `employee^employee.entityid`, `entity^customer.email`, `transactionlines.item^item.itemid`.
- A join from the other side names the field that points here, then `<` and the record it is on:
  `customer<timebill.hours` on a `customer` dataset is the hours of its time entries, with one row
  per entry.
- `formula` is SQL with fields in braces, `{transactionlines.netamount} * -1`, and needs a `type`
  (`STRING`, `CLOBTEXT`, `INTEGER`, `FLOAT`, `PERCENT`, `DATE`, `DATETIME`, `DURATION`, `BOOLEAN`)
  and an `alias`. `NVL` and `NULLIF` do not work straight on an amount: `NVL(TO_NUMBER({taxtotal}), 0)`.
  One row on which a formula fails stops every run that uses the column, so divide by
  `NULLIF(TO_NUMBER({taxtotal}), 0)`. In a text, a record is `{employee#display}` by its name,
  `{class#hierarchy}` by its path and `TO_CHAR({employee})` by its id, and a date needs a format:
  `TO_CHAR({trandate}, 'YYYY-MM-DD')`.
- `alias` is the name that tabs use: letters, digits and underscores. Without it, a field has the
  last part of its path. Two columns cannot have the same alias or the same field.
- `label` is what people see. Leave it out to keep NetSuite's own label for a field.

Include a column that is never empty, usually `id`: tabs count rows by counting that column.

Columns and criteria that are often needed:

| For | In the dataset |
|---|---|
| hours | `timebill`; `hours` is a duration, so calculate and filter with `TO_NUMBER({hours})` as `FLOAT` |
| the customer of time entries | `customer` is often a project there, so as `STRING`: `NVL({customer^job.customer.entityid}, {customer^customer.entityid})` |
| invoices, one row each | `transaction` without any `transactionlines` field; `type ANY_OF ["CustInvc"]`; `tranid`, `trandate`, `duedate`, `entity`, `status`, `foreigntotal` (with tax) |
| what is still open on them | `foreignamountunpaid` |
| invoiced before tax, per line | `{transactionlines.netamount} * -1` as `FLOAT`; `transactionlines.mainline` and `transactionlines.taxline` both `IS [false]` |
| only what is in the books | `posting IS [true]` |
| general ledger | `transactionlines.accountingimpact`, as in the [revenue example](#linked-datasets) |

**Criteria** are a condition, `{"all": […]}` or `{"any": […]}`, nested as deep as needed. A plain list
means `all`. A condition has a `field`, or a `formula` with its `type`, and it need not be a column.

## Conditions and values

```json
{"field": "trandate", "operator": "WITHIN", "values": ["2026-01-01", "2026-03-31"]}
```

`values` is always a list. Operators by the kind of field (each `_NOT` is the opposite):

| Field | In datasets and table filters | In filters of pivots and charts |
|---|---|---|
| a record, such as `class` | `ANY_OF`, `ANY_OF_NOT`, `EMPTY`, `EMPTY_NOT` | the same |
| the internal id itself | those, and the comparisons | `ANY_OF`, `ANY_OF_NOT`, `EMPTY`, `EMPTY_NOT` |
| multiple select | `MN_INCLUDE` (any of these), `MN_INCLUDE_ALL`, `MN_INCLUDE_EXACTLY`, `MN_EXCLUDE`, `MN_EXCLUDE_ALL`, `MN_EXCLUDE_EXACTLY` | put it in the dataset |
| text | `IS`, `CONTAIN`, `START_WITH`, `ENDWITH`, `ANY_OF`, `EMPTY`, each also with `_NOT` | `ANY_OF`, `ANY_OF_NOT`, `EMPTY`, `EMPTY_NOT` |
| long text | `IS`, `CONTAIN`, `START_WITH`, `EMPTY`, each also with `_NOT` | not possible |
| number | comparisons: `EQUAL`, `EQUAL_NOT`, `GREATER`, `GREATER_OR_EQUAL`, `LESS`, `LESS_OR_EQUAL`, `BETWEEN`, `BETWEEN_NOT`; also `ANY_OF`, `EMPTY`, and their `_NOT` | the same |
| amount, percent | the comparisons, `EMPTY`, `EMPTY_NOT` | the same |
| duration | the comparisons in hours, `EMPTY`, `EMPTY_NOT` | not possible; use a formula column such as `TO_NUMBER({hours})` |
| date, date with time | `ON`, `BEFORE`, `ON_OR_BEFORE`, `AFTER`, `ON_OR_AFTER`, `WITHIN`, `EMPTY`, and `ON_NOT`, `WITHIN_NOT`, `EMPTY_NOT` | the same |
| accounting period | those of dates with a `{"period"}`, and `ANY_OF`, `ANY_OF_NOT` with ids | `ANY_OF`, `ANY_OF_NOT`, `EMPTY`, `EMPTY_NOT` |
| true/false | `IS` with `[true]` or `[false]` | the same |

Values:

- **Texts** keep their quotes, also when they look like numbers: `["6000"]`.
- **Records are internal ids, never names**: `[12, 15]`. Transaction types and other lists with texts
  as ids take those: `["CustInvc"]`. `["Invoice"]` is no error there and finds nothing. Names need
  [`compare`](#names-paths-and-consolidated-amounts).
- `null` in a list stands for "empty": `"ANY_OF", [12, null]`. The word `"null"` cannot be compared with.
- **Dates** are `2026-01-31`; with a time `2026-01-31T13:00`. On a field with a time, a dataset takes no
  plain day: whole days are `ON_OR_AFTER 2026-02-01T00:00` and `BEFORE 2026-03-01T00:00`.
- **A range** moves along with today: `{"range": "LAST_MONTH"}`. With `WITHIN` it is the whole range.
  With one-sided operators it is the edge the words suggest: `ON_OR_AFTER` and `BEFORE` take the first
  day, `AFTER` and `ON_OR_BEFORE` the last. `"edge": "start"` or `"end"` overrules that. Pivots and
  charts can only compare with the last day.
- **Relative days**, in datasets and tables only: `{"relative": "DAYS_AGO", "value": 30}`. Units:
  `SECONDS`, `MINUTES`, `HOURS`, `DAYS`, `WEEKS`, `MONTHS`, `QUARTERS`, `YEARS`, with `_AGO` or
  `_FROM_NOW`. `WITHIN` takes two of them, the earliest first.
- **Accounting periods**, in datasets and tables only: `{"period": "LAST_PERIOD"}`. Add
  `"adjustments": true` to include adjustment periods. The account needs to have the period: in January,
  before the new year is set up, everything with `THIS_PERIOD` fails, in NetSuite's page too. It can be
  saved all the same, and works from the day the periods are there.
- **The person looking**: `{"group": "me"}` on an employee field. In a preview, that is the user of the
  `netsuite-cli` account.
- **Upper and lower case** make no difference unless `"caseSensitive": true` stands next to the operator.
  Lists are the exception: in datasets and tables, `ANY_OF` and `ANY_OF_NOT` want the exact case of a text.
  For any case, use `{"any": […]}` with one `IS` per text. In filters of pivots and charts case never matters.

Ranges, the common ones of 133: `TODAY`, `YESTERDAY`, `THIS_WEEK`, `LAST_WEEK`, `THIS_MONTH`,
`THIS_MONTH_TO_DATE`, `LAST_MONTH`, `LAST_MONTH_TO_DATE`, `MONTH_BEFORE_LAST`, `NEXT_MONTH`,
`THIS_FISCAL_QUARTER`, `THIS_FISCAL_QUARTER_TO_DATE`, `LAST_FISCAL_QUARTER`, `THIS_FISCAL_YEAR`,
`THIS_FISCAL_YEAR_TO_DATE`, `LAST_FISCAL_YEAR`, `LAST_FISCAL_YEAR_TO_DATE`, `THIS_YEAR`, `LAST_YEAR`,
`SAME_MONTH_LAST_FISCAL_YEAR`, `SAME_FISCAL_QUARTER_LAST_FISCAL_YEAR`, `PREVIOUS_MONTHS_THIS_FISCAL_YEAR`,
`THIRTY_DAYS_AGO`, `NINETY_DAYS_AGO`, `LAST_ROLLING_QUARTER`, `LAST_ROLLING_HALF`, `LAST_ROLLING_YEAR`.

Periods: `THIS_PERIOD`, `LAST_PERIOD`, `PERIOD_BEFORE_LAST`, `SAME_PERIOD_LAST_FY`,
`SAME_PERIOD_LAST_FISCAL_QUARTER`, `LAST_PERIOD_ONE_FISCAL_YEAR_AGO`, `THIS_FISCAL_QUARTER`,
`THIS_FISCAL_QUARTER_TO_PERIOD`, `LAST_FISCAL_QUARTER`, `SAME_FISCAL_QUARTER_LAST_FY`,
`THIS_FISCAL_YEAR`, `THIS_FISCAL_YEAR_TO_PERIOD`, `LAST_FISCAL_YEAR`, `LAST_FISCAL_YEAR_TO_PERIOD`,
`FIRST_FISCAL_QUARTER_THIS_FY` to `FOURTH_…` and the same with `_LAST_FY`, `LAST_ROLLING_18_PERIODS`,
`LAST_ROLLING_6_FISCAL_QUARTERS`.

### Names, paths and consolidated amounts

```json
{"field": "class", "compare": "path", "operator": "START_WITH", "values": ["Services"]}
```

`compare` says what to compare when it is not the internal id or the plain amount:

| `compare` | Compares |
|---|---|
| `name` | the name of the record: `Tax` |
| `path` | the names of all its levels: `Services : Tax`. Only records with parents have one, such as classes and departments |
| `consolidated` | the amount at the consolidated exchange rate |

- **In the criteria of a dataset**, names and paths take every operator for texts, and `null` for blanks.
  `START_WITH` on the path is the way to say "this class and everything below it". It also takes other
  classes that begin alike; for exactly one tree use `{"any": […]}` with `IS ["Services"]` and
  `START_WITH ["Services : "]`. NetSuite saves such a condition as a formula, `{class#hierarchy}`, and so
  it comes back.
- **In the filter of a table**, names and paths only take `ANY_OF` and `ANY_OF_NOT`, without `null`. Here
  case makes no difference, unless `caseSensitive` says so.
- **Filters of pivots and charts** have no `compare`. Put the condition in the dataset.

## Workbook

```json
{
  "workbook": {
    "id": "custworkbook_example_time",
    "name": "Example: time",
    "tabs": [
      {
        "type": "table",
        "name": "Entries",
        "dataset": "custdataset_example_time",
        "columns": [
          {"column": "trandate", "sort": {"descending": true}},
          {"column": "employee", "sort": {}},
          {"column": "class", "show": "path", "width": 260},
          {"column": "hours", "filter": {"operator": "GREATER", "values": [0]}},
          {"column": "memo", "label": "What was done", "width": 400}
        ]
      },
      {
        "type": "pivot",
        "name": "Hours by class and month",
        "dataset": "custdataset_example_time",
        "rows": [
          {"column": "class", "hierarchy": "levels", "total": "first"},
          {"column": "employee", "sort": {"by": "hours", "descending": true}}
        ],
        "columns": [{"group": [{"column": "trandate", "date": "year"}, {"column": "trandate", "date": "month"}], "total": "last"}],
        "measures": [
          {"id": "hours", "column": "hours", "aggregation": "sum", "label": "Hours", "format": {"type": "decimal", "decimals": 1, "thousandsSeparator": "comma"}},
          {"id": "entries", "column": "id", "aggregation": "count", "label": "Entries"},
          {"id": "average", "formula": "{hours} / {entries}", "label": "Hours per entry"}
        ]
      },
      {
        "type": "chart",
        "name": "Hours per month",
        "dataset": "custdataset_example_time",
        "chartType": "column",
        "stacking": "normal",
        "title": "Hours per month",
        "category": [{"column": "trandate", "date": "month", "label": "Month"}],
        "legend": [{"column": "isbillable", "label": "Billable"}],
        "measures": [{"id": "hours", "column": "hours", "aggregation": "sum", "label": "Hours", "axisTitle": "Hours"}]
      }
    ]
  }
}
```

`id` (`custworkbook_…`), `name`, `description`, `sharedWithAll` and `owner` are as in a dataset.
`tabs` needs at least one, and their order is the order on screen. `links` is for linked datasets.

Each tab has a `type`, a `name` (at most 200 characters) and the `dataset` it shows. Leave `id` out of a
new tab, and keep the ids of saved ones: without its id, a tab with another name is a new tab. In a workbook
that is new itself, tabs and links that come from another one get ids of their own. Datasets that come with
NetSuite (`stddataset…`) cannot be used here; save a copy of the definition under an id of your own.

## Table tab

`columns` needs at least one. The same dataset column may come more than once.

| Key | Meaning |
|---|---|
| `column` | required: the alias of a dataset column |
| `label` | another heading than the dataset's |
| `width` | in pixels |
| `show` | for a record: `name` (as without it), `id`, or `path` for the whole hierarchy |
| `consolidate` | `true`: the amount at the consolidated exchange rate |
| `convertTo` | `{"currency": 1, "date": "2026-01-31"}`: in another currency; without `date`, at today's rate |
| `sort` | `{}` ascending, or with `descending`, `caseSensitive`, `blanksLast`. Several sorts apply in the order of the columns, or of their `priority` (1 first) |
| `filter` | `{"operator", "values"}`, with `caseSensitive` or `compare`. `{"all": […]}` and `{"any": […]}` combine comparisons such as `GREATER`, `AFTER` or `CONTAIN`; `ANY_OF`, a range and `IS [true]` stand alone |
| `conditionalFormat` | `{"rules": […]}`, see [colours and icons](#colours-and-icons) |

## Pivot tab

| Key | Meaning |
|---|---|
| `dataset` or `link` | required: one of them |
| `rows`, `columns` | lists of dimensions, outermost first |
| `measures` | required: at least one that is not hidden |
| `filters` | conditions on dataset columns, all of them have to be true |
| `measureFilter` | keeps only the rows or columns whose measure passes |
| `compact` | `true`: all row levels in one indented column |
| `freezeHeaders` | `{"rows": true, "columns": true}`, either or both |

**A dimension** is a dataset column and how to use it:

| Key | Meaning |
|---|---|
| `column` | required |
| `date` | for a date: `year`, `quarter`, `month`, `day` (of the month), `dayOfWeek` (1 is Monday), or `date`, which is the plain date as without it |
| `weekBased` | `true` with `date` `year`, `dayOfWeek` or `date`: by NetSuite's week calendar |
| `hierarchy` | for a record with parents: `levels` (one row per level, with the children below) or `path` (`Parent : Child`) |
| `consolidate`, `convertTo` | for an amount, as in a table |
| `label` | another heading |
| `sort` | as in a table, without `priority`; `{"by": "hours"}` sorts by a measure; `"none"` leaves NetSuite's order. Without `sort`: ascending |
| `total` | `first` or `last`: a line with the total of this dimension. On the outermost one it is the grand total |
| `totalEachLevel` | `true` with `hierarchy` `levels` and a `total`: also a total for every level |

Month numbers say nothing about the year, so give each period its year with a group:
`{"group": [{"column": "trandate", "date": "year"}, {"column": "trandate", "date": "month"}], "total": "last"}`.
A group shows its columns side by side as one level. It takes `total` and `sort` (by a measure only);
its columns take the keys above except `total`. Use one group for the rows and one for the columns:
NetSuite's page does not sort a second one.

Do not use the same column in two places, such as a row and a column. NetSuite's page can show that, but
it cannot be previewed. Two parts of one date, or two columns inside one group, are fine.

**A measure** has an `id`, which other parts of the tab use, and one of:

- `column` with an `aggregation`: `sum`, `average`, `median`, `min`, `max`, `count`, `countDistinct`.
  Numbers and durations take all; amounts all but `median`; texts, dates and true/false `min`, `max`
  and the counts; records only the counts. An amount that can be in several currencies only takes
  `sum`, or the others with `"consolidate": true`. `count` skips empty values. To count combinations,
  such as days that somebody worked, count a formula column that joins them:
  `TO_CHAR({employee}) || ' ' || TO_CHAR({trandate}, 'YYYY-MM-DD')` as `STRING`, with `countDistinct`.
- `formula`: other measures in braces, `+ - * /` and parentheses. No numbers and no functions: put those
  in a formula column of the dataset. A measure that is only there for a formula gets
  `"hidden": true`.

It also takes `label`, `consolidate` or `convertTo`, and:

- `format`: `{"type": "decimal", "decimals": 1}`. Types `integer`, `decimal`, `percent`, `scientific`,
  `currency`, `currencyHighPrecision`. With `negative` (`minus`, `minusRed`, `parentheses`,
  `parenthesesRed`), `unit` (`thousands`, `millions`, `billions`), `thousandsSeparator` (`comma`,
  `period`, `space`, `apostrophe`, `none`), `decimalSeparator` (`comma`, `period`), `prefix`, `suffix`,
  and for currencies `symbol` (`default`, `before`, `after`, `none`).
- `conditionalFormat`: `{"rules": […], "totals": true}`; `totals` also colours the total lines.

### Colours and icons

```json
{"rules": [
  {"operator": "GREATER_OR_EQUAL", "values": [40], "background": "#A1CAB0"},
  {"operator": "LESS", "values": [10], "icon": {"image": "STATUS_WARNING", "color": "yellow"}}
]}
```

A rule has an operator, its values, and a `background` (`#RRGGBB`), an `icon`, or both. Measures compare
numbers; table columns numbers or texts. Icons: `ARROW_DIAGONAL_DOWN`, `ARROW_DIAGONAL_UP`, `MOVE_DOWN`,
`MOVE_UP`, `MOVE_RIGHT`, `INDICATOR_DOWN`, `INDICATOR_UP`, `MINUS`, `STATUS_SUCCESS`, `STATUS_WARNING`,
`FAILED`, `FLAG`, `AVAILABLE`, `BLOCKED`, `SHAPE_DIAMOND`, `NULL_VALUE`; in `black`, `green`, `yellow`
or `red`.

### Filters of pivots and charts

```json
{
  "filters": [
    {"column": "trandate", "operator": "WITHIN", "values": [{"range": "THIS_FISCAL_YEAR"}]},
    {"column": "trandate", "date": "month", "operator": "ANY_OF", "values": [1, 2, 3]},
    {"column": "class", "operator": "ANY_OF", "values": [12], "includeChildren": true},
    {"column": "hours", "any": [{"operator": "GREATER", "values": [8]}, {"operator": "LESS", "values": [0.25]}]}
  ],
  "measureFilter": {"column": "employee", "measure": "hours", "top": 10}
}
```

- A filter has a `column`, for a date optionally the part of it (`date`, `weekBased`), and the operator
  with its values. `all` and `any` combine several for numbers, amounts and dates.
- `includeChildren` also takes the records below. Only here: a dataset or a table never includes
  children, and a dataset compares the `path` instead. It does not go with `null` next to other values:
  NetSuite finds nothing then. "Not under 12, and not blank" is two filters, `ANY_OF_NOT [12]` with
  `includeChildren` and `EMPTY_NOT`.
- `measureFilter` needs a `column` that is a row or column of the tab and the `measure` to go by, and
  `top`, `bottom`, or an operator with values: `{"column": "class", "measure": "hours", "operator":
  "GREATER", "values": [100]}`.

## Chart tab

A chart is a pivot drawn differently. `dataset` or `link`, `measures`, `filters` and `measureFilter` are
the same. In place of rows and columns:

| Key | Meaning |
|---|---|
| `chartType` | required: `column`, `bar`, `line`, `area` |
| `category` | the dimensions along the axis |
| `legend` | the dimensions that make the series |
| `stacking` | `none` (as without it), `normal`, `percent` |
| `title`, `subtitle` | at most 140 characters |
| `categoryTitle` | the title of the category axis; the other axis takes the `axisTitle` of the measure |

A chart has no `group`, no `total`, and texts and dates can only be counted. To have year and month on
the axis, put both in `category`.

## Linked datasets

```json
{
  "workbook": {
    "id": "custworkbook_example_linked",
    "name": "Example: time and revenue",
    "links": [{
      "id": "custdslink_example_linked_by_class",
      "datasets": ["custdataset_example_time", "custdataset_example_revenue"],
      "on": [["class", "class"], ["trandate", "trandate"]]
    }],
    "tabs": [{
      "type": "pivot",
      "name": "Revenue per hour",
      "link": "custdslink_example_linked_by_class",
      "rows": [{"column": "custdataset_example_time.class", "label": "Class", "total": "last"}],
      "measures": [
        {"id": "hours", "column": "custdataset_example_time.hours", "aggregation": "sum", "label": "Hours"},
        {"id": "revenue", "column": "custdataset_example_revenue.revenue", "aggregation": "sum", "label": "Revenue"},
        {"id": "per_hour", "formula": "{revenue} / {hours}", "label": "Revenue per hour"}
      ]
    }]
  }
}
```

A link joins two datasets of a workbook for pivots and charts. `on` pairs an alias of the first with one
of the second, and both have to be of the same type: two classes, two dates, two texts. The id starts
with `custdslink_` and the workbook's own part (`example_linked_` here); NetSuite gives it another one
when it saves the workbook, and `deploy` writes that into the definition.

- Columns are written `<dataset id>.<alias>`.
- **Rows and columns have to be linked columns**, from either side. With any other column, all numbers
  of the other dataset land on one empty row.
- A value that only one of the datasets has gets its row too, and the measures of the other stay empty.
- A record and the internal id of that record are different types. Link a text both can show, such as
  `entityid` on one side and `employee^employee.entityid` on the other.
- Tables cannot use links.

The second dataset of this example:

```json
{
  "dataset": {
    "id": "custdataset_example_revenue",
    "name": "Example: revenue lines",
    "type": "transaction",
    "columns": [
      {"field": "id"},
      {"field": "trandate"},
      {"field": "type"},
      {"field": "transactionlines.class", "alias": "class"},
      {"field": "transactionlines.accountingimpact.account", "alias": "account"},
      {"formula": "{transactionlines.accountingimpact.amount} * -1", "type": "FLOAT", "alias": "revenue", "label": "Revenue"}
    ],
    "criteria": [
      {"field": "trandate", "operator": "WITHIN", "values": [{"range": "THIS_FISCAL_YEAR"}]},
      {"field": "posting", "operator": "IS", "values": [true]},
      {"field": "transactionlines.accountingimpact.account.accttype", "operator": "ANY_OF", "values": ["Income"]}
    ]
  }
}
```

## Tabs a definition cannot describe

`{"type": "stored", "id": "custpivot…", "name": "…"}` stands for a tab that uses something this format
has no words for, such as an expression a script wrote. Leave it as it is and it stays as it is saved.
Its name and place can change, and taking it out removes the tab.

When only a part of a tab cannot be described, `pull` lists it as "not in the definition". The tab keeps
it as long as its definition does not change. Changing the tab drops those parts, so `deploy` refuses
that until `--accept-losses`.
