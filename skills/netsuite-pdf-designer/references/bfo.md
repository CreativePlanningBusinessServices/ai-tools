# BFO syntax for NetSuite Advanced PDF templates

NetSuite renders Advanced PDF/HTML templates with the Big Faceless (BFO) Report Generator after FreeMarker has merged the data. The machine-readable allowlist is `data/bfo-support.json`; this page is the prose. Every claim names its source in brackets. A claim marked **unverified** is not pinned to a fetched source or a sandbox render.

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
- Invalid CSS is an error, not ignored (CSS2 differences 4.2) [bfo-userguide]. Unknown tags and unsupported CSS values that parse are silently ignored [probe].

## Pages, size and margins

- `size` on `<body>` or `<pbr>` takes names such as `A4`, `Letter`, `Legal`, with `-landscape` appended to rotate (`Letter-landscape`); `size="A4"` equals `width="210mm" height="297mm"`. Default is Letter for en_US/en_CA, else A4 [bfo-userguide "Page Sizes"; bfo-tags `size`].
- Page margins are the `margin` attributes (`margin-top` etc.) on `<body>`/`<pbr>` [bfo-userguide "Pagination": `<pbr>` can set "page margins"].
- A percentage body width fails with "no size specified": use an absolute value, for example `<body width="595">` [ns-editor].
- Pagination: an element that does not fit moves to the next page or, if it can split, splits [bfo-userguide]. Only `table`, `ul`, `ol`, `p`, `pre`, `h1`-`h4` and `blockquote` split; a table nested in a `td` is cut off at the page bottom [bfo-userguide; ns-pagebreaks].
- `page-break-before/after/inside` are only recognised on direct children of `<body>` (and `join` on `tr`) [bfo-userguide, CSS2 differences 13.3]. For an explicit break use `<pbr/>`.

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
- `border` on `<table>` is the table's outer border; use `cellborder` for every cell. `cellspacing` is not supported: use `cellmargin` [bfo-userguide; ns-editor]. `cellpadding` exists [bfo-tags `table`].
- `table-layout="fixed"` sizes columns only from `width` and needs an explicit table `width`, else it falls back to `auto` [bfo-userguide "Table Layout algorithms"]. NetSuite's own example: `<table table-layout="fixed" width="200"><tr><td width="60%">` [ns-html4].
- Repeating headers: put header rows in `<thead>` (and totals in `<tfoot>`); they repeat on every page the table spans and have no effect otherwise. At most one of each per table; loose rows go into an implicit `<tbody>` [bfo-tags `tbody`].
- Line items from FreeMarker: put `<#list record.item as item>` around the `<tr>`; NetSuite's page-break page puts the header row inside the loop on `item_index==0` [ns-pagebreaks]. Very long cell text (over about 2,000 characters per NetSuite) can overflow one row; split it across rows with `?split(...)` as shown there.
- Collapsing borders are not implemented (`border-collapse: collapse` has no BFO effect; borders always draw around empty cells) [bfo-userguide, CSS2 differences 17.6]. Whether NetSuite ignores or rejects it is **unverified**.
- Nested tables hurt performance [ns FAQ https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_159984373188.html]. A multi-column block built as one row of cells holding tables doesn't split: when it doesn't fit, the whole block moves to the next page and leaves the rest of the page empty [probe].
- Bars drawn in pure markup: a one-row table of two cells, `width="${pct?c}%"` with a `background-color` and the rest as a pale track, with `padding: 0` and a `height` in the style. A grid of small cells, each filled or not, makes a column chart (one cell per 15 minutes, 31 columns and 18 rows rendered fine) [probe]. Write computed widths with `?c` (freemarker.md → Formatting).

## Text, divs and spans

- Text lives in paragraphs: `p`, `pre`, `h1`-`h4`, `blockquote`; inline elements (`b`, `i`, `u`, `span`, `a`...) only inside a paragraph [bfo-userguide "Text Elements"].
- Bare text directly in `body`, `li` or `td` gets an anonymous `<p>`; `div` is not on that list [bfo-userguide "Anonymous Paragraphs"]. In a NetSuite sandbox, `<div>FLEX-A</div>` drew nothing and `<p>` around it drew [probe]. Wrap text in `p`, `span` or a cell.
- `display` is `block`, `inline` or `none` only; the default is block, not inline [bfo-tags `display`; bfo-userguide, CSS2 differences 9.2.5]. Flex and grid are ignored: children stack [probe].
- `float="left|right"` makes a block inline and wraps text around it [bfo-userguide "Float positioning"].
- `position:relative` offsets with `left`/`top` (not `right`/`bottom`) [bfo-userguide, CSS2 differences 9.4]. `position:absolute` is relative to its parent and is not allowed as a child of `<body>` [bfo-tags `position`]. In a NetSuite sandbox it failed the render (UNEXPECTED_ERROR) on a `div`/`p` directly inside `<body>`, and rendered everywhere else tried: inside a table cell, inside a plain `div`, inside a `position:relative` parent [probe]. `position:fixed` fails the same way on a direct child of `<body>`: inline on a `div` or a `p`, and through a `<style>` rule that matches one. Inside a table cell it rendered, but misplaced [probe].
- `max-width`, `max-height`, `z-index`, `word-spacing`, `text-shadow`, `font-size-adjust` are ignored [bfo-userguide, CSS2 differences]. `border-radius` is ignored [probe]; BFO's own `corner-radius` (an attribute, or a CSS property; a length or a percentage of the width) rounds a `div` or a `td` with a background [bfo-tags; probe].
- `rotate="-90"` (degrees clockwise) turns a block about its centre [bfo-tags]. The block is laid out at its own width first: in a narrow cell, text wraps and then turns as a stacked, clipped column. Give the rotated text a cell wide enough for one line, and margin above and below for its turned length [probe].
- **Text colour:** a `color` in a `* { }` rule beats the colour a `td`, `th` or `tr` rule sets, because BFO wraps cell text in a paragraph that `*` matches: light text on a dark header row drew dark on dark. Put the text colour on `body` and let cells inherit [probe]; the validator warns.
- Units: `pt`, `mm`, `in`, `em`, `%` and bare numbers (points) appear in BFO's pages; `px` appears in NetSuite's font sample [ns-fonts] but is **unverified** in BFO's pages. `rem` is ignored [probe]. See `lengthUnits` in the JSON.

## Images

- Formats: PNG, JPEG, GIF, PBM, PGM, TIFF; animated GIF shows frame 1; size follows `dpi` (default from the file, else 72) unless `width`/`height` are set [bfo-userguide "Images"].
- Self-close `<img ... />`. URLs must be absolute and reachable without login: File Cabinet files need Available Without Login or Company-Wide Usage; Company-Wide files need the `<@filecabinet nstype="image" src="..."/>` directive https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/subsect_156630695265.html
- `background-image: url(...)` on a block works and draws behind its text; use `background-repeat: no-repeat` for a single copy [probe]. BFO's own controls are `background-image-position` (`stretch` default, `repeat`, `center middle`...) and `background-image-dpi` [bfo-userguide "Drawing the Background"].
- Escape `&` in image URLs as `&amp;`.
- A `data:image/png;base64,…` URI in `<img src>` renders: a logo embedded that way needs no File Cabinet file, at the cost of template size (two 10 KB logos added 27 KB) [probe].

## Fonts and nsfont

- Built in: Times/`serif`, Helvetica/`sans-serif`, Courier/`monospace`, Symbol, ZapfDingbats, plus CJK names. Any other face must be linked [bfo-userguide "Fonts"].
- A font is linked in `<head>`: `<link name="NotoSans" type="font" subtype="truetype" src="${nsfont.NotoSans_Regular}" src-bold="${nsfont.NotoSans_Bold}" src-italic="${nsfont.NotoSans_Italic}" src-bolditalic="${nsfont.NotoSans_BoldItalic}" bytes="2" />`, then `* { font-family: NotoSans, sans-serif; }` [ns-fonts]. `bytes="2"` for glyphs beyond Latin-1 [bfo-userguide "OpenType"].
- `nsfont` is a root populated without `addRecord` (`nsfont.NotoSans_Regular` is a `file:///...WEB-INF/fonts/NotoSans-Regular.ttf` path) [probe]. NetSuite's help does not enumerate its keys; the families it names are NotoSans, NotoSerif, NotoSansCJKsc/tc/jp/kr, NotoSansThai, NotoSansArabic, NotoSansHebrew and a few Indic scripts, each with Regular and Bold (NotoSans/NotoSerif also Italic and BoldItalic) [ns-fonts].
- NotoSans has no CJK glyphs: Chinese, Japanese or Korean text in a template that links only NotoSans is dropped without an error [probe]. Link the CJK family as NetSuite's standard templates do, `<link name="NotoSansCJKsc" type="font" subtype="opentype" src="${nsfont.NotoSansCJKsc_Regular}" src-bold="${nsfont.NotoSansCJKsc_Bold}" bytes="2" />` (`sc` Simplified Chinese, `tc` Traditional, `jp`, `kr`), and list it after NotoSans: `font-family: NotoSans, NotoSansCJKsc, sans-serif`.
- Your own font: upload the TTF to the File Cabinet and reference it with `subtype="opentype"` (not `truetype`) and the media URL [ns-fonts; https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_4549515329.html]. `subset="false"` embeds the whole font (Arabic ligature fixes) [ns-fonts].
- `font-weight` only knows `normal` and `bold`; `font-family` with a list means per-character fallback [bfo-userguide "Text Attributes"].

## Barcodes

`<barcode codetype="code128" showtext="true" value="${record.tranid}"/>`; `<barcode codetype="qrcode" showtext="false" height="150" width="150" value="..."/>` [ns-barcodes].

- `codetype`, `showtext` and `value` are required; `height` and `width` are required for `qrcode`. Wrong characters for the code type raise an error, so the render fails [ns-barcodes; bfo-userguide "Barcodes"].
- NetSuite's table: aztec, codabar, code25, code25checksum, code25deutschenpost, code39, code39checksum, code128, databar, datamatrix, deutchepostmatrix, ean8, ean13/upca, intelligentmail, maxicode, pdf417, postnet, qrcode, rm4scc. `bar-width` (0.6 to 1) sets the narrowest bar on linear codes [bfo-userguide]. Preview in the editor shows nothing; render a PDF to see it [ns-barcodes].
- Values that failed the render with UNEXPECTED_ERROR [probe]: `ean13` with a non-digit, fewer than 12 digits, or 13 digits and a wrong check digit (12 digits, a correct 13 and 14 digits rendered); `upca` with a non-digit or fewer than 11 digits (11 and 12 rendered); `ean8` with a non-digit, fewer than 7 digits, or 8 digits and a wrong check digit; `code25` with a non-digit; `code39` with lower-case letters. `postnet` took letters. An unknown `codetype` gets a clear parse error ("Illegal <barcode> codetype attribute"). `pdf-validate.sh` checks literal values against exactly these (`bfo.barcode-value`); a `${…}` value is only known at render time.

## Colours, gradients and transparency

- Colours: named colours, `#rgb`, `#rrggbb`, `rgb(...)`, `cmyk(...)`, `spot(...)` [bfo-tags `defn`]. `alpha(40%, #165D7D)` rendered as a translucent fill [probe].
- No CSS gradients: `linear-gradient(...)` in `background-image` drew nothing [probe]. BFO's own `gradient(#a,#b)` colour works only as the `color` of a bargraph's `<gdata>`; as a `background-color`, attribute or CSS, on a `td` or a `div`, it fails the render with UNEXPECTED_ERROR [probe]. For a gradient look, step through tints in adjacent cells. `pdf-validate.sh` reports the background form as an ERROR and CSS gradients as a WARN.

## Graphs and vector shapes

All rendered in Sandbox 2 [probe]; syntax from [bfo-tags]. They are block elements: put each in its own cell or block. The example uses only attributes whose effect a render showed.

```xml
<piegraph width="105" height="105">   <!-- the boxed key below the pie is the default -->
  <gdata name="Project" value="27.25" color="#165D7D" extend="6"/>   <!-- extend pulls the slice out -->
  <gdata name="Case time" value="5.25" color="#739BB1"/>
</piegraph>
<bargraph width="400" height="112" yaxis-label="Hours" bar-width="0.6">   <!-- bar-width 0.6 leaves gaps -->
  <gdata name="Mon 9.75 h" value="9.75" color="#CCA15E"/>   <!-- the value in the label: see below -->
  <gdata name="Week 1" value="2.5" color="gradient(#165D7D,#D0DEE5)"/>
</bargraph>
<shape width="120" height="120" background-color="#CCA15E"><shapepath>
  <moveto x="60" y="60"/><lineto x="60" y="0"/>
  <arcto width="120" height="120" startangle="0" endangle="120"/><lineto x="60" y="60"/>
</shapepath></shape>
<div width="100" height="100"><circle x="50" y="50" radius="40" background-color="#165D7D"/></div>
```

- `width` and `height` are required on graphs; `gdata` needs `name` and `value`. Build the `gdata` rows with `<#list>`; write `value` with `?c`.
- **Attributes that render without error but showed no effect** [probe]: a pie draws its boxed key whether or not it has `display-key="true"`, so that attribute has no isolated effect; `display-barvalues="true"` drew no values on the bars (two renders), so put the value in the `gdata name` instead; `display-percentage="true"` drew no percentages on the pie; `xrotation` with `pie-height` didn't tilt the pie; `keybox-border-color` left the key border dark. Whether `font-size` changes a graph's text was not checked. The validator marks all of these unverified.
- The key and axis labels use BFO's default sans font, not the linked NotoSans, and the pie key has a dark border. Slices and shapes get a dark outline.
- Shapes don't overlap: two `<circle>`s in one `div` stack one under the other, so a donut can't be made from a pale circle over a coloured one.
- `<svg>` is not a BFO element and draws nothing [probe].
- Other graph types in BFO's reference (`linegraph`, `areagraph`, `multibargraph`, …) are untested.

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
| `cellspacing` | not supported, use `cellmargin` | [ns-editor] |
| Percentage body width | "no size specified" error | [ns-editor] |
| `max-width`, `max-height`, `z-index`, `word-spacing`, `text-shadow` | ignored | [bfo-userguide] |
| `border-collapse: collapse` | collapsing model not implemented | [bfo-userguide] |
| `double`/`groove`/`ridge`/`inset`/`outset` borders | not used | [bfo-userguide] |
| `@media`, `@import`, `@page`, `:hover`, `::before` | not supported | [bfo-userguide] |
| Unclosed tags, bare `&`, unquoted attributes | XML parse error | [ns-source] |
| Unknown element (e.g. `<blink>`) | silently ignored | [probe] |
| `<svg>` | ignored, draws nothing | [probe] |
| `linear-gradient(...)` | ignored | [probe] |
| `gradient(...)` as a `background-color` (attribute or CSS) | render fails, UNEXPECTED_ERROR; fine as a bargraph `<gdata color>` | [probe] |
| `color` in a `*` rule | beats the text colour set on `td`/`th`/`tr` | [probe] |
| Two `<circle>`s in one block | stack, don't overlap | [probe] |
| `rotate` on text wider than its block | wraps, then turns as a clipped column | [probe] |
| A row of nested tables taller than the space left | moves whole to the next page | [probe] |
