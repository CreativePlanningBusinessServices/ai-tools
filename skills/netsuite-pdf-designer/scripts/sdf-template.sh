#!/usr/bin/env bash
# sdf-template.sh — saves and creates Advanced PDF/HTML templates through a scratch SuiteCloud (SDF) project,
# because NetSuite has no API that writes them.
# usage:
#   sdf-template.sh init   <authid> <project-dir>
#   sdf-template.sh import <project-dir> <scriptid>
#   sdf-template.sh stage  <project-dir> <scriptid> <draft.xml> --base <base-source> [--force]
#   sdf-template.sh create <project-dir> <scriptid> <draft.xml> --title <t> --printtype <TRANSACTION|STATEMENT|…>
#                          [--trantype <CUSTINVC…>] [--standard <STDTMPL…>] [--account <netsuite-cli alias>]
#   sdf-template.sh mark-rendered <project-dir> <scriptid> <draft.xml> <render-response.json>
#   sdf-template.sh deploy <project-dir> <scriptid> --expect <Update|Create> --authid <authid> [--unrendered]
# deploy wants a render receipt: mark-rendered records the draft's SHA-256 once its draft render returned a PDF, and
# deploy refuses a staged source with any other hash. --unrendered is for print types that have no preview.
# create --account asks that account whether the scriptid is already taken.
# exit 0 ok, 1 refused/failed (reason on stderr), 2 usage
set -uo pipefail

script_dir="$(cd "$(dirname "$0")" && pwd)"
validator="$script_dir/pdf-validate.sh"
templates_folder="Objects/Templates"
receipts_folder=".rendered"

usage() {
  cat >&2 <<'USAGE'
usage: sdf-template.sh init   <authid> <project-dir>
       sdf-template.sh import <project-dir> <scriptid>
       sdf-template.sh stage  <project-dir> <scriptid> <draft.xml> --base <base-source> [--force]
       sdf-template.sh create <project-dir> <scriptid> <draft.xml> --title <t> --printtype <type> [--trantype <t>] [--standard <STDTMPL…>] [--account <alias>]
       sdf-template.sh mark-rendered <project-dir> <scriptid> <draft.xml> <render-response.json>
       sdf-template.sh deploy <project-dir> <scriptid> --expect <Update|Create> --authid <authid> [--unrendered]
USAGE
  exit 2
}
refuse() { echo "sdf-template: $*" >&2; exit 1; }

main() {
  [ $# -ge 1 ] || usage
  local command="$1"; shift
  case "$command" in
    init) command_init "$@" ;;
    import) command_import "$@" ;;
    stage) command_stage "$@" ;;
    create) command_create "$@" ;;
    mark-rendered) command_mark_rendered "$@" ;;
    deploy) command_deploy "$@" ;;
    *) usage ;;
  esac
}

command_stage() {
  [ $# -ge 3 ] || usage
  local project_dir="$1" scriptid base_file="" force=0 draft_file="$3"
  scriptid="$(normalize_scriptid "$2")" || exit 1
  shift 3
  while [ $# -gt 0 ]; do
    case "$1" in
      --base) [ $# -ge 2 ] || usage; base_file="$2"; shift ;;
      --force) force=1 ;;
      *) usage ;;
    esac
    shift
  done
  [ -n "$base_file" ] || usage
  require_project "$project_dir"
  # A refusal below must leave nothing deployable behind.
  write_deploy_xml "$project_dir" || exit 1
  [ -r "$draft_file" ] || refuse "cannot read draft $draft_file"
  [ -r "$base_file" ] || refuse "cannot read base $base_file"
  validate_draft "$draft_file" staged

  import_template "$project_dir" "$scriptid" || exit 1
  local template_file="$project_dir/$templates_folder/$scriptid.template.xml"
  if [ "$force" -eq 0 ] && [ "$(strip_carriage_returns "$template_file")" != "$(strip_carriage_returns "$base_file")" ]; then
    refuse "$scriptid changed in NetSuite since the draft's base was read; re-read it and merge, or pass --force to overwrite"
  fi
  cp "$draft_file" "$template_file" || exit 1
  write_deploy_xml "$project_dir" "$scriptid" || exit 1
  echo "staged $scriptid in $project_dir"
}

command_create() {
  [ $# -ge 3 ] || usage
  local project_dir="$1" scriptid="$2" draft_file="$3"
  local title="" printtype="" trantype="" standard="STDTMPLEMPTY" account_alias=""
  shift 3
  while [ $# -gt 0 ]; do
    case "$1" in
      --title) [ $# -ge 2 ] || usage; title="$2"; shift ;;
      --printtype) [ $# -ge 2 ] || usage; printtype="$2"; shift ;;
      --trantype) [ $# -ge 2 ] || usage; trantype="$2"; shift ;;
      --standard) [ $# -ge 2 ] || usage; standard="$2"; shift ;;
      --account) [ $# -ge 2 ] && [ -n "$2" ] || usage; account_alias="$2"; shift ;;
      *) usage ;;
    esac
    shift
  done
  [ -n "$title" ] && [ -n "$printtype" ] || usage
  # A custom record's template is tied to its record type by a <recordtype> reference, which this object does not carry.
  [ "$(printf '%s' "$printtype" | tr '[:lower:]' '[:upper:]')" != "CUSTOMRECORD" ] \
    || refuse "create cannot make a CUSTOMRECORD template: the object needs a <recordtype> reference to its custom record type, which create does not write. Create it in NetSuite for that record type, then edit it with stage and deploy"
  require_project "$project_dir"
  write_deploy_xml "$project_dir" || exit 1
  [ -r "$draft_file" ] || refuse "cannot read draft $draft_file"
  scriptid="$(normalize_scriptid "$scriptid")" || exit 1
  validate_draft "$draft_file" created
  [ -z "$account_alias" ] || require_unused_scriptid "$account_alias" "$scriptid"

  local trantype_line=""
  [ -z "$trantype" ] || trantype_line="  <trantype>$(xml_escape "$trantype")</trantype>"
  {
    printf '<advancedpdftemplate scriptid="%s" standard="%s">\n' "$scriptid" "$(xml_escape "$standard")"
    printf '  <description></description>\n'
    printf '  <displaysourcecode>T</displaysourcecode>\n'
    printf '  <isinactive>F</isinactive>\n'
    printf '  <preferred>F</preferred>\n'
    printf '  <printtype>%s</printtype>\n' "$(xml_escape "$printtype")"
    printf '  <title>%s</title>\n' "$(xml_escape "$title")"
    [ -z "$trantype_line" ] || printf '%s\n' "$trantype_line"
    printf '</advancedpdftemplate>\n'
  } > "$project_dir/$templates_folder/$scriptid.xml" || exit 1
  cp "$draft_file" "$project_dir/$templates_folder/$scriptid.template.xml" || exit 1
  write_deploy_xml "$project_dir" "$scriptid" || exit 1
  echo "created $scriptid in $project_dir"
}

command_mark_rendered() {
  [ $# -eq 4 ] || usage
  local project_dir="$1" scriptid draft_file="$3" response_file="$4" draft_hash
  scriptid="$(normalize_scriptid "$2")" || exit 1
  require_project "$project_dir"
  [ -r "$draft_file" ] || refuse "cannot read draft $draft_file"
  [ -r "$response_file" ] || refuse "cannot read render response $response_file"
  jq -e 'type == "object"' "$response_file" >/dev/null 2>&1 \
    || refuse "$response_file is not a render response (a JSON object); no receipt was written"
  jq -e '.error == null' "$response_file" >/dev/null \
    || refuse "the draft render failed, so no receipt was written: $(jq -r '.error | tostring' "$response_file")"
  jq -e '(.pdf | type) == "string" and (.pdf | length) > 0' "$response_file" >/dev/null \
    || refuse "the render response has no pdf; no receipt was written"
  # A saved, native or raw render succeeds on other markup than this draft.
  jq -e '.mode == "draft"' "$response_file" >/dev/null \
    || refuse "the response is $(jq -r 'if (.mode | type) == "string" then "a \(.mode) render" else "not a draft render" end' "$response_file"), not a render of this draft (send the draft as source); no receipt was written"

  draft_hash="$(file_sha256 "$draft_file")" && [ -n "$draft_hash" ] || refuse "could not hash $draft_file"
  mkdir -p "$project_dir/$receipts_folder" || exit 1
  printf '%s\n' "$draft_hash" > "$project_dir/$receipts_folder/$scriptid.sha256" || exit 1
  echo "recorded the render of $draft_file for $scriptid"
}

command_deploy() {
  [ $# -ge 2 ] || usage
  local project_dir="$1" scriptid expected_verb="" intended_authid="" unrendered=0
  scriptid="$(normalize_scriptid "$2")" || exit 1
  shift 2
  while [ $# -gt 0 ]; do
    case "$1" in
      --expect) [ $# -ge 2 ] || usage; expected_verb="$2"; shift ;;
      --authid) [ $# -ge 2 ] || usage; intended_authid="$2"; shift ;;
      --unrendered) unrendered=1 ;;
      *) usage ;;
    esac
    shift
  done
  case "$expected_verb" in Update|Create) ;; *) usage ;; esac
  [ -n "$intended_authid" ] || usage
  require_project "$project_dir"

  local authid
  authid="$(jq -r '.defaultAuthId // empty' "$project_dir/project.json")"
  [ -n "$authid" ] || refuse "project.json has no defaultAuthId"
  echo "deploying with auth id $authid"
  [ "$authid" = "$intended_authid" ] || refuse "project.json targets $authid, not $intended_authid; nothing was deployed"
  grep -qF "<path>~/$templates_folder/$scriptid.template.xml</path>" "$project_dir/deploy.xml" \
    || refuse "nothing is staged for $scriptid (a refused stage or create leaves nothing to deploy); run stage or create first"
  # stage and create validated the draft, but the staged copy can be edited after them; check what NetSuite would get.
  validate_draft "$project_dir/$templates_folder/$scriptid.template.xml" deployed
  [ "$unrendered" -eq 1 ] || require_render_receipt "$project_dir" "$scriptid"

  local preview preview_status
  preview="$(cd "$project_dir" && suitecloud project:deploy --dryrun 2>&1)"; preview_status=$?
  if [ "$preview_status" -ne 0 ]; then
    printf '%s\n' "$preview" >&2
    refuse "the deploy dry run failed; nothing was deployed"
  fi

  local object_steps expected_step
  object_steps="$(printf '%s\n' "$preview" | strip_terminal_codes | awk '
    /CUSTOM_OBJECT_(CREATION|UPDATE) --- / { verb = ($0 ~ /CREATION/) ? "Create" : "Update"; id = $0; sub(/.*--- /, "", id); sub(/ .*/, "", id); print verb " " id; next }
    /(Create|Update) object -- / { verb = ($0 ~ /Create object/) ? "Create" : "Update"; id = $0; sub(/.*object -- /, "", id); sub(/[ (].*/, "", id); print verb " " id }')"
  expected_step="$expected_verb $scriptid"
  if [ "$object_steps" != "$expected_step" ]; then
    printf '%s\n' "$preview" >&2
    refuse "the dry run lists [$(printf '%s' "$object_steps" | tr '\n' ';')] but only [$expected_step] was expected; nothing was deployed"
  fi

  (cd "$project_dir" && suitecloud project:deploy) || refuse "project:deploy failed"
}

command_init() {
  [ $# -eq 2 ] || usage
  local authid="$1" project_dir="$2"
  if ! list_auth_ids | grep -Fxq "$authid"; then
    refuse "$authid is not a SuiteCloud auth id (see: suitecloud account:manageauth --list)"
  fi
  if [ -e "$project_dir" ] && [ -n "$(ls -A "$project_dir" 2>/dev/null)" ]; then
    is_designer_project "$project_dir" && [ "$(jq -r '.defaultAuthId // empty' "$project_dir/project.json" 2>/dev/null)" = "$authid" ] \
      || refuse "$project_dir is not empty and is not a cp-pdf-designer project for $authid"
  fi
  mkdir -p "$project_dir/$templates_folder" || exit 1
  printf '{ "defaultAuthId": "%s" }\n' "$authid" > "$project_dir/project.json" || exit 1
  cat > "$project_dir/manifest.xml" <<'MANIFEST'
<manifest projecttype="ACCOUNTCUSTOMIZATION">
  <projectname>cp-pdf-designer</projectname>
  <frameworkversion>1.0</frameworkversion>
  <dependencies>
    <features>
      <feature required="true">SERVERSIDESCRIPTING</feature>
      <feature required="true">ADVANCEDPRINTING</feature>
    </features>
  </dependencies>
</manifest>
MANIFEST
  echo "module.exports = { defaultProjectFolder: '.', commands: {} };" > "$project_dir/suitecloud.config.js" || exit 1
  write_deploy_xml "$project_dir" || exit 1
  echo "initialized $project_dir for $authid"
}

command_import() {
  [ $# -eq 2 ] || usage
  require_project "$1"
  local scriptid
  scriptid="$(normalize_scriptid "$2")" || exit 1
  import_template "$1" "$scriptid" || exit 1
}

import_template() {
  local project_dir="$1" scriptid="$2"
  rm -f "$project_dir/$templates_folder/$scriptid.xml" "$project_dir/$templates_folder/$scriptid.template.xml"
  (cd "$project_dir" && suitecloud object:import --type advancedpdftemplate --scriptid "$scriptid" \
    --destinationfolder "/$templates_folder") >&2 || { echo "sdf-template: object:import of $scriptid failed" >&2; return 1; }
  [ -f "$project_dir/$templates_folder/$scriptid.template.xml" ] || { echo "sdf-template: import produced no $scriptid.template.xml" >&2; return 1; }
}

# deploy.xml is rewritten for every staged object so a deploy can never carry another template along.
write_deploy_xml() {
  local project_dir="$1" scriptid="${2:-}"
  {
    echo '<deploy>'
    echo '  <objects>'
    if [ -n "$scriptid" ]; then
      echo "    <path>~/$templates_folder/$scriptid.xml</path>"
      echo "    <path>~/$templates_folder/$scriptid.template.xml</path>"
    fi
    echo '  </objects>'
    echo '</deploy>'
  } > "$project_dir/deploy.xml"
}

require_project() {
  is_designer_project "$1" || refuse "$1 is not a project made by 'sdf-template.sh init'"
}

is_designer_project() {
  [ -f "$1/project.json" ] && [ -d "$1/$templates_folder" ] && [ -f "$1/manifest.xml" ] \
    && grep -q '<projectname>cp-pdf-designer</projectname>' "$1/manifest.xml"
}

# validate_draft <file> <staged|created>: refuses with the validator's full output unless it exits 0.
validate_draft() {
  local draft_file="$1" outcome="$2" validator_output validator_status
  validator_output="$(bash "$validator" "$draft_file" 2>&1)"; validator_status=$?
  if [ "$validator_status" -ne 0 ]; then
    printf '%s\n' "$validator_output" >&2
    refuse "the draft did not pass pdf-validate.sh; nothing was $outcome"
  fi
}

# stage and create copy the draft byte for byte, so the staged source hashes the same as the draft that rendered.
# The validator cannot see every fault that fails a render, and a template saved with one fails every print.
require_render_receipt() {
  local project_dir="$1" scriptid="$2" receipt_file staged_hash next_step
  if grep -q '<printtype>PRICELIST</printtype>' "$project_dir/$templates_folder/$scriptid.xml" 2>/dev/null; then
    echo "no render receipt needed: a PRICELIST template has no preview"
    return 0
  fi
  receipt_file="$project_dir/$receipts_folder/$scriptid.sha256"
  next_step="render the staged draft, save the response to a file and run: sdf-template.sh mark-rendered <project-dir> $scriptid <draft.xml> <render-response.json>. Pass --unrendered only for a print type with no preview (a price list, a Print Checks batch layout)"
  [ -f "$receipt_file" ] || refuse "no render receipt for $scriptid, so nothing was deployed; $next_step"
  staged_hash="$(file_sha256 "$project_dir/$templates_folder/$scriptid.template.xml")" || refuse "could not hash the staged source of $scriptid"
  [ "$(cat "$receipt_file")" = "$staged_hash" ] \
    || refuse "the staged source of $scriptid is not the draft that rendered (it changed after mark-rendered, or the receipt is for another draft), so nothing was deployed; $next_step"
}

# normalize_scriptid has already limited the scriptid to letters, digits and underscores, so it is safe in the SQL.
require_unused_scriptid() {
  local account_alias="$1" scriptid="$2" upper_scriptid existing_id
  upper_scriptid="$(printf '%s' "$scriptid" | tr '[:lower:]' '[:upper:]')"
  existing_id="$(netsuite-cli suiteql --account "$account_alias" "SELECT id FROM advancedpdftemplate WHERE UPPER(scriptid) = '$upper_scriptid'" \
    | jq -r 'if (.items | type) == "array" then (.items[0].id // empty) else error("no items array") end')" \
    || refuse "could not check $account_alias for $scriptid; nothing was created"
  [ -z "$existing_id" ] \
    || refuse "$scriptid already exists in $account_alias as id $existing_id; nothing was created. To change it use stage, then deploy --expect Update"
}

list_auth_ids() {
  suitecloud account:manageauth --list 2>/dev/null | strip_terminal_codes | awk -F' [|] ' 'NF >= 2 { gsub(/^[ \t]+|[ \t]+$/, "", $1); print $1 }'
}

strip_terminal_codes() { sed $'s/\x1b\\[[0-9;]*[A-Za-z]//g'; }
# Command substitution drops trailing newlines, so a base saved with `jq -r` (which appends one) still matches.
strip_carriage_returns() { tr -d '\r' < "$1"; }
file_sha256() { shasum -a 256 < "$1" | cut -d ' ' -f 1; }
# Prints the lowercase scriptid; it becomes a file name and XML text, so anything else is refused.
normalize_scriptid() {
  local scriptid
  scriptid="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "$scriptid" in
    custtmpl_*[!a-z0-9_]* | custtmpl_ | *$'\n'*) ;;
    custtmpl_*) printf '%s' "$scriptid"; return 0 ;;
  esac
  echo "sdf-template: '$1' is not a valid template scriptid (custtmpl_ followed by letters, digits, underscores)" >&2
  return 1
}
xml_escape() { printf '%s' "$1" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g'; }

main "$@"
