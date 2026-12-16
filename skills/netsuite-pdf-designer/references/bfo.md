# BFO syntax for NetSuite Advanced PDF templates

NetSuite renders Advanced PDF/HTML templates with the Big Faceless (BFO) Report Generator after FreeMarker has merged the data. The machine-readable allowlist is `data/bfo-support.json`; this page is the prose. Every claim names its source in brackets. A claim marked **unverified** is not pinned to a fetched source or a sandbox render; the few that remain say what it would take to check them.

Sources (fetched 2026-10-16):
- [bfo-userguide] http://bfo.com/products/report/docs/userguide.pdf (v1.1.63)
- [bfo-tags] http://bfo.com/products/report/docs/tags/ (element and attribute reference; attribute pages under `tags/atts/`)
- [ns-bfo] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_163732124124.html
- [ns-html4] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_163732214401.html
- [ns-source] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4454208098.html
- [ns-editor] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4454200103.html
- [ns-barcodes] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2868543.html
- [ns-fonts] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_3963046048.html
- [ns-pagebreaks] https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/bridgehead_4418819945.html
- [probe] NetSuite sandbox probe, 2026-10-15/16 (design spec section 2), extended by the 2026-10-23 skill QA run (table nesting, `position` placement) and the 2026-12-15 stress test in Sandbox 2 (`position:fixed` placement, barcode values, a missing `<head>` or XML declaration, CJK text, FreeMarker string literals) and the 2026-12-15 capability test in Sandbox 2 (graphs, vector shapes, `corner-radius`, `rotate`, colours and gradients, page setup on `<pbr>`, data-URI images). Where it disagrees with a document, the probe wins.
- [verify] Sandbox 2 verification pass, 2026-12-15: about 600 raw-XML and draft renders, each compared pixel for pixel with a control render that omits the attribute, value or element. Something is called working here only where the PDF showed its effect and the control lacked it; "ignored" means the two renders were identical.

Versions: BFO's reference is for 1.1.x; NetSuite's help lists BFO 1.2.10 (https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_N2862977.html). Treat BFO documentation as "documented", and only [probe] items as "tested in NetSuite".

## Document model

```xml
<?xml version="1.0"?>
<!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">
<pdf>
  <head> ...meta, link, style, macrolist... </head>
  <body> ...content... </body>
</pdf>
```

- One `<pdf>`, an optional `<head>`, a mandatory `<body>` [bfo-userguide, "Document Structure"]. NetSuite requires the XML declaration and the DOCTYPE, uses `<pdf>` rather than `<html>`, and forbids HTML5 declarations [ns-source]. A template with no `<head>` renders, and so does a template source with no XML declaration [probe]. `pdf-validate.sh` only warns about a missing `<head>`, but keeps a missing declaration an ERROR: it is stricter than NetSuite there on purpose, because [ns-source] requires the declaration and a raw-XML render is refused without it.
- XML rules: close every element, quote every attribute, self-close empty elements (`<br />`, `<img ... />`) [ns-source]. Escape `&` as `&amp;` (also in URLs), and write it that way inside a FreeMarker string literal that gets printed too: NetSuite escapes record fields but prints `<#assign name = "Alpha & Omega">${name}` as written, which fails with "The entity name must immediately follow the '&'" [probe]. Named entities need the DOCTYPE; the list is `entities` in the JSON [bfo-userguide, Appendix "Named Entities"].
- `&nbsp;` is defined by BFO. NetSuite help claims it isn't rendered [ns-html4], but a NetSuite sandbox shows it is: a production invoice template's header source contains `Phone: 913-555-0101&nbsp; &nbsp;Fax`, it rendered, and the merged output kept the entity [probe]. Leave it alone.
- `<pdfset>` wraps several `<pdf>` documents (statement templates). The merged output of a statement render uses `<html>` as the root of each document inside `<pdfset>`, not `<pdf>` [probe]. A PDF template printed as HTML also gets `<pdf>` converted to `<html>` [ns-source].
- **A broken stylesheet is dropped whole, without an error** [verify]. BFO's guide says invalid CSS is an error (CSS2 differences 4.2) [bfo-userguide], but NetSuite renders and silently drops every rule in the `<style>` block that holds an at-rule (`@media`, `@import`, `@page`, wherever it sits in the block), an unbalanced brace, or a declaration with an empty value (`color: ;`). Rules in a second `<style>` block still apply. An unknown property or a bad value in a `style` attribute is ignored on its own. Unknown tags are silently ignored [probe]. `pdf-validate.sh` warns about the at-rules.
- Selectors [verify]: `:first-child` and `:last-child` work. A rule with `:hover` applies to **every** element its selector matches, as if the pseudo-class were not there. A `::before` rule is dropped, and `content` draws nothing.

## Pages, size and margins

- `size` on `<body>` or `<pbr>` takes names such as `A4`, `Letter`, `Legal`, with `-landscape` appended to rotate (`Letter-landscape`); `size="A4"` equals `width="210mm" height="297mm"`. Default is Letter for en_US/en_CA, else A4 [bfo-userguide "Page Sizes"; bfo-tags `size`].
- Page margins are the `margin` attributes (`margin-top` etc.) on `<body>`/`<pbr>` [bfo-userguide "Pagination": `<pbr>` can set "page margins"].
- A percentage body width fails with "no size specified": use an absolute value, for example `<body width="595">` [ns-editor].
- Pagination: an element that does not fit moves to the next page or, if it can split, splits [bfo-userguide]. Only `table`, `ul`, `ol`, `p`, `pre`, `h1`-`h4` and `blockquote` split; a table nested in a `td` is cut off at the page bottom [bfo-userguide; ns-pagebreaks].
- `page-break-before/after/inside` are only recognised on direct children of `<body>` (and `join` on `tr`) [bfo-userguide, CSS2 differences 13.3]. Confirmed [verify]: `page-break-before: always` on a paragraph in a table cell did nothing, and on a body child it broke the page; `page-break-inside: avoid` on a body-child table moved the whole table to the next page instead of splitting it. For an explicit break use `<pbr/>`.

## Headers, footers and watermarks

```xml
<head><macrolist>
  <macro id="nlheader"> ...block content... </macro>
  <macro id="nlfooter"><p align="center">Page <pagenumber/> of <totalpages/></p></macro>
</macrolist></head>
<body header="nlheader" header-height="2.5in" footer="nlfooter" footer-height="0.5in"
      background-macro="nlwatermark" size="Letter"> ...
<pbr header="nlalt" header-height="2.2in" footer="nlfooter" footer-height="0.3in"/>
```

- Macros live in `<head><macrolist>`, each with an `id`; content cannot be bare text. Apply them with `header`, `footer`, `background-macro` on `body` or `pbr` [bfo-userguide "Headers, Footers and Macros"; bfo-tags `macro`].
- Header and footer need `header-height` / `footer-height`, or they are not applied; a template cannot have several headers [ns-bfo].
- `<pbr>` passes its attributes to the new page and all following pages [bfo-tags `pbr`]. `size="Letter-landscape"` and `padding` on a `<pbr>` switched a portrait document to a landscape appendix, with its own header, footer and background macro [probe].
- A different first page: give `<body>` the cover's attributes (no header, its own footer and background macro, a wide left padding beside a band) and the first `<pbr>` the attributes of every later page [probe].
- `background-macro` is how to place something at a fixed spot on the page; a plain `position:absolute` cannot be a child of `<body>` [bfo-tags `position`] (also failed in [probe]). A `<table width="100%" height="100%">` in the macro fills the whole sheet, margins included: a fixed-width coloured first cell makes a full-bleed side band, and a cell with `vertical-align: bottom` and very large pale text makes a watermark. Both draw behind the body [probe].

## Page numbers

- `<pagenumber/>` and `<totalpages/>` print the current page and the total. `size="2"` sets the digit allowance (default 3); `type="roman-lower"` etc. changes the format; `<pagenumber idref="id"/>` prints another element's page [bfo-userguide "Displaying the Page number"].
- They resolve at the end of layout, so they cannot be used inside FreeMarker declarations (`<#assign>`) [ns-bfo].
- NetSuite re-parses closed empty BFO tags as open/close pairs with a space [ns-editor]; keep `<pagenumber/>` self-closed in source.

## Tables

- Cells use `colspan`/`rowspan`; `<th>` is styled like `<td>` and has no extra behaviour [bfo-userguide "Tables"].
- Nest strictly: `<tr>` directly inside `<table>`, `<thead>`, `<tbody>` or `<tfoot>`; `<td>`/`<th>` directly inside `<tr>`; `<thead>`/`<tbody>`/`<tfoot>` directly inside `<table>`. Each of these elsewhere (a `<tr>` in `<body>` or a `<p>`, a `<td>` straight in `<table>`) failed the render with UNEXPECTED_ERROR [probe]. Rows a `<#macro>` emits are fine when the macro is called inside a table [probe].
- `border` on `<table>` is the table's outer border; use `cellborder` for every cell. `cellspacing` is not supported: use `cellmargin` [bfo-userguide; ns-editor] (`cellspacing="12"` drew the same as no attribute, and so did `border-spacing` [verify]). `cellpadding` exists [bfo-tags `table`].
- `<caption>` is dropped with its text, and a width on `<col>` (in a `<colgroup>` or directly in the table) does not size the column [verify]. Put a caption in a row or a paragraph, and widths on the cells.
- `table-layout="fixed"` sizes columns only from `width` and needs an explicit table `width`, else it falls back to `auto` [bfo-userguide "Table Layout algorithms"]. NetSuite's own example: `<table table-layout="fixed" width="200"><tr><td width="60%">` [ns-html4].
- Repeating headers: put header rows in `<thead>` (and totals in `<tfoot>`); they repeat on every page the table spans and have no effect otherwise. At most one of each per table; loose rows go into an implicit `<tbody>` [bfo-tags `tbody`].
- Line items from FreeMarker: put `<#list record.item as item>` around the `<tr>`; NetSuite's page-break page puts the header row inside the loop on `item_index==0` [ns-pagebreaks]. Very long cell text (over about 2,000 characters per NetSuite) can overflow one row; split it across rows with `?split(...)` as shown there.
- Collapsing borders are not implemented (`border-collapse: collapse` has no BFO effect; borders always draw around empty cells) [bfo-userguide, CSS2 differences 17.6]. NetSuite accepts the property and ignores it: the cell borders drew unchanged [verify].
- Nested tables hurt performance [ns FAQ https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_159984373188.html]. A multi-column block built as one row of cells holding tables doesn't split: when it doesn't fit, the whole block moves to the next page and leaves the rest of the page empty [probe].
- Bars drawn in pure markup: a one-row table of two cells, `width="${pct?c}%"` with a `background-color` and the rest as a pale track, with `padding: 0` and a `height` in the style. A grid of small cells, each filled or not, makes a column chart (one cell per 15 minutes, 31 columns and 18 rows rendered fine) [probe]. Write computed widths with `?c` (freemarker.md → Formatting).

## Text, divs and spans

- Text lives in paragraphs: `p`, `pre`, `h1`-`h4`, `blockquote`; inline elements (`b`, `i`, `u`, `span`, `a`...) only inside a paragraph [bfo-userguide "Text Elements"].
- Bare text directly in `body`, `li` or `td` gets an anonymous `<p>`; `div` is not on that list [bfo-userguide "Anonymous Paragraphs"]. In a NetSuite sandbox, `<div>FLEX-A</div>` drew nothing and `<p>` around it drew [probe]. Wrap text in `p`, `span` or a cell.
- `display` is `block`, `inline` or `none` only; the default is block, not inline [bfo-tags `display`; bfo-userguide, CSS2 differences 9.2.5]. Flex and grid are ignored: children stack [probe]. So are `inline-block`, `inline-flex`, `inline-grid`, `table`, `table-cell` and `list-item`: each drew exactly as a block [verify].
- `float="left|right"` makes a block inline and wraps text around it [bfo-userguide "Float positioning"].
- `position:relative` offsets with `left`/`top` (not `right`/`bottom`) [bfo-userguide, CSS2 differences 9.4]. `position:absolute` is relative to its parent and is not allowed as a child of `<body>` [bfo-tags `position`]. In a NetSuite sandbox it failed the render (UNEXPECTED_ERROR) on a `div`/`p` directly inside `<body>`, and rendered everywhere else tried: inside a table cell, inside a plain `div`, inside a `position:relative` parent [probe]. `position:fixed` fails the same way on a direct child of `<body>`: inline on a `div` or a `p`, and through a `<style>` rule that matches one. Inside a table cell it rendered, but misplaced [probe]. `position:sticky` is ignored. `top` and `left` offset a block whatever its `position`; `right` and `bottom` do nothing [verify].
- `max-width`, `max-height`, `z-index`, `word-spacing`, `text-shadow`, `font-size-adjust` are ignored [bfo-userguide, CSS2 differences], each confirmed by a render that matched one without it [verify]. Also ignored [verify]: `min-width` (on a cell and on a div), `box-sizing`, `box-shadow`, `opacity`, `transform` (use `rotate`), `transition`, `cursor`, `list-style-type` (use the `marker-type` attribute: `<ol marker-type="upper-roman">` drew I., II.), and `overflow: scroll` or `auto` (both draw as `visible`; `hidden` does clip). These do work [verify]: `min-height`, `letter-spacing`, `white-space: pre-wrap` (keeps spaces and line breaks and still wraps; `pre-line` is ignored), and `background: #rrggbb` as a shorthand for the colour. `border-radius` is ignored [probe]; BFO's own `corner-radius` (an attribute, or a CSS property; a length or a percentage of the width) rounds a `div` or a `td` with a background [bfo-tags; probe].
- `rotate="-90"` (degrees clockwise) turns a block about its centre [bfo-tags]. The block is laid out at its own width first: in a narrow cell, text wraps and then turns as a stacked, clipped column. Give the rotated text a cell wide enough for one line, and margin above and below for its turned length [probe].
- **Text colour:** a `color` in a `* { }` rule beats the colour a `td`, `th` or `tr` rule sets, because BFO wraps cell text in a paragraph that `*` matches: light text on a dark header row drew dark on dark. Put the text colour on `body` and let cells inherit [probe]; the validator warns.
- Units, measured from the drawn width of a bordered block [verify]: `pt`, `mm`, `cm`, `in`, `pc` (12pt), `em` and `%` are as CSS defines them, and a bare number means points. **`px` is 0.8pt, not 0.75pt**: `100px` drew 80pt wide and `font-size: 20px` matched 16pt. `rem` and `ex` collapse to no width. `vh`, `vw` and any unknown suffix are read as that many points (`80vw` and `80zz` both drew 80pt), not as a share of the page. See `lengthUnits` in the JSON.
- Borders [verify]: `border-style: none` removes a border; `hidden`, `double`, `groove`, `ridge`, `inset` and `outset` all draw as `solid`. The dotted and dashed styles are BFO's own [bfo-tags].

## Images

- Formats: PNG, JPEG, GIF, PBM, PGM, TIFF; animated GIF shows frame 1; size follows `dpi` (default from the file, else 72) unless `width`/`height` are set [bfo-userguide "Images"].
- Self-close `<img ... />`. URLs must be absolute and reachable without login: File Cabinet files need Available Without Login or Company-Wide Usage; Company-Wide files need the `<@filecabinet nstype="image" src="..."/>` directive https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_156630695265.html
- `background-image: url(...)` on a block works and draws behind its text [probe]. By default the image is stretched to the block. `background-position: right bottom` drew it at its own size, anchored to that corner and cropped; `background-size` is ignored, and `background-repeat: no-repeat` drew the same as leaving it out [verify]. BFO's own controls are `background-image-position` (`stretch` default, `repeat`, `center middle`...) and `background-image-dpi` [bfo-userguide "Drawing the Background"]. A `background-pdf` URL that doesn't exist is ignored without an error; a real one was not tried (**unverified**: it needs a PDF file URL).
- Escape `&` in image URLs as `&amp;`.
- A `data:image/png;base64,…` URI in `<img src>` renders: a logo embedded that way needs no File Cabinet file, at the cost of template size (two 10 KB logos added 27 KB) [probe].

## Fonts and nsfont

- Built in: Times/`serif`, Helvetica/`sans-serif`, Courier/`monospace`, Symbol, ZapfDingbats, plus CJK names. Any other face must be linked [bfo-userguide "Fonts"].
- A font is linked in `<head>`: `<link name="NotoSans" type="font" subtype="truetype" src="${nsfont.NotoSans_Regular}" src-bold="${nsfont.NotoSans_Bold}" src-italic="${nsfont.NotoSans_Italic}" src-bolditalic="${nsfont.NotoSans_BoldItalic}" bytes="2" />`, then `* { font-family: NotoSans, sans-serif; }` [ns-fonts]. `bytes="2"` for glyphs beyond Latin-1 [bfo-userguide "OpenType"].
- `nsfont` is a root populated without `addRecord` (`nsfont.NotoSans_Regular` is a `file:///...WEB-INF/fonts/NotoSans-Regular.ttf` path) [probe]. NetSuite's help does not enumerate its keys; the families it names are NotoSans, NotoSerif, NotoSansCJKsc/tc/jp/kr, NotoSansThai, NotoSansArabic, NotoSansHebrew and a few Indic scripts, each with Regular and Bold (NotoSans/NotoSerif also Italic and BoldItalic) [ns-fonts].
- NotoSans has no CJK glyphs: Chinese, Japanese or Korean text in a template that links only NotoSans is dropped without an error [probe]. Link the CJK family as NetSuite's standard templates do, `<link name="NotoSansCJKsc" type="font" subtype="opentype" src="${nsfont.NotoSansCJKsc_Regular}" src-bold="${nsfont.NotoSansCJKsc_Bold}" bytes="2" />` (`sc` Simplified Chinese, `tc` Traditional, `jp`, `kr`), and list it after NotoSans: `font-family: NotoSans, NotoSansCJKsc, sans-serif`.
- Your own font: upload the TTF to the File Cabinet and reference it with `subtype="opentype"` (not `truetype`) and the media URL [ns-fonts; https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4549515329.html]. `subset="false"` embeds the whole font (Arabic ligature fixes) [ns-fonts].
- `font-weight` only knows `normal` and `bold` [bfo-userguide "Text Attributes"]. Other values map onto those two [verify]: `bolder` and 500 to 800 draw bold; `lighter`, 100 to 400 and, oddly, 900 draw normal. `font-family` with a list means per-character fallback [bfo-userguide "Text Attributes"].
- `text-decoration`: `underline` and `line-through` work; `overline` and `blink` draw as no decoration [verify].

## Barcodes

`<barcode codetype="code128" showtext="true" value="${record.tranid}"/>`; `<barcode codetype="qrcode" showtext="false" height="150" width="150" value="..."/>` [ns-barcodes].

- `codetype` and `value` are required (a clear parse error names the missing one); `showtext` defaults to true, although [ns-barcodes] lists it as required [verify]. A `qrcode` needs a `width` or a `height` above 0 (one is enough; with neither, "Missing or zero width/height attribute for QRCode"). They also size `aztec`, `datamatrix`, `maxicode` and `pdf417`, which draw without them too, small. Linear codes size from `bar-width`: 1 is the default and 0.6 drew narrower [verify]. Preview in the editor shows nothing; render a PDF to see it [ns-barcodes].
- Every code type in NetSuite's table drew a barcode [verify]: aztec, codabar, code25, code25checksum, code25deutschenpost, code39, code39checksum, code128, databar, datamatrix, ean8, ean13, upca, intelligentmail, maxicode, pdf417, postnet, qrcode, rm4scc. The table's `deutchepostmatrix` is a misspelling that NetSuite refuses ("Illegal <barcode> codetype attribute"); `deutschepostmatrix` draws with a `height` or with neither size, and fails the render (UNEXPECTED_ERROR) whenever it has a `width`.
- Values that failed the render with UNEXPECTED_ERROR [probe; verify]: `ean13` with a non-digit, fewer than 12 digits, or 13 digits and a wrong check digit; `upca` with a non-digit, fewer than 11 digits, or 12 digits and a wrong check digit; `ean8` with a non-digit, fewer than 7 digits, or 8 digits and a wrong check digit; `code25` with a non-digit; `code39` with lower-case letters (spaces and `- . $ / + %` are fine); `codabar` without an upper-case A to D at both ends (`12345` and `a12345b` failed, `A12345B` drew). Two digits more than a full `ean13`, `upca` or `ean8` value draw as an add-on code beside it. `postnet` renders letters but drops them from the bars; `code128` takes lower case. An empty `value` and an unknown `codetype` get clear parse errors. `pdf-validate.sh` checks literal values and code types against exactly these (`bfo.barcode-value`, `bfo.barcode-codetype`); a `${…}` value is only known at render time.

## Colours, gradients and transparency

- Colours: named colours, `#rgb`, `#rrggbb`, `rgb(...)`, `cmyk(...)`, `spot(...)` [bfo-tags `defn`]. `alpha(40%, #165D7D)` rendered as a translucent fill [probe].
- No CSS gradients: `linear-gradient(...)` in `background-image` drew nothing [probe]. BFO's own `gradient(#a,#b)` colour works only as the `color` of a bargraph's `<gdata>`; as a `background-color`, attribute or CSS, on a `td` or a `div`, it fails the render with UNEXPECTED_ERROR [probe]. For a gradient look, step through tints in adjacent cells. `pdf-validate.sh` reports the background form as an ERROR and CSS gradients as a WARN.

## Graphs and vector shapes

All rendered in Sandbox 2; syntax from [bfo-tags]. They are block elements: put each in its own cell or block. Every attribute named in this section changed the PDF against a render without it [verify].

```xml
<piegraph width="105" height="105" display-key="boxed-right" display-percentage="with-key">
  <gdata name="Project" value="27.25" color="#165D7D" extend="6"/>   <!-- extend pulls the slice out -->
  <gdata name="Case time" value="5.25" color="#739BB1"/>
</piegraph>
<bargraph width="400" height="112" yaxis-label="Hours" bar-width="0.6" display-barvalues="top">
  <gdata name="Mon" value="9.75" color="#CCA15E"/>
  <gdata name="Tue" value="2.5" color="gradient(#165D7D,#D0DEE5)"/>
</bargraph>
<multibargraph width="300" height="150">   <!-- towerbargraph stacks the same data; depthbargraph rows them front to back -->
  <gdata name="2025" name2="Q1" value="12"/><gdata name="2025" name2="Q2" value="5"/>
  <gdata name="2026" name2="Q1" value="3"/><gdata name="2026" name2="Q2" value="9"/>
</multibargraph>
<floatingbargraph width="300" height="150"><gdata name="apples" min-value="10" mid-value="12" max-value="15"/></floatingbargraph>
<linegraph width="300" height="150" line-thickness="2">   <!-- areagraph takes the same children and fills them -->
  <datacurve name="Actual" color="#cc0000" marker="circle">
    <sample x="1" y="2"/><sample x="2" y="5"/><sample x="3" y="3"/>
  </datacurve>
</linegraph>
<shape width="120" height="120" background-color="#CCA15E" border="2" border-color="#165D7D"><shapepath>
  <moveto x="60" y="60"/><lineto x="60" y="0"/>
  <arcto width="120" height="120" startangle="0" endangle="120"/><lineto x="60" y="60"/>
</shapepath></shape>
<div width="100" height="100"><circle x="50" y="50" radius="40" background-color="#165D7D" border="4" border-color="#cc0000"/></div>
<ellipse width="100" height="50" border="1" background-color="#CCA15E"/>
```

- `width` and `height` are required on graphs; `gdata` needs `name` and `value`. Build the `gdata` rows with `<#list>`; write `value` with `?c`.
- **Graph types.** `bargraph` (one bar per `gdata`), `multibargraph` (bars grouped by `name`, one per `name2`), `towerbargraph` (the `name2` values stacked), `depthbargraph` (the `name2` series one behind another: give it `xrotation` and `yrotation`, or the back rows hide), `floatingbargraph` (`min-value`, `mid-value`, `max-value`: a bar from min to max, in two colours split at mid), `linegraph` and `areagraph` (one `<datacurve>` of `<sample x y>` points per line; an area graph stacks its curves unless `cumulative="false"`), `piegraph`. A `<simplecurve name method="java.lang.Math.sin">` in a `linegraph` with `min-x` and `max-x` drew a sine wave.
- **Keyword values, not `true`.** `display-barvalues` takes `top`, `middle` or `insidetop` and draws each bar's value there. `display-percentage` takes `inline` (on the slices) or `with-key`. `display-key` takes `none`, `boxed-bottom`, `boxed-right`, `boxed-top`, `boxed-left`, and on a pie also `flat-outer`, `rotated-outer` and inner/outer pairs such as `flat-inner-flat-outer`, which label the slices themselves. A pie's default is `boxed-bottom`; bar graphs draw no key until `display-key` is set. `"true"` is not one of the values and draws nothing, which is why the 2026-12-15 capability test saw no effect. `pdf-validate.sh` warns about it (`bfo.attribute-value`).
- **Axes** (every graph but the pie): `xaxis-label` and `yaxis-label` caption an axis; `xaxis-rotate` and `yaxis-rotate` turn the tick labels (degrees); `xaxis-color`, `xaxis-font-size`, `yaxis-color`, `yaxis-font-size` style them; `xaxis-formatter` and `yaxis-formatter` take `currency()`, `percentage()` (which multiplies by 100) or `none` (no labels); `min-y` and `max-y` set the range; `axes-color` colours the axis lines; `box-color` boxes the plot. The names in BFO's own example, `xaxis-rotation` and `xaxis-vertical-align`, do nothing: write `xaxis-rotate` and `xaxis-valign`. The shorthands `xaxis="…"`, `yaxis="…"` and `key="…"` do nothing either, and `xaxis-formatter-density` changed no render.
- **3-D.** `xrotation` and `yrotation` tilt any graph into a 3-D view (`zrotation` turns a pie). Only then do `bar-depth`, `curve-depth` and a pie's `pie-height` show. `round-bars="true"` draws cylinders (not on a `multibargraph`). `light-level` and `light-vector` changed nothing.
- **Colours and key.** `default-colors="#a, #b, …"` colours bars, slices and curves that have no `color` of their own; `outline-color` recolours their outlines. `key-font-size` and `key-color` style the key text, `keybox-color` and `keybox-border-color` its box. `font-size` on a graph is ignored, so the axis and key text stays BFO's default sans font, not the linked NotoSans.
- **Pie extras.** `other-percentage="30"` rolls every slice under that share into one slice named by `other-label`; `outer-key-percentage` moves small slices' labels outside (with an inner key); `display-zeros="true"` lists a zero slice in the key. `box-color` does nothing on a pie.
- **Lines and areas.** `line-thickness`, `min-x`, `max-x`, `x-stretch-to-zero`, `y-stretch-to-zero` and `max-data-points` change a `linegraph`; `xaxis-at-zero="false"` and `yaxis-at-zero="false"` move its axes off zero on data that crosses it. A `datacurve`'s `marker="circle"` adds a dot per point and `marker="circle only"` drops the line. On an `areagraph`, `cumulative="false"` overlays the curves and `draw-segments="false"` removes the vertical segment lines; `line-thickness`, `y-stretch-to-zero` and `yaxis-at-zero` change nothing there. `function-smoothness` is the number of points a `<simplecurve>` is sampled at, on a line or an area graph: 2 drew a single straight segment, 4 a coarse zigzag, 200 a smooth curve (the default looks like a dozen or so). It does nothing to a `<datacurve>`, which draws its own samples.
- **Shapes.** `border` and `border-color` outline a `shape`, a `circle` and an `ellipse`; `<bezierto cx1 cy1 cx2 cy2 x y>` draws a curved edge in a `shapepath`. Shapes don't overlap: two `<circle>`s in one `div` stack one under the other, so a donut can't be made from a pale circle over a coloured one.
- `<svg>` is not a BFO element and draws nothing [probe].

## Form fields and HTML elements BFO does not have

- `<input>` draws a PDF form field [verify]: `type="text"` a bordered box holding `value`, `type="checkbox"` or `"radio"` a box (ticked with `checked="true"`), `type="button"` a push button labelled with `value`. `type` is required ("Missing type attribute in <input>") and `width` sizes a text field. It is a block: inside a `<p>` it breaks the line. The field is live in the PDF, so use it only when the reader should type into the document.
- These **fail the render** with UNEXPECTED_ERROR [verify]: `<select>` and `<option>`, `<object>`, and a `<script>` anywhere in the body, a table cell included (in `<head>` it is ignored).
- These are ignored, each in its own way [verify]: `<caption>` is dropped with its text; `<col>` and `<colgroup>` size nothing; `<center>` draws its children uncentred; `<font>` draws its text but ignores `color`, `size` and `face` and loses the space after its closing tag; `<label>`, `<textarea>` and `<button>` draw their text as an ordinary paragraph; `<iframe>`, `<video>`, `<audio>` and `<canvas>` draw nothing themselves, and child elements inside them draw as if the wrapper weren't there.

## Silently ignored or breaking: quick list

| Construct | What happens | Source |
|---|---|---|
| `display:flex`, `display:grid` | ignored, children stack | [probe] |
| `border-radius` | ignored | [probe] |
| `rem` units | ignored (use em, pt) | [probe] |
| Text directly in `<div>` | not drawn | [probe] |
| `position:absolute` on a direct child of `<body>` | render fails, UNEXPECTED_ERROR | [probe], [bfo-tags] |
| `position:absolute` nested in a cell or block, relative parent or not | renders | [probe] |
| `position:fixed` on a direct child of `<body>`, inline or through a `<style>` rule | render fails, UNEXPECTED_ERROR | [probe] |
| `position:fixed` nested in a cell or block | renders, misplaced | [probe] |
| CJK text with only NotoSans linked | characters dropped, no error | [probe] |
| A barcode `value` its `codetype` cannot encode | render fails, UNEXPECTED_ERROR | [probe] |
| `<tr>`, `<td>`, `<th>`, `<thead>` outside their parent | render fails, UNEXPECTED_ERROR | [probe] |
| `&nbsp;` | NOT a problem: NetSuite help says unrendered, sandbox renders it (a production invoice template) | [probe] |
| `cellspacing`, `border-spacing` | ignored, use `cellmargin` | [ns-editor], [verify] |
| Percentage body width | "no size specified" error | [ns-editor] |
| `max-width`, `max-height`, `min-width`, `z-index`, `word-spacing`, `text-shadow`, `box-shadow`, `opacity`, `transform`, `box-sizing`, `right`, `bottom` | ignored | [bfo-userguide], [verify] |
| `border-collapse: collapse` | ignored: borders draw unchanged | [bfo-userguide], [verify] |
| `hidden`/`double`/`groove`/`ridge`/`inset`/`outset` borders | drawn as `solid` | [bfo-userguide], [verify] |
| `@media`, `@import`, `@page`, an unbalanced brace or an empty value in a `<style>` block | every rule in that block is dropped, no error | [verify] |
| `:hover` on a rule | the rule applies to every element it matches | [verify] |
| `::before`, `content` | dropped, draws nothing | [verify] |
| `display: inline-block`, `table`, `table-cell`, `list-item`, `inline-flex`, `inline-grid` | ignored, stays a block | [verify] |
| `px` | 0.8pt each, not 0.75pt | [verify] |
| `vh`, `vw`, an unknown unit | read as that many points | [verify] |
| `font-weight: 900` | draws normal (500 to 800 draw bold) | [verify] |
| `<select>`, `<option>`, `<object>`, `<script>` in the body | render fails, UNEXPECTED_ERROR | [verify] |
| `<caption>` | dropped with its text | [verify] |
| `display-barvalues="true"`, `display-key="true"`, `display-percentage="true"` | draw nothing: they take keywords (`top`, `boxed-right`, `inline`…) | [verify] |
| `codetype="deutchepostmatrix"` (as NetSuite's help spells it) | refused: write `deutschepostmatrix` | [verify] |
| Unclosed tags, bare `&`, unquoted attributes | XML parse error | [ns-source] |
| Unknown element (e.g. `<blink>`) | silently ignored | [probe] |
| `<svg>` | ignored, draws nothing | [probe] |
| `linear-gradient(...)` | ignored | [probe] |
| `gradient(...)` as a `background-color` (attribute or CSS) | render fails, UNEXPECTED_ERROR; fine as a bargraph `<gdata color>` | [probe] |
| `color` in a `*` rule | beats the text colour set on `td`/`th`/`tr` | [probe] |
| Two `<circle>`s in one block | stack, don't overlap | [probe] |
| `rotate` on text wider than its block | wraps, then turns as a clipped column | [probe] |
| A row of nested tables taller than the space left | moves whole to the next page | [probe] |
