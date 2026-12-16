#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/lib.sh"
validator="$here/../skills/netsuite-pdf-designer/scripts/pdf-validate.sh"
fixtures="$here/fixtures/pdf"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

# run_validator <args...>: sets $output and $status
run_validator() { output="$(bash "$validator" "$@" 2>&1)"; status=$?; }
# assert_line <regex> <name>: some output line matches the extended regex
assert_line() {
  if printf '%s\n' "$output" | grep -Eq "$1"; then pass "$2"; else fail "$2 (no line matching '$1' in: $output)"; fi
}

run_validator "$fixtures/good.xml"
assert_eq "$status" 0 "good.xml exits 0"
assert_contains "$output" "0 errors, 0 warnings" "good.xml has no findings"
assert_not_contains "$output" "nbsp" "&nbsp; is not flagged"

run_validator "$fixtures/no-doctype.xml"
assert_eq "$status" 1 "a missing DOCTYPE exits 1"
assert_line '^ERROR 1:1 envelope\.doctype ' "a missing DOCTYPE is reported at 1:1"

run_validator "$fixtures/root-html.xml"
assert_line '^ERROR 2:1 envelope\.root ' "an <html> root is an envelope error"

run_validator "$fixtures/fm-unclosed-if.xml"
assert_eq "$status" 1 "an unclosed <#if> exits 1"
assert_line '^ERROR 12:1 freemarker\.unclosed <#if>' "an unclosed <#if> is reported where it opens"

run_validator "$fixtures/fm-stray-close.xml"
assert_line '^ERROR 10:1 freemarker\.stray </#list>' "a stray </#list> is reported"

run_validator "$fixtures/fm-else-outside.xml"
assert_line '^ERROR 8:1 freemarker\.misplaced <#else>' "<#else> outside an <#if> is reported"

run_validator "$fixtures/fm-orphan-loop-variable.xml"
assert_eq "$status" 0 "an orphaned loop variable is a warning, not an error"
assert_line '^WARN 8:1 freemarker\.loop-variable item_index' "item_index left over from a renamed <#list> is reported"
assert_line '^WARN 9:[0-9]+ freemarker\.loop-variable line\?counter' "line?counter with no loop binding line is reported"
assert_line '^WARN 11:[0-9]+ freemarker\.loop-variable item_index' "a macro parameter named item does not bind item_index"
assert_contains "$output" "0 errors, 3 warnings" "only the three orphaned loop variables are reported"

run_validator "$fixtures/fm-loop-variables-ok.xml"
assert_contains "$output" "0 errors, 0 warnings" "bound loop variables, #items, key-value lists, string literals, fields and assigned names are not reported"

run_validator "$fixtures/fm-open-interpolation.xml"
assert_line '^ERROR 7:4 freemarker\.interpolation ' "an unclosed \${ is reported where it opens"

run_validator "$fixtures/fm-open-comment.xml"
assert_line '^ERROR 7:1 freemarker\.comment ' "an unterminated <#-- is reported where it opens"

run_validator "$fixtures/fm-builtin.xml"
assert_eq "$status" 1 "an unknown built-in exits 1 (it fails the render)"
assert_line '^ERROR 7:19 freemarker\.builtin .*nosuchbuiltin' "an unknown built-in is an error"

run_validator "$fixtures/xml-unclosed-td.xml"
assert_eq "$status" 1 "an unclosed <td> exits 1"
assert_line '^ERROR 20:2 xml\.' "an unclosed <td> is reported at its source line and column"

run_validator "$fixtures/xml-bare-amp.xml"
assert_eq "$status" 1 "a bare & exits 1"
assert_line '^ERROR 7:9 xml\.' "a bare & is reported at its source line and column"

run_validator "$fixtures/bfo.xml"
assert_eq "$status" 0 "bfo warnings alone exit 0"
assert_line '^WARN 10:1 bfo\.element .*blink' "<blink> is unknown to the BFO data"
assert_line '^WARN 11:28 bfo\.css-value .*display:flex' "display:flex is an ignored value"
assert_line '^WARN 6:10 bfo\.unit .*rem' "rem units are ignored"
text_count="$(printf '%s\n' "$output" | grep -Ec '^(ERROR|WARN) ')"
run_validator --json "$fixtures/bfo.xml"
assert_eq "$(printf '%s' "$output" | jq -r 'type')" array "--json prints a JSON array"
assert_eq "$(printf '%s' "$output" | jq -r 'length')" "$text_count" "--json has the same findings as the text output"
assert_eq "$(printf '%s' "$output" | jq -r '.[0] | keys | join(",")')" "col,line,message,rule,severity" "--json objects carry the five fields"

run_validator "$fixtures/position.xml"
assert_eq "$status" 1 "position:absolute on a direct child of <body> exits 1"
assert_line '^ERROR 7:13 bfo\.position .*direct child of <body>' "position:absolute directly inside <body> is an error"
assert_eq "$(printf '%s\n' "$output" | grep -c 'bfo\.position')" 1 "nested position:absolute, with or without a relative parent, is not reported"
assert_not_contains "$output" "bfo.css-value" "position:relative is not reported"

run_validator "$fixtures/table-nesting.xml"
assert_eq "$status" 1 "table elements outside their parents exit 1"
assert_line '^ERROR 8:14 bfo\.table <tr> .*not <body>' "a <tr> outside a table is an error"
assert_line '^ERROR 9:8 bfo\.table <td> .*not <table>' "a <td> without a <tr> is an error"
assert_line '^ERROR 10:4 bfo\.table <thead> .*not <p>' "a <thead> outside a table is an error"
assert_eq "$(printf '%s\n' "$output" | grep -c 'bfo\.table')" 3 "thead/tbody/tfoot and rows built in a macro are not reported"
run_validator "$fixtures/branch-alternative-rows.xml"
assert_not_contains "$output" "bfo.table" "a <tr> opened differently in <#if>/<#else> is one row"

run_validator "$fixtures/tag-text.xml"
assert_line '^ERROR 7:11 xml\.tag-text "\{ROW_FLAG\}" inside the <tr> tag' "a token in a tag name is an error"
assert_line '^ERROR 8:16 xml\.tag-text "\{NOTE_FLAG\}" inside the <p> tag' "a token between attributes is an error"
assert_eq "$(printf '%s\n' "$output" | grep -c 'xml\.tag-text')" 2 "tokens inside attribute values are not reported"
assert_line 'xml\.syntax .*first XML structure error' "the xmllint structure error says others may follow"

run_validator "$fixtures/repeated-unit.xml"
assert_eq "$(printf '%s\n' "$output" | grep -c 'bfo\.unit')" 1 "a finding repeated in one declaration is reported once"
assert_not_contains "$output" "freemarker.builtin" "?iso_local_ms_nz is a built-in"
assert_line '^ERROR 9:11 bfo\.position position:fixed on a direct child of <body>' "position:fixed directly inside <body> is an error"

# --printtype: the source must read only data its print type receives
roots_count() { printf '%s\n' "$output" | grep -c 'netsuite\.roots'; }
run_validator --printtype STATEMENT "$fixtures/roots-search.xml"
assert_eq "$status" 0 "a roots warning never changes the exit code"
assert_line '^WARN 7:8 netsuite\.roots this template reads results, which NetSuite gives only to SEARCH or TRANSACTION templates; as STATEMENT it would print blank — check the print type$' "results in a STATEMENT template is reported where the loop opens"
run_validator --printtype TRANSACTION "$fixtures/roots-joined-results.xml"
assert_eq "$(roots_count)" 0 "results in a TRANSACTION template is NetSuite's joined saved search, not a warning"
run_validator --printtype STATEMENT "$fixtures/roots-search-sorted.xml"
assert_eq "$(roots_count)" 1 "results read through ?sort_by or ?has_content is still a SEARCH signal"
run_validator --printtype TRANSACTION "$fixtures/roots-prose.xml"
assert_eq "$(roots_count)" 0 "statements, records[3] and startlabel in plain text are not FreeMarker reads"
run_validator --printtype CUSTOMRECORD "$fixtures/good.xml"
assert_eq "$status" 0 "CUSTOMRECORD is a print type (a custom record's template reads record)"
run_validator --printtype CUSTOMRECORD "$fixtures/roots-search.xml"
assert_line '^WARN [0-9]+:[0-9]+ netsuite\.roots ' "a CUSTOMRECORD template that lists search results is warned about"
run_validator --printtype "" "$fixtures/good.xml"
assert_eq "$status" 2 "an empty --printtype is a usage error, not a skipped check"
run_validator --printtype search "$fixtures/roots-search.xml"
assert_eq "$(roots_count)" 0 "a lowercase --printtype is accepted and results fits SEARCH"
run_validator "$fixtures/roots-search.xml"
assert_eq "$(roots_count)" 0 "the roots check runs only with --printtype"
run_validator --printtype ITEMLABEL "$fixtures/roots-label.xml"
assert_eq "$(roots_count)" 0 "records[] and startlabel fit a label type"
run_validator --printtype TRANSACTION "$fixtures/roots-label.xml"
assert_eq "$(roots_count)" 1 "label data in a TRANSACTION template is reported once"
assert_line 'netsuite\.roots .*only to SHIPPINGLABEL or MAILINGLABEL or ITEMLABEL templates' "the label warning names the three label types"
run_validator --printtype PACKINGSLIP "$fixtures/roots-packing.xml"
assert_eq "$(roots_count)" 0 "salesorder fits PACKINGSLIP"
run_validator --printtype PICKINGTICKET "$fixtures/roots-packing.xml"
assert_eq "$(roots_count)" 1 "salesorder in a PICKINGTICKET template is reported"
run_validator --printtype TRANSACTION "$fixtures/roots-comment.xml"
assert_eq "$(roots_count)" 0 "roots named inside a FreeMarker comment are not reported"
run_validator --printtype TRANSACTION "$fixtures/good.xml"
assert_contains "$output" "0 errors, 0 warnings" "good.xml fits TRANSACTION"
run_validator --printtype NOPE "$fixtures/good.xml"
assert_eq "$status" 2 "an unknown --printtype is a usage error"
run_validator --merged --printtype TRANSACTION "$fixtures/good.xml"
assert_eq "$status" 2 "--printtype with --merged is a usage error"

run_validator "$fixtures/unclosed-br.xml"
assert_eq "$status" 1 "an unclosed <br> exits 1"
assert_line '^ERROR 7:12 xml\.' "an unclosed <br> is an XML error at the <br>"

run_validator "$fixtures/image-http.xml"
assert_line '^WARN 7:6 netsuite\.image-http ' "an http: image is a warning"

run_validator "$fixtures/no-nsfont.xml"
assert_line '^WARN 3:1 netsuite\.nsfont ' "a head without an nsfont link is a warning"

run_validator --merged "$fixtures/fm-unclosed-if.xml"
assert_not_contains "$output" "freemarker." "--merged skips the freemarker rules"

run_validator --merged "$fixtures/merged-pdfset.xml"
assert_eq "$status" 0 "--merged accepts <pdfset> holding <html> documents"
assert_not_contains "$output" "envelope." "a <pdfset> of <html> documents passes the envelope"
run_validator --merged "$fixtures/merged-html-root.xml"
assert_eq "$status" 0 "--merged accepts a top-level <html> root (native transaction markup)"
assert_not_contains "$output" "envelope." "an <html>-rooted merged document passes the envelope"
run_validator "$fixtures/merged-html-root.xml"
assert_line '^ERROR 2:1 envelope\.root ' "a template source with an <html> root is still an envelope error"

run_validator "$fixtures/branch-alternative-rows.xml"
assert_eq "$status" 0 "a <tr> opened differently in <#if>/<#else> exits 0"
assert_not_contains "$output" "xml." "alternative row openers are not an XML error"
run_validator "$fixtures/branch-alternative-attributes.xml"
assert_eq "$status" 0 "alternative attributes and <#switch>/<#attempt> branches exit 0"
assert_not_contains "$output" "xml." "an attribute set in both branches is not 'redefined'"

run_validator "$fixtures/branch-alternative-documents.xml"
assert_eq "$status" 0 "one <pdf> per <#if>/<#else> arm (the legacy statement layout) exits 0"
assert_not_contains "$output" "envelope." "alternative whole documents each count their own <head>/<body>"
run_validator "$fixtures/doubled-head-in-branch.xml"
assert_eq "$status" 1 "a doubled <head> inside one branch exits 1"
assert_line '^ERROR 3:1 envelope\.head .*found 2' "a doubled <head> inside one branch is still an envelope error"
run_validator "$fixtures/doubled-head.xml"
assert_line '^ERROR 2:1 envelope\.head .*found 2' "a doubled <head> is an envelope error"
assert_line '^ERROR 2:1 envelope\.body .*found 2' "a doubled <body> is an envelope error"

run_validator "$fixtures/freemarker-idioms.xml"
assert_eq "$status" 0 "camelCase directives, ?exists, &copy; and < inside \${} exit 0"
assert_contains "$output" "0 errors, 0 warnings" "the FreeMarker idioms fixture has no findings"
assert_not_contains "$output" "copy" "&copy; is not flagged"

run_validator "$fixtures/assign-before-declaration.xml"
assert_not_contains "$output" "envelope.xml-declaration" "a FreeMarker directive before <?xml on line 1 is accepted"

run_validator "$fixtures/ftl-header.xml"
assert_not_contains "$output" "envelope.xml-declaration" "an <#ftl> header line before <?xml (NetSuite's standard label templates) is accepted"
assert_contains "$output" "0 errors" "an <#ftl> header line leaves a good template clean"

run_validator "$fixtures/blank-before-declaration.xml"
assert_line '^ERROR 1:1 envelope\.xml-declaration ' "a blank line before <?xml is still an envelope error"

run_validator "$fixtures/div-text.xml"
assert_line '^WARN 7:32 netsuite\.div-text ' "bare text inside <div> is a warning"

run_validator "$fixtures/xml-unknown-entity.xml"
assert_line '^ERROR 7:10 xml\.entity .*&euro2;' "an unknown entity is an XML error at its &"
assert_line '^ERROR 7:22 xml\.entity .*&bogus;' "every unknown entity is reported"

run_validator "$fixtures/multiline-directive.xml"
assert_line '^ERROR 10:9 xml\.entity ' "lines stay mapped after a multi-line directive"

# string literals that print markup characters (NetSuite: "Error Parsing XML: The entity name must immediately follow the '&'")
rule_count() { printf '%s\n' "$output" | grep -c " $1 "; }
run_validator "$fixtures/fm-string-markup.xml"
assert_eq "$status" 1 "a string literal that prints a bare & exits 1"
assert_line '^ERROR 8:23 freemarker\.string-markup .*"Alpha & Omega".*&amp;' "an assigned literal with a bare & that is printed is an error at the literal"
assert_line '^WARN 9:22 freemarker\.string-markup .*<LLC>.*&lt;' "a single-quoted literal with a tag it never closes is a warning (another literal may close it)"
assert_line '^ERROR 10:18 freemarker\.string-markup ' "a default-value literal inside \${} is an error"
assert_line '^ERROR 12:18 freemarker\.string-markup ' "a macro-call argument with a bare & is an error"
assert_line '^ERROR 13:38 freemarker\.string-markup .*"A&B"' "a raw string in <#local> that the macro prints counts the same"
assert_line '^ERROR 14:22 freemarker\.string-markup .*&lt;' "a < that cannot start a tag in <#global> is an error"
assert_line '^ERROR 15:6 freemarker\.string-markup ' "a literal inside \${} followed by a non-escaping built-in is an error"
assert_line '^WARN 16:22 freemarker\.string-markup .*<br>' "an unclosed <br> in a literal is a warning"
assert_line '^ERROR 17:23 freemarker\.string-markup ' "a literal in a concatenated assign value is an error"
assert_line '^ERROR 18:25 freemarker\.string-markup ' "an entity with no semicolon is a bare &"
assert_line '^ERROR 19:20 freemarker\.string-markup ' "an assigned literal printed once without ?html is an error"
assert_line '^ERROR 20:22 freemarker\.string-markup .*"Net & 30"' "the first literal of a multi-assign that is printed bare is an error"
assert_line '^ERROR 21:24 freemarker\.string-markup .*"Fish & Chips"' "an assigned literal printed bare inside a loop that binds another name is an error"
assert_eq "$(rule_count freemarker.string-markup)" 13 "each printing literal is reported once"
assert_contains "$output" "11 errors, 2 warnings" "bare & and stray < are errors; a tag left open is a warning"
run_validator "$fixtures/fm-string-markup-header.xml"
assert_eq "$status" 1 "the stress-test string-literal repro exits 1"
assert_line '^ERROR 14:[0-9]+ freemarker\.string-markup ' "the stress-test string-literal repro is reported in the header macro"
run_validator "$fixtures/fm-string-markup-ok.xml"
assert_eq "$status" 0 "literals that never print a bare & or < exit 0"
assert_contains "$output" "0 errors, 0 warnings" "comparisons, search arguments, entities, balanced markup and ?html-escaped literals are not reported"
assert_not_contains "$output" "freemarker.string-markup" "a loop variable, a macro parameter or a macro argument with an assigned literal's name does not make that literal printed, and an escaped multi-assign literal is not reported"

run_validator "$fixtures/fm-runtime-quiet.xml"
assert_contains "$output" "0 errors, 0 warnings" "runtime errors NetSuite prints as empty (index out of range, 1/0, a missing include, ?number on text) are not reported"

# barcode values the code type cannot encode (NetSuite: UNEXPECTED_ERROR)
run_validator "$fixtures/barcode-values.xml"
assert_eq "$status" 1 "a barcode value its code type cannot encode exits 1"
assert_line '^ERROR 8:53 bfo\.barcode-value ean13 .*"ABC".*UNEXPECTED_ERROR' "letters in an ean13 value are an error at the value"
assert_line '^ERROR 9:[0-9]+ bfo\.barcode-value ean13 .*11 digits' "an ean13 value under 12 digits is an error"
assert_line '^ERROR 10:[0-9]+ bfo\.barcode-value ean13 .*check digit \(it should be 8\)' "a 13-digit ean13 value with a wrong check digit is an error naming the right one"
assert_line '^ERROR 11:[0-9]+ bfo\.barcode-value upca ' "a non-digit in a upca value is an error"
assert_line '^ERROR 12:[0-9]+ bfo\.barcode-value upca .*10 digits' "a upca value under 11 digits is an error"
assert_line '^ERROR 13:[0-9]+ bfo\.barcode-value ean8 ' "a non-digit in an ean8 value is an error"
assert_line '^ERROR 14:[0-9]+ bfo\.barcode-value ean8 .*6 digits' "an ean8 value under 7 digits is an error"
assert_line '^ERROR 15:[0-9]+ bfo\.barcode-value ean8 .*check digit \(it should be 0\)' "an 8-digit ean8 value with a wrong check digit is an error"
assert_line '^ERROR 16:[0-9]+ bfo\.barcode-value code25 ' "a non-digit in a code25 value is an error"
assert_line '^ERROR 17:[0-9]+ bfo\.barcode-value code39 .*lower-case' "lower-case letters in a code39 value are an error, whatever the attribute order or quotes"
assert_line '^ERROR 18:[0-9]+ bfo\.barcode-value upca .*check digit \(it should be 2\)' "a 12-digit upca value with a wrong check digit is an error"
assert_line '^ERROR 19:[0-9]+ bfo\.barcode-value codabar .*start and end' "a codabar value with no start and stop letter is an error"
assert_line '^ERROR 20:[0-9]+ bfo\.barcode-value codabar .*start and end' "lower-case codabar start and stop letters are an error"
assert_line '^ERROR 21:[0-9]+ bfo\.barcode-codetype .*deutchepostmatrix.*deutschepostmatrix' "the code type NetSuite's help misspells is an error naming the spelling that renders"
assert_line '^ERROR 22:[0-9]+ bfo\.barcode-codetype qrcode needs a width or a height' "a qrcode with neither width nor height is an error"
assert_line '^ERROR 23:[0-9]+ bfo\.barcode-codetype qrcode needs a width or a height' "a qrcode whose width and height are both 0 is an error"
assert_line '^ERROR 24:[0-9]+ bfo\.barcode-codetype deutschepostmatrix fails the render with a width' "deutschepostmatrix with a width fails the render"
assert_line '^ERROR 25:[0-9]+ bfo\.barcode-codetype qrcode needs a width or a height' "zero written as .0 or 0PT is still zero"
assert_line '^ERROR 26:[0-9]+ bfo\.barcode-codetype qrcode needs a width or a height' "zero written as +0 or -0.00in is still zero"
assert_eq "$(rule_count bfo.barcode-codetype)" 6 "a qrcode with one size, and a deutschepostmatrix with only a height, are not reported"
assert_eq "$(rule_count bfo.barcode-value)" 13 "each bad barcode value is reported once"
run_validator "$fixtures/barcode-values-ok.xml"
assert_contains "$output" "0 errors, 0 warnings" "values NetSuite rendered, postnet, code128 and FreeMarker values are not reported"
run_validator --merged "$fixtures/barcode-values.xml"
assert_eq "$(rule_count bfo.barcode-value)" 13 "barcode values are checked in merged markup too"

# square-bracket FreeMarker in an angle-bracket template prints as text
run_validator "$fixtures/fm-square-syntax.xml"
assert_eq "$status" 0 "square-bracket directives are a warning, not an error"
assert_line '^WARN 9:1 freemarker\.square-syntax \[#if .*literal text.*<#if' "[#if …] in an angle-bracket template is reported"
assert_line '^WARN 9:45 freemarker\.square-syntax \[/#if\]' "[/#if] is reported"
assert_line '^WARN 10:1 freemarker\.square-syntax \[#list ' "[#list …] is reported"
assert_line '^WARN 11:1 freemarker\.square-syntax \[@labelRow ' "[@macro …] calling a macro the template defines is reported"
assert_line '^WARN 12:1 freemarker\.square-syntax \[#--' "a square-bracket comment is reported"
assert_line '^WARN 13:1 freemarker\.square-syntax \[#elseif ' "a camelCase square-bracket directive is reported"
assert_eq "$(rule_count freemarker.square-syntax)" 7 "each square-bracket tag is reported once"
run_validator "$fixtures/fm-square-syntax-ok.xml"
assert_contains "$output" "0 errors, 0 warnings" "[1], array[#index], [#note], string literals, comments and <#noparse> are not square-bracket directives"
run_validator "$fixtures/fm-square-ftl.xml"
assert_eq "$(rule_count freemarker.square-syntax)" 0 "a template that starts with [#ftl] is square-bracket throughout"

# CJK text needs a CJK font: NotoSans has no CJK glyphs, so NetSuite drops the characters
run_validator "$fixtures/cjk-no-font.xml"
assert_eq "$status" 0 "CJK text without a CJK font is a warning, not an error"
assert_line '^WARN 17:[0-9]+ netsuite\.cjk-font .*NotoSansCJKsc' "CJK text without a NotoSansCJK font link is reported at the text, naming the font"
assert_contains "$output" "0 errors, 1 warnings" "the stress-test CJK repro has only the font warning"
for locale_name in C en_US.UTF-8; do
  LC_ALL="$locale_name" run_validator "$fixtures/cjk-no-font.xml"
  assert_eq "$(rule_count netsuite.cjk-font)" 1 "the CJK check matches bytes whatever the caller's locale ($locale_name)"
done
run_validator "$fixtures/cjk-font-linked.xml"
assert_contains "$output" "0 errors, 0 warnings" "CJK text with a NotoSansCJK font link is not reported"
run_validator "$fixtures/unicode-latin.xml"
assert_contains "$output" "0 errors, 0 warnings" "accented Latin, dashes, curly quotes and CJK punctuation need no CJK font"
# Block edges: U+3040 U+30FF U+3400 U+4E2D U+9FFF U+AC00 U+D7AF inside; U+303F U+3100 U+33FF U+A000 U+ABFF U+D7B0 outside.
# The first and last code point of each range, then the code points just outside them.
for cjk_character in "U+3040 ぀" "U+30FF ヿ" "U+3400 㐀" "U+3FFF 㿿" "U+4000 䀀" "U+9FFF 鿿" "U+AC00 가" "U+D7AF 힯"; do
  sed "s/No font link/Text ${cjk_character#* } here/" "$fixtures/no-nsfont.xml" > "$tmp/cjk.xml"
  run_validator "$tmp/cjk.xml"
  assert_eq "$(rule_count netsuite.cjk-font)" 1 "${cjk_character% *} needs a CJK font"
done
for other_character in "U+303F 〿" "U+3100 ㄀" "U+33FF ㏿" "U+A000 ꀀ" "U+ABFF ꯿" "U+D7B0 ힰ"; do
  sed "s/No font link/Text ${other_character#* } here/" "$fixtures/no-nsfont.xml" > "$tmp/cjk.xml"
  run_validator "$tmp/cjk.xml"
  assert_eq "$(rule_count netsuite.cjk-font)" 0 "${other_character% *} is outside the CJK ranges"
done
sed 's/Example Company/Example 株式会社/' "$fixtures/good.xml" > "$tmp/cjk-good.xml"
run_validator "$tmp/cjk-good.xml"
assert_contains "$output" "0 errors, 0 warnings" "a NotoSansCJKjp link inside <#if .locale> counts as a CJK font"
sed 's/No font link/한글 텍스트/' "$fixtures/no-nsfont.xml" > "$tmp/cjk-merged.xml"
run_validator --merged "$tmp/cjk-merged.xml"
assert_line '^WARN 6:4 netsuite\.cjk-font .*NotoSansCJKkr' "CJK text is checked in merged markup too, and Hangul names the Korean font"
sed 's/<head>/<head><link name="NotoSansCJKkr" type="font" subtype="opentype" src="file:\/\/\/fonts\/NotoSansCJKkr-Regular.otf" bytes="2" \/>/' "$tmp/cjk-merged.xml" > "$tmp/cjk-merged-linked.xml"
run_validator --merged "$tmp/cjk-merged-linked.xml"
assert_eq "$(rule_count netsuite.cjk-font)" 0 "a merged NotoSansCJK font path counts as a CJK font"

# envelope: NetSuite renders without <head>, and refuses raw XML without the declaration
run_validator "$fixtures/no-head.xml"
assert_eq "$status" 0 "a template without <head> exits 0 (NetSuite renders it)"
assert_line '^WARN 3:1 envelope\.head .*no <head>' "a missing <head> is a warning"
assert_not_contains "$output" "ERROR" "a missing <head> is never an error"
run_validator "$fixtures/no-xml-declaration.xml"
assert_eq "$status" 1 "a template without the XML declaration still exits 1"
assert_line '^ERROR 1:1 envelope\.xml-declaration ' "a missing XML declaration stays an error"

# position:fixed fails only on a direct child of <body>
run_validator "$fixtures/position-fixed.xml"
assert_eq "$status" 1 "position:fixed on a direct child of <body> exits 1"
assert_line '^WARN 6:20 bfo\.position position:fixed in a <style> rule.*directly inside <body>' "position:fixed in a <style> rule is a warning that says when it fails"
assert_line '^ERROR 9:13 bfo\.position position:fixed on a direct child of <body>' "position:fixed on a <div> directly inside <body> is an error"
assert_line '^ERROR 10:11 bfo\.position position:fixed on a direct child of <body>' "position:fixed on a <p> directly inside <body> is an error"
assert_line '^WARN 11:28 bfo\.position position:fixed .*misplaced' "position:fixed inside a table cell renders misplaced: a warning"
assert_line '^WARN 12:16 bfo\.position position:fixed .*misplaced' "position:fixed inside a block renders misplaced: a warning"
assert_eq "$(rule_count bfo.position)" 5 "each position:fixed is reported once"
assert_not_contains "$output" "bfo.css-value" "position:fixed is no longer a breaking css value everywhere"
sed -n '1,8p;11p;14,$p' "$fixtures/position-fixed.xml" | grep -v '<style>' > "$tmp/fixed-in-cell.xml"
run_validator "$tmp/fixed-in-cell.xml"
assert_eq "$status" 0 "position:fixed only inside a table cell exits 0, so the template can be saved"

run_validator "$fixtures/graphs-ok.xml"
assert_eq "$status" 0 "graphs, shapes, corner-radius, rotate, alpha() and a landscape <pbr> exit 0"
assert_contains "$output" "0 errors, 0 warnings" "elements and attributes that rendered in Sandbox 2 are not reported (gradient() in a bargraph <gdata color> included)"

# graph attributes: values BFO does not define draw nothing, and a few attributes are ignored (Sandbox 2, 2026-12-15)
cat > "$tmp/graph-values.xml" <<'XML'
<?xml version="1.0"?>
<!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">
<pdf>
<head>
    <link name="NotoSans" type="font" subtype="truetype" src="${nsfont.NotoSans_Regular}" bytes="2" />
</head>
<body size="Letter">
<piegraph width="120" height="120" display-key="true" display-percentage="true" xrotation="30" pie-height="12" font-size="7pt"><gdata name="A" value="1" /></piegraph>
<bargraph width="300" height="150" display-barvalues="true" xaxis-rotation="90"><gdata name="B" value="2" /></bargraph>
<bargraph width="300" height="150" display-barvalues="
	TRUE "><gdata name="B" value="2" /></bargraph>
<piegraph width="120" height="120" display-key="flat-outer" display-percentage="with-key" yrotation="30" pie-height="40" key-font-size="9"><gdata name="A" value="1" /></piegraph>
<bargraph width="300" height="150" display-barvalues="top" xaxis-rotate="90" xaxis-label="Kind" display-key="${keyPlacement}"><gdata name="B" value="2" /></bargraph>
<piegraph width="120" height="120" display-key="<#if wide>boxed-right<#else>none</#if>" display-percentage="<#if wide>inline</#if>"><gdata name="A" value="1" /></piegraph>
<piegraph width="120" height="120" display-key="${
k}" display-percentage="<#if
w>inline</#if>"><gdata name="A" value="1" /></piegraph>
<multibargraph width="300" height="150" yaxis-formatter="currency()"><gdata name="2025" name2="Q1" value="2" /></multibargraph>
<linegraph width="300" height="150" line-thickness="2"><datacurve name="A" color="#cc0000" marker="circle"><sample x="1" y="2" /></datacurve></linegraph>
</body>
</pdf>
XML
run_validator "$tmp/graph-values.xml"
assert_eq "$status" 0 "graph attribute values that draw nothing are warnings, not errors"
assert_line '^WARN 8:[0-9]+ bfo\.attribute-value <piegraph display-key="true">.*boxed-right' "display-key=\"true\" is not a value: the warning lists the ones that are"
assert_line '^WARN 8:[0-9]+ bfo\.attribute-value <piegraph display-percentage="true">.*inline.*with-key' "display-percentage takes inline or with-key"
assert_line '^WARN 9:[0-9]+ bfo\.attribute-value <bargraph display-barvalues="true">.*top.*middle.*insidetop' "display-barvalues takes top, middle or insidetop"
assert_line '^WARN 8:[0-9]+ bfo\.attribute <piegraph font-size> is unsupported in BFO \(ignored\)' "font-size on a graph is ignored"
assert_line '^WARN 9:[0-9]+ bfo\.attribute <bargraph xaxis-rotation> is unsupported in BFO \(ignored\)' "xaxis-rotation is ignored (the attribute that works is xaxis-rotate)"
assert_line '^WARN 1[01]:[0-9]+ bfo\.attribute-value <bargraph display-barvalues="TRUE">' "a literal value split across lines is still checked, and shown trimmed"
assert_eq "$(printf '%s\n' "$output" | grep -c '^WARN ')" 6 "xrotation, pie-height, valid values, values FreeMarker computes (an interpolation or a directive) and the other graph types are not reported"

cat > "$tmp/probed-elements.xml" <<'XML'
<?xml version="1.0"?>
<!DOCTYPE pdf PUBLIC "-//big.faceless.org//report" "report-1.1.dtd">
<pdf>
<head>
    <link name="NotoSans" type="font" subtype="truetype" src="${nsfont.NotoSans_Regular}" bytes="2" />
    <style>
        p { font-size: 11pt; width: 2cm; margin-left: 50vw; min-height: 20pt; white-space: pre-wrap; font-weight: 600; }
        @media print { p { color: #cc0000; } }
    </style>
</head>
<body size="Letter">
<table><caption>Totals</caption><tr><td><script>var total = 1;</script><p>x</p></td></tr></table>
<select name="s"><option value="1">One</option></select>
<p>${record.memo?wrap(40)} ${record.memo?trim}</p>
<input type="checkbox" name="c" checked="true" />
<ellipse width="100" height="50" border="1" background-color="#cc0000" />
<table><caption align="top">Again</caption><tr><td><p><font color="#cc0000" size="5">red</font></p></td></tr></table>
</body>
</pdf>
XML
run_validator "$tmp/probed-elements.xml"
assert_eq "$(rule_count '<caption>')" 1 "an ignored element is reported once per template, not at every use"
assert_not_contains "$output" "<caption align>" "the attributes of an ignored element are not checked"
assert_not_contains "$output" "<font color>" "nor are those of <font>, whose attributes are ignored with it"
assert_eq "$(printf '%s\n' "$output" | grep -c 'bfo.element <select>')" 1 "an element that fails the render is reported where it stands"
assert_eq "$status" 1 "elements and built-ins NetSuite fails on exit 1"
assert_line '^ERROR 13:[0-9]+ bfo\.element <select> is unsupported in BFO \(breaks\)' "<select> fails the render"
assert_line '^ERROR 13:[0-9]+ bfo\.element <option> is unsupported in BFO \(breaks\)' "<option> fails the render"
assert_line '^ERROR 14:[0-9]+ freemarker\.builtin \?wrap is not a FreeMarker' "?wrap is in the manual's index but NetSuite's FreeMarker rejects it"
assert_line '^WARN 12:[0-9]+ bfo\.element <caption> is unsupported in BFO \(ignored\)' "<caption> is dropped with its text"
assert_line '^WARN 8:[0-9]+ bfo\.css @media: NetSuite drops every rule in this <style> block' "an at-rule costs the whole <style> block, not just itself"
assert_line '^WARN 7:[0-9]+ bfo\.unit 50vw: unit vw is read as points' "vw is not a share of the page, and the warning says what it draws as"
assert_not_contains "$output" "vw is unsupported in BFO (ignored)" "vw is not called ignored: it does draw"
assert_line '^ERROR 12:[0-9]+ bfo\.element <script> inside <body> fails the render' "a <script> in the body fails the render, so it blocks a save"
assert_not_contains "$output" "2cm" "cm is a unit BFO draws"
assert_not_contains "$output" "min-height" "min-height works"
assert_not_contains "$output" "pre-wrap" "white-space:pre-wrap works"
assert_not_contains "$output" "font-weight" "a numeric font-weight is accepted"
assert_not_contains "$output" "<input" "<input> draws a form field"
assert_not_contains "$output" "<ellipse" "<ellipse> draws"

run_validator "$fixtures/gradients.xml"
assert_eq "$status" 1 "a background-color gradient() exits 1"
assert_line '^ERROR 12:47 bfo\.css-value background-color: gradient\(\) fails the render' "gradient() in a background-color attribute is an error"
assert_line '^ERROR 13:36 bfo\.css-value background-color: gradient\(\) fails the render' "gradient() in a background-color declaration is an error"
assert_line '^WARN 8:19 bfo\.css-value background-image: CSS gradients are ignored' "a CSS linear-gradient is a warning: it draws nothing"
assert_line '^WARN 7:48 bfo\.css color in a \* rule beats' "a text colour in a * rule is a warning"
assert_line '^WARN 14:1 bfo\.element <svg> is unsupported in BFO \(ignored\)' "<svg> is reported as ignored"
sed 's/color: #333433; }/}/' "$fixtures/gradients.xml" > "$tmp/no-star-color.xml"
run_validator "$tmp/no-star-color.xml"
assert_not_contains "$output" "* rule beats" "a * rule without color is not reported"

: > "$tmp/empty.xml"
run_validator "$tmp/empty.xml"
assert_eq "$status" 1 "an empty file exits 1"
assert_line '^ERROR 1:1 envelope\.empty ' "an empty file is an envelope error"
printf '  \n\t\n' > "$tmp/blank.xml"
run_validator "$tmp/blank.xml"
assert_line '^ERROR 1:1 envelope\.empty ' "a whitespace-only file is an envelope error"
assert_contains "$output" "1 errors, 0 warnings" "an empty file reports only envelope.empty"

run_validator "$tmp/missing.xml"
assert_eq "$status" 2 "a missing file exits 2"
run_validator
assert_eq "$status" 2 "no file argument exits 2"
printf '{"nope": 1}\n' > "$tmp/bad-data.json"
run_validator --data "$tmp/bad-data.json" "$fixtures/good.xml"
assert_eq "$status" 2 "a bad data file exits 2"

awk '
  /<!-- items -->/ { repeating = 1 }
  repeating { block = block $0 "\n" }
  /<!-- \/items -->/ { repeating = 0; for (copy = 0; copy < 1100; copy++) printf "%s", block; next }
  !repeating { print }
' "$fixtures/good.xml" > "$tmp/large.xml"
large_size="$(wc -c < "$tmp/large.xml" | tr -d ' ')"
if [ "$large_size" -ge 150000 ]; then pass "large fixture is at least 150 KB"; else fail "large fixture is at least 150 KB (got $large_size)"; fi
started_at="$(date +%s)"
run_validator "$tmp/large.xml"
elapsed=$(( $(date +%s) - started_at ))
assert_eq "$status" 0 "the large fixture exits 0"
if [ "$elapsed" -lt 10 ]; then pass "the large fixture validates in under 10 s (${elapsed}s)"; else fail "the large fixture validates in under 10 s (took ${elapsed}s)"; fi

finish
