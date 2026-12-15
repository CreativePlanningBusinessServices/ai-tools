# pdf-freemarker.awk — FreeMarker pass of pdf-validate.sh. Input: data.tsv (B/D rows), then the template.
# Prints findings as TSV, writes the <?xml line number to declarationFile when only FreeMarker precedes it, and writes two copies with the template's lines and columns: strippedFile (FreeMarker spans
# blanked, ${…} as x's, every branch kept, for the BFO pass) and xmlCopyFile (also blanks the bodies of non-first
# branches — <#else>, <#elseif>, later <#case>/<#default>/<#on>, <#recover> — so alternative markup parses in xmllint).
# Macro and function bodies go to macroFile as "M<TAB>startLine<TAB>startCol<TAB>endLine<TAB>endCol" rows.
function blanks(count,   text) { text = ""; while (count > 512) { text = text SPACES; count -= 512 } return text substr(SPACES, 1, count) }
function exes(count,   text) { text = ""; while (count > 512) { text = text EXES; count -= 512 } return text substr(EXES, 1, count) }
function finding(severity, at_line, at_col, rule, message) { print severity "\t" at_line "\t" at_col "\t" rule "\t" message }
function put(text) { out = out text; xmlOut = xmlOut (hiddenLevels ? blanks(length(text)) : text) }
function emit(text) {
  put(mode == "interpolation" ? exes(length(text)) : blanks(length(text)))
  if (mode == "directive") body = body text; else if (mode == "interpolation") expression = expression text
}
# FreeMarker 2.3.23+ accepts camelCase names: elseIf -> elseif (directives), hasContent -> has_content (built-ins)
function camel_to_lower(name, separator) {
  if (name !~ /^[a-z][a-zA-Z0-9]*[A-Z]/) return name
  while (match(name, /[A-Z]/)) name = substr(name, 1, RSTART - 1) separator tolower(substr(name, RSTART, 1)) substr(name, RSTART + 1)
  return name
}
function scan_expression(   ch, name) {
  while (pos <= len) {
    ch = substr(line, pos, 1)
    if (quote != "") {
      if (ch == "\\") { literalText = literalText substr(line, pos, 2); emit(substr(line, pos, 2)); pos += 2; continue }
      emit(ch); pos++
      if (ch == quote) { quote = ""; check_string_literal() } else literalText = literalText ch
      continue
    }
    if (ch == "\"" || ch == "'") { open_string_literal(); quote = ch; emit(ch); pos++; continue }
    if (ch == "?") {
      if (substr(line, pos + 1, 1) == "?") { emit("??"); pos += 2; continue }
      if (match(substr(line, pos + 1), /^[a-zA-Z_][a-zA-Z0-9_]*/)) {
        name = camel_to_lower(substr(line, pos + 1, RLENGTH), "_")
        if (!(name in builtin) && name !~ /^iso(_utc|_local)?(_h|_m|_ms)?(_nz|_fz)?$/)
          finding("ERROR", FNR, pos, "freemarker.builtin", "?" name " is not a FreeMarker 2.3 built-in; NetSuite fails the render")
      }
    } else if (mode == "interpolation") {
      if (ch == "{") braces++
      else if (ch == "}" && --braces == 0) { check_loop_references(expression); note_printed_variables(expression); put("x"); pos++; mode = ""; return }
      else if (ch == "<" && substr(line, pos) ~ /^<([\/#@]|[a-zA-Z][a-zA-Z0-9_:.-]*([ \t\r\/>]|$))/) {
        finding("ERROR", startLine, startCol, "freemarker.interpolation", "${ is never closed with }"); mode = ""; return
      }
    } else if (ch == "(") parens++
    else if (ch == ")") parens--
    else if (ch == ">" && parens <= 0) { put(" "); pos++; mode = ""; end_directive(); return }
    emit(ch); pos++
  }
}
function end_directive(   name, parents, macro_name) {
  if (!closing && match(body, /^(assign|global|local)[ \t\r\n]+[a-zA-Z_][a-zA-Z0-9_]*/)) {
    assignedName = substr(body, RSTART, RLENGTH); sub(/^[a-z]+[ \t\r\n]+/, "", assignedName); assigned[assignedName] = 1
  }
  if (!closing) { check_header_references(body); note_printing_directive(body) }
  if (!closing && body ~ /^(assign|global|local)[ \t\r\n]/) note_rebound(assignedName)
  if (kind == "@" || !match(body, /^[a-zA-Z_]+/)) return
  name = camel_to_lower(substr(body, 1, RLENGTH), "")
  if (!(name in directive)) { finding("ERROR", startLine, startCol, "freemarker.directive", "<#" name "> is not a FreeMarker directive"); return }
  if (closing) { close_block(name); return }
  if (name in allowedParents) {
    parents = allowedParents[name]; gsub(/ /, "> or <#", parents)
    if (index(" " allowedParents[name] " ", " " stackName[depth] " ") == 0)
      finding("ERROR", startLine, startCol, "freemarker.misplaced", "<#" name "> must sit directly inside <#" parents ">")
    else if (name ~ /^(case|default|on)$/ && !caseSeen[depth]) caseSeen[depth] = 1
    else if (!alternate[depth]) { alternate[depth] = 1; hiddenLevels++ }
    return
  }
  if (!(name in blockDirective) || body ~ /\/[ \t\r\n]*$/) return
  if (name ~ /^(assign|global|local)$/ && body ~ /=/) return
  depth++; stackName[depth] = name; stackLine[depth] = startLine; stackCol[depth] = startCol; alternate[depth] = 0; caseSeen[depth] = 0
  loopVariables[depth] = name ~ /^(list|items)$/ ? bound_loop_variables(body) : ""
  parameters[depth] = name ~ /^(macro|function)$/ ? bound_parameters(body) : ""
  if (name == "macro" && match(body, /^[a-zA-Z_]+[ \t\r\n]+[a-zA-Z_][a-zA-Z0-9_]*/)) {
    macro_name = substr(body, 1, RLENGTH); sub(/^[a-zA-Z_]+[ \t\r\n]+/, "", macro_name); macroDefined[macro_name] = 1
  }
  if (name == "noparse") mode = "noparse"
}
function close_block(name,   level) {
  if (name == "sep") return
  for (level = depth; level > 0 && stackName[level] != name; level--) ;
  if (level == 0) { finding("ERROR", startLine, startCol, "freemarker.stray", "</#" name "> has no matching <#" name ">"); return }
  while (depth > level) {
    finding("ERROR", stackLine[depth], stackCol[depth], "freemarker.unclosed", "<#" stackName[depth] "> is not closed before </#" name "> on line " startLine)
    pop_level()
  }
  pop_level()
}
# A macro or function body is markup out of context (a <tr> defined for a table elsewhere); the BFO pass skips its
# nesting checks inside these ranges.
function pop_level() {
  if (stackName[depth] ~ /^(macro|function)$/) print "M\t" stackLine[depth] "\t" stackCol[depth] "\t" startLine "\t" startCol > macroFile
  loopVariables[depth] = ""; parameters[depth] = ""; rebound[depth] = ""
  if (alternate[depth]) hiddenLevels--; depth--
}
# "list seq as item" or "list map as key, value" or "items as item" -> "item" or "key value"
function bound_loop_variables(text,   names) {
  if (!match(text, /[ \t\r\n]as[ \t\r\n]+[a-zA-Z_][a-zA-Z0-9_]*([ \t\r\n]*,[ \t\r\n]*[a-zA-Z_][a-zA-Z0-9_]*)?/)) return ""
  names = substr(text, RSTART, RLENGTH); sub(/^[ \t\r\n]as[ \t\r\n]+/, "", names); gsub(/[ \t\r\n]*,[ \t\r\n]*/, " ", names)
  return names
}
# "macro cell cell_index label=\"x\"" or "function pick(a, b)" -> "cell_index label" or "a b"
function bound_parameters(text,   names, count, position, words) {
  sub(/^[a-zA-Z_]+[ \t\r\n]+[a-zA-Z_][a-zA-Z0-9_]*/, "", text)
  gsub(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/, "", text)
  gsub(/=[^ \t\r\n,)]*/, "", text); gsub(/[(),.]/, " ", text)
  count = split(text, words, /[ \t\r\n]+/); names = ""
  for (position = 1; position <= count; position++) if (words[position] ~ /^[a-zA-Z_][a-zA-Z0-9_]*$/) names = names " " words[position]
  return substr(names, 2)
}
# A <#list>/<#items> header binds its "as" names rather than using them, and a <#macro>/<#function> header declares
# parameters; only the rest of a header can refer to an outer loop.
function check_header_references(text,   keyword) {
  keyword = text; sub(/[^a-zA-Z_].*$/, "", keyword)
  if (kind != "@" && keyword ~ /^(macro|function)$/) return
  if (kind != "@" && keyword ~ /^(list|items)$/) sub(/[ \t\r\n]as[ \t\r\n].*$/, "", text)
  check_loop_references(text)
}
function loop_bound(variable,   level) {
  for (level = depth; level > 0; level--) if (index(" " loopVariables[level] " ", " " variable " ")) return 1
  return 0
}
# A loop variable or a macro/function parameter: either may itself be named row_index.
function name_bound(name,   level) {
  for (level = depth; level > 0; level--) if (index(" " loopVariables[level] " " parameters[level] " ", " " name " ")) return 1
  return 0
}
# <#local label = …> inside a macro that takes label: from there on the name is the assigned value, for the rest of
# the scope that bound it.
function note_rebound(name,   level) {
  for (level = depth; level > 0; level--)
    if (index(" " loopVariables[level] " " parameters[level] " ", " " name " ")) { rebound[level] = rebound[level] " " name; return }
}
function name_rebound(name,   level) {
  for (level = depth; level > 0; level--) if (index(rebound[level] " ", " " name " ")) return 1
  return 0
}
# Renaming a loop (as item -> as component) and leaving item_index or item?counter behind renders without error in
# NetSuite but silently drops what that expression guarded.
function check_loop_references(text,   rest, reference, variable, before, after) {
  gsub(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/, "", text)
  rest = text
  while (match(rest, /[a-zA-Z_][a-zA-Z0-9_]*(_index|_has_next|\?(index|counter|has_next|is_first|is_last|item_parity|item_parity_cap|item_cycle|is_even_item|is_odd_item))/)) {
    before = RSTART > 1 ? substr(rest, RSTART - 1, 1) : ""
    after = substr(rest, RSTART + RLENGTH, 1)
    reference = substr(rest, RSTART, RLENGTH)
    rest = substr(rest, RSTART + RLENGTH)
    if (before ~ /[a-zA-Z0-9_.]/ || after ~ /[a-zA-Z0-9_]/) continue
    if (reference !~ /\?/ && (reference in assigned || name_bound(reference))) continue
    variable = reference; sub(/(_index|_has_next|\?[a-z_]+)$/, "", variable)
    if (!loop_bound(variable))
      finding("WARN", startLine, startCol, "freemarker.loop-variable", reference " needs a loop variable " variable ", but no enclosing <#list> or <#items> binds it (a renamed loop?); NetSuite renders without error and drops what it guards")
  }
}
function open_string_literal() {
  literalText = ""; literalLine = FNR; literalCol = pos
  literalPreceding = mode == "directive" ? body : expression
  sub(/[ \t\r\n]+$/, "", literalPreceding)
  if (literalPreceding ~ /(^|[^a-zA-Z0-9_])r$/) { sub(/r$/, "", literalPreceding); sub(/[ \t\r\n]+$/, "", literalPreceding) }
}
# NetSuite escapes record fields but prints a string literal as written, and BFO then reads its & or < as XML. Only a
# literal that can reach the output counts: in ${…}, in an assign/global/local value, or as a macro-call argument;
# not one that is compared, searched for (?replace's first argument, ?split, ?contains) or escaped (?html, ?xml).
function check_string_literal(   following, builtin_name, problem, shown, message) {
  if (mode == "directive" && (closing || (kind == "#" && body !~ /^(assign|global|local)[ \t\r\n]/))) return
  problem = markup_problem(literalText)
  if (problem == "") return
  following = substr(line, pos); sub(/^[ \t\r]+/, "", following)
  if (literalPreceding ~ /[=!<>]=$/ || following ~ /^[=!]=/ || escapes_markup(following)) return
  if (match(literalPreceding, /\?[a-zA-Z_]+[ \t\r\n]*\($/)) {
    builtin_name = substr(literalPreceding, RSTART + 1, RLENGTH - 1); sub(/[ \t\r\n]*\($/, "", builtin_name)
    if (camel_to_lower(builtin_name, "_") in searchBuiltin) return
  }
  shown = literalText; gsub(/[\t\r\n]+/, " ", shown); if (length(shown) > 40) shown = substr(shown, 1, 37) "..."
  message = "string literal \"" shown "\" " problem
  # A literal that is the whole value of an assignment (<#assign name = "literal">, or one of several in the tag):
  # whether it prints, and how, is decided where name is used.
  if (mode == "directive" && kind == "#" && following ~ /^(\/?>|,|[a-zA-Z_][a-zA-Z0-9_]*[ \t\r\n]*=[^=])/ \
      && match(literalPreceding, /(^[a-z]+[ \t\r\n]+|[, \t\r\n])[a-zA-Z_][a-zA-Z0-9_]*[ \t\r\n]*=$/)) {
    pendingCount++; pendingName[pendingCount] = literalPreceding
    sub(/[ \t\r\n]*=$/, "", pendingName[pendingCount]); sub(/^.*[^a-zA-Z0-9_]/, "", pendingName[pendingCount])
    pendingLine[pendingCount] = literalLine; pendingCol[pendingCount] = literalCol
    pendingSeverity[pendingCount] = markupSeverity; pendingMessage[pendingCount] = message
    return
  }
  finding(markupSeverity, literalLine, literalCol, "freemarker.string-markup", message)
}
# "" when the text can go into XML as written: every & starts an entity and every < belongs to tags that are closed
# inside the text ("<br />", "<b>Total</b>"). Otherwise what is wrong and how to write it, with markupSeverity set:
# a tag left open may be closed by another literal, so that one is a WARN.
function markup_problem(text,   rest, tag, tag_name, open_count, open_names) {
  if (text !~ /[&<]/) return ""
  markupSeverity = "ERROR"
  gsub(/\$\{[^}]*\}/, "", text)
  rest = text
  while (match(rest, /&/)) {
    rest = substr(rest, RSTART)
    if (rest !~ /^&([a-zA-Z][a-zA-Z0-9]*|#[0-9]+|#x[0-9a-fA-F]+);/)
      return "prints a bare & into the XML, and NetSuite fails with \"Error Parsing XML: The entity name must immediately follow the '&'\"; write &amp; in the literal"
    rest = substr(rest, 2)
  }
  rest = text; open_count = 0
  while (match(rest, /</)) {
    rest = substr(rest, RSTART)
    if (!match(rest, /^<\/?[a-zA-Z][^<>]*>/)) return "prints a < that starts no tag, so the XML does not parse in NetSuite; write &lt; in the literal"
    tag = substr(rest, 1, RLENGTH); rest = substr(rest, RLENGTH + 1)
    if (tag ~ /\/>$/) continue
    tag_name = tag; sub(/^<\/?/, "", tag_name); sub(/[ \t\r\n>].*$/, "", tag_name)
    if (substr(tag, 2, 1) != "/") open_names[++open_count] = tag_name
    else if (open_count == 0 || open_names[open_count--] != tag_name) { open_count = -1; break }
  }
  if (open_count == 0) return ""
  markupSeverity = "WARN"
  return "prints " (open_count > 0 ? "<" open_names[open_count] ">, a tag it does not close" : "</" tag_name ">, a tag it did not open") "; unless the output pairs it elsewhere the XML does not parse in NetSuite, so write &lt; in the literal for text, or keep a tag and its close in one literal"
}
# "?trim?html…" -> 1: a built-in chain right after a value that escapes it for XML.
function escapes_markup(text,   name) {
  while (match(text, /^\?[a-zA-Z_]+/)) {
    name = camel_to_lower(substr(text, 2, RLENGTH - 1), "_")
    if (name in escapingBuiltin) return 1
    text = substr(text, RLENGTH + 1)
  }
  return 0
}
# Where a variable holding a literal can reach the output: an assign/global/local value or a macro-call argument.
function note_printing_directive(text) {
  if (kind == "@") sub(/^[a-zA-Z_][a-zA-Z0-9_.]*/, "", text)
  else if (!sub(/^(assign|global|local)[ \t\r\n]+[a-zA-Z_][a-zA-Z0-9_]*[ \t\r\n]*=/, "", text)) return
  note_printed_variables(text)
}
# A name an enclosing loop or macro binds is that binding, not the assigned variable of the same name (unless the
# scope has reassigned it), and a name right before a single = is the target of an assignment or the name of a macro
# argument, not a value.
function note_printed_variables(text,   rest, name, before) {
  gsub(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/, "", text)
  rest = text
  while (match(rest, /[a-zA-Z_][a-zA-Z0-9_]*/)) {
    before = RSTART > 1 ? substr(rest, RSTART - 1, 1) : ""
    name = substr(rest, RSTART, RLENGTH); rest = substr(rest, RSTART + RLENGTH)
    if (before == "." || before == "?" || rest ~ /^[ \t\r\n]*=([^=]|$)/ || (name_bound(name) && !name_rebound(name))) continue
    if (!escapes_markup(rest)) printedBare[name] = 1
  }
}
# A square-bracket tag is FreeMarker only in a template that starts with [#ftl]; anywhere else it is text.
function check_square_syntax(text, at_col,   offset, tag, name, is_closing, shown, written) {
  if (squareTemplate) return
  text = blank_xml_comments(text)
  if (index(text, "[") == 0) return
  offset = 0
  while (match(substr(text, offset + 1), /\[\/?[#@]([a-zA-Z_][a-zA-Z0-9_.]*|--)/)) {
    tag = substr(text, offset + RSTART, RLENGTH); offset += RSTART + RLENGTH - 1
    is_closing = substr(tag, 2, 1) == "/"; name = substr(tag, 3 + is_closing)
    if (substr(tag, 2 + is_closing, 1) == "@") {
      squareCallCount++; squareCallName[squareCallCount] = name
      squareCallLine[squareCallCount] = FNR; squareCallCol[squareCallCount] = at_col + offset - length(tag)
      squareCallShown[squareCallCount] = is_closing ? "[/@" name "]" : "[@" name " …]"
      continue
    }
    if (name == "--") { shown = "[#-- … --]"; written = "<#-- … -->" }
    else {
      name = camel_to_lower(name, "")
      if (!(name in directive)) continue
      shown = is_closing ? "[/#" name "]" : "[#" name " …]"; written = is_closing ? "</#" name ">" : "<#" name " …>"
    }
    squareSeen = 1
    square_finding(FNR, at_col + offset - length(tag), shown, written)
  }
}
function square_finding(at_line, at_col, shown, written) {
  finding("WARN", at_line, at_col, "freemarker.square-syntax", shown " is square-bracket FreeMarker, which this template does not use (it does not start with [#ftl]), so NetSuite prints it as literal text; write " written)
}
function blank_xml_comments(text,   result, opening, ending) {
  if (!inXmlComment && index(text, "<!--") == 0) return text
  result = ""
  while (text != "") {
    if (inXmlComment) {
      ending = index(text, "-->")
      if (!ending) return result blanks(length(text))
      result = result blanks(ending + 2); text = substr(text, ending + 3); inXmlComment = 0
    } else {
      opening = index(text, "<!--")
      if (!opening) return result text
      result = result substr(text, 1, opening + 3); text = substr(text, opening + 4); inXmlComment = 1
    }
  }
  return result
}
BEGIN {
  FS = "\t"; SPACES = sprintf("%512s", ""); EXES = SPACES; gsub(/ /, "x", EXES); seekingDeclaration = 1
  split("if list items macro function attempt switch compress escape noescape autoesc noautoesc outputformat noparse assign global local", names, " ")
  for (i in names) blockDirective[names[i]] = 1
  allowedParents["else"] = "if list"; allowedParents["elseif"] = "if"; allowedParents["recover"] = "attempt"
  allowedParents["case"] = "switch"; allowedParents["default"] = "switch"; allowedParents["on"] = "switch"
  split("replace split contains starts_with ends_with index_of last_index_of keep_before keep_before_last keep_after keep_after_last remove_beginning remove_ending matches seq_contains seq_index_of seq_last_index_of", names, " ")
  for (position in names) searchBuiltin[names[position]] = 1
  split("html xml xhtml url url_path", escapingNames, " ")
  for (position in escapingNames) escapingBuiltin[escapingNames[position]] = 1
}
FNR == NR { if ($1 == "B") builtin[$2] = 1; else if ($1 == "D") directive[$2] = 1; next }
{
  line = $0; len = length(line); out = ""; xmlOut = ""; pos = 1; lineText = ""
  if (!templateStarted && line ~ /[^ \t\r]/) { templateStarted = 1; squareTemplate = (line ~ /^[ \t]*\[#ftl[ \t\r\]]/) }
  while (pos <= len) {
    if (mode == "comment") {
      found = index(substr(line, pos), "-->")
      if (!found) { put(blanks(len - pos + 1)); pos = len + 1 } else { put(blanks(found + 2)); pos += found + 2; mode = "" }
      continue
    }
    if (mode == "noparse") {
      if (!match(substr(line, pos), /<\/#no[pP]arse/)) { put(substr(line, pos)); pos = len + 1 }
      else { put(substr(line, pos, RSTART - 1)); pos += RSTART - 1; mode = "" }
      continue
    }
    if (mode == "directive" || mode == "interpolation") { scan_expression(); continue }
    rest = substr(line, pos)
    if (!match(rest, /<\/?[#@][a-zA-Z_-]|\$\{/)) { put(rest); lineText = lineText rest; check_square_syntax(rest, pos); break }
    plainText = substr(rest, 1, RSTART - 1); put(plainText); lineText = lineText plainText; check_square_syntax(plainText, pos)
    pos += length(plainText); startLine = FNR; startCol = pos; quote = ""
    if (substr(line, pos, 4) == "<#--") { mode = "comment"; put("    "); pos += 4 }
    else if (substr(line, pos, 2) == "${") { mode = "interpolation"; braces = 1; expression = ""; put("xx"); pos += 2 }
    else {
      closing = (substr(line, pos + 1, 1) == "/"); kind = substr(line, pos + 1 + closing, 1)
      mode = "directive"; body = ""; parens = 0; put(blanks(2 + closing)); pos += 2 + closing
    }
  }
  if (mode == "directive") body = body "\n"
  # FreeMarker output drops its own spans and any line holding only FTL tags, so <#ftl …> on a line of
  # its own (NetSuite's standard label templates) or <#assign …><?xml …?> still puts the declaration first.
  if (seekingDeclaration && !(lineText ~ /^[ \t\r]*$/ && lineText != line)) {
    if (lineText ~ /^<\?xml[ \t]/ && (FNR > 1 || line !~ /^<\?xml/)) print FNR > declarationFile
    seekingDeclaration = 0
  }
  print out > strippedFile; print xmlOut > xmlCopyFile
}
END {
  if (mode == "comment") { finding("ERROR", startLine, startCol, "freemarker.comment", "<#-- is never closed with -->"); corrupt = 1 }
  if (mode == "directive") { finding("ERROR", startLine, startCol, "freemarker.tag", "this FreeMarker tag never ends with >"); corrupt = 1 }
  if (mode == "interpolation") finding("ERROR", startLine, startCol, "freemarker.interpolation", "${ is never closed with }")
  for (; depth > 0; depth--) {
    finding("ERROR", stackLine[depth], stackCol[depth], "freemarker.unclosed", "<#" stackName[depth] "> is never closed with </#" stackName[depth] ">")
    if (stackName[depth] ~ /^(macro|function)$/) print "M\t" stackLine[depth] "\t" stackCol[depth] "\t" FNR + 1 "\t1" > macroFile
  }
  for (pending = 1; pending <= pendingCount; pending++)
    if (pendingName[pending] in printedBare)
      finding(pendingSeverity[pending], pendingLine[pending], pendingCol[pending], "freemarker.string-markup", pendingMessage[pending])
  for (call = 1; call <= squareCallCount; call++) {
    name = squareCallName[call]; sub(/\..*$/, "", name)
    if (squareSeen || name in macroDefined || name == "filecabinet")
      square_finding(squareCallLine[call], squareCallCol[call], squareCallShown[call], "<" substr(squareCallShown[call], 2, length(squareCallShown[call]) - 2) ">")
  }
  if (corrupt) print "corrupt" > corruptFile
}
