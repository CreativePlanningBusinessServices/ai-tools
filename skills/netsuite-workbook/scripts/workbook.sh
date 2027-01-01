#!/usr/bin/env bash
# workbook.sh — previews, saves, changes and deletes SuiteAnalytics workbooks and datasets from JSON definitions.
# NetSuite has no API that saves a workbook or changes a dataset. The cp_workbook_rl RESTlet turns definitions into
# SuiteCloud (SDF) objects and back, and this script exports and deploys those from a scratch SuiteCloud project.
# usage:
#   workbook.sh init    <project-dir> --authid <SuiteCloud auth id> --account <netsuite-cli alias>
#   workbook.sh pull    <project-dir> <custworkbook…|custdataset…> [--force]
#   workbook.sh preview <project-dir> [<tab name, tab id or dataset id> …]
#   workbook.sh deploy  <project-dir> --expect <Create|Update> [--accept-losses] [--unpreviewed] [--force]
#   workbook.sh delete  <project-dir> <custworkbook…|custdataset…> [--force]
#   workbook.sh restore <project-dir> <custworkbook…|custdataset…>
# One project folder holds one workbook with its datasets, or datasets alone:
#   definitions/  the JSON to edit, one file per workbook or dataset     results/      what the previews returned
#   saved/        what NetSuite had at the last pull or deploy           deleted/      what delete removed, for restore
#                                                                        overwritten/  what deploy --force replaced
# deploy wants every new or changed tab to have run in a preview; --unpreviewed is for tabs that scripts cannot run.
# pull --force throws away edits that are not deployed; deploy --force overwrites a change made in NetSuite since the pull;
# delete --force deletes a dataset although the workbooks that delete named before could not be checked for it. restore
# brings back what delete removed, or what somebody else deleted after the last pull or deploy, just as it was.
# When a deploy is stopped, the next command in the folder first finds out what NetSuite saved of it.
# exit 0 ok, 1 refused/failed (reason on stderr), 2 usage
set -uo pipefail

script_id=customscript_cp_workbook_rl
deployment_id=customdeploy_cp_workbook_rl
project_name=cp-workbook-designer
calls_at_once=4
# Next to the logins that it protects; temporary folders are not the same in every terminal.
suitecloud_lock="$HOME/.suitecloud-sdk/cp-workbook.lock"
[ -d "${suitecloud_lock%/*}" ] || suitecloud_lock="/tmp/cp-workbook-$(id -u).lock"
longest_wait=600
# NetSuite finishes a deploy within this time, also when nobody waits for its answer any more.
longest_deploy=60

usage() {
  cat >&2 <<'USAGE'
usage: workbook.sh init    <project-dir> --authid <SuiteCloud auth id> --account <netsuite-cli alias>
       workbook.sh pull    <project-dir> <custworkbook…|custdataset…> [--force]
       workbook.sh preview <project-dir> [<tab name, tab id or dataset id> …]
       workbook.sh deploy  <project-dir> --expect <Create|Update> [--accept-losses] [--unpreviewed] [--force]
       workbook.sh delete  <project-dir> <custworkbook…|custdataset…> [--force]
       workbook.sh restore <project-dir> <custworkbook…|custdataset…>
USAGE
  exit 2
}
complain() { echo "workbook: $*" >&2; }
refuse() { complain "$*"; exit 1; }

main() {
  [ $# -ge 1 ] || usage
  local command="$1"; shift
  project=""
  me="$(identity_of $$)"
  [ -n "$me" ] || refuse "ps does not show this process, and without it two commands at once cannot be told apart"
  case "$command" in
    init) command_init "$@" ;;
    pull) command_pull "$@" ;;
    preview) command_preview "$@" ;;
    deploy) command_deploy "$@" ;;
    delete) command_delete "$@" ;;
    restore) command_restore "$@" ;;
    *) usage ;;
  esac
}

command_init() {
  [ $# -ge 1 ] || usage
  local project_dir="$1" authid="" authid_info authid_account alias_account info_file
  account=""; shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --authid) [ $# -ge 2 ] || usage; authid="$2"; shift ;;
      --account) [ $# -ge 2 ] || usage; account="$2"; shift ;;
      *) usage ;;
    esac
    shift
  done
  [ -n "$authid" ] && [ -n "$account" ] || usage

  info_file="$(mktemp)" || exit 1
  run_suitecloud "$info_file" account:manageauth --info "$authid"
  authid_info="$(cat "$info_file")"; rm -f "$info_file"
  authid_account="$(info_line "$authid_info" 'Account ID')"
  [ -n "$authid_account" ] || refuse "$authid is not a SuiteCloud auth id (see: suitecloud account:manageauth --list)"
  alias_account="$(netsuite-cli account list 2>/dev/null | jq -r --arg alias "$account" '.accounts[] | select(.alias == $alias) | .accountId' 2>/dev/null)"
  [ -n "$alias_account" ] || refuse "$account is not a netsuite-cli alias (see: netsuite-cli account list)"
  [ "$(upper "$authid_account")" = "$(upper "$alias_account")" ] \
    || refuse "$authid is for account $authid_account but $account is for $alias_account; a preview in one account says nothing about the other"
  if [ -e "$project_dir" ] && [ -n "$(ls -A "$project_dir" 2>/dev/null)" ]; then
    is_own_project "$project_dir" && [ "$(jq -r '.defaultAuthId // empty' "$project_dir/project.json" 2>/dev/null)" = "$authid" ] \
      || refuse "$project_dir is not empty and is not a $project_name project for $authid"
  fi

  mkdir -p "$project_dir" || exit 1
  project="$(cd "$project_dir" && pwd)" || exit 1
  hold_project
  mkdir -p "$project/definitions" "$project/saved" "$project/results" "$project/Objects" "$project/FileCabinet" || exit 1
  jq -n --arg authid "$authid" '{defaultAuthId: $authid}' > "$project/project.json" || exit 1
  printf '%s\n' "$account" > "$project/account" || exit 1
  echo "module.exports = { defaultProjectFolder: '.', commands: {} };" > "$project/suitecloud.config.js" || exit 1
  write_manifest
  write_deploy_xml

  open_project "$project"
  ask "$work/check.json" GET --param list=datasets --param 'search=no dataset has this name' \
    || refuse "$account does not answer to the workbook RESTlet ($script_id); see netsuite/restlets/INSTALL.md"
  [ "$(info_line "$authid_info" Role)" = Administrator ] || complain "note: $authid is not an Administrator, and SuiteCloud only lets that role export and deploy workbooks and datasets"
  echo "initialized $project for account $authid_account"
  local file
  for file in "$project"/definitions/*.json; do
    [ ! -e "$file" ] || echo "it already has $file: $(jq -r '(.workbook // .dataset).name' "$file" 2>/dev/null || echo "not JSON")"
  done
}

command_pull() {
  [ $# -ge 2 ] || usage
  local project_dir="$1" id is_forced=0 file
  id="$(valid_id "$2")" || exit 1
  shift 2
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) is_forced=1 ;;
      *) usage ;;
    esac
    shift
  done
  open_project "$project_dir"
  index_definitions
  require_place_for "$id"
  if [ "$is_forced" -eq 0 ] && [ -n "$new_ids$changed_ids" ]; then
    refuse "these definitions have edits that are not deployed: $(one_line "$new_ids $changed_ids"). Deploy them first, or pull with --force to throw away the edits of what is pulled"
  fi

  export_objects "$work/export" "$id" && read_export "$work/export" || refuse "nothing was pulled"
  keep_objects "$work/export" "$originals" $(objects_in "$work/export") || refuse "could not write to $project"
  describe_pull "$id"
}

command_preview() {
  [ $# -ge 1 ] || usage
  open_project "$1"; shift
  index_definitions
  [ -n "$all_ids" ] || refuse "there is no definition in $project/definitions; write one there, or pull a workbook or dataset"
  take_workbook_along
  list_previews "$@" || exit 1
  in_parallel preview_one $(line_numbers "$work/previews.tsv")
  local status=$? number
  for number in $(line_numbers "$work/previews.tsv"); do cat "$work/preview_$number.txt" 2>/dev/null; done
  echo "the first 1000 of each are in $project/results"
  local removed; removed="$(removed_tabs)"
  [ -z "$removed" ] || echo "note: a deploy would take out of $workbook_id what is no longer in its definition: $removed"
  return "$status"
}

command_deploy() {
  [ $# -ge 1 ] || usage
  local project_dir="$1" expected="" accept_losses=false is_unpreviewed=0 is_forced=0 check="" checked=0 status=0 alone holder="" removed
  shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --expect) [ $# -ge 2 ] || usage; expected="$2"; shift ;;
      --accept-losses) accept_losses=true ;;
      --unpreviewed) is_unpreviewed=1 ;;
      --force) is_forced=1 ;;
      *) usage ;;
    esac
    shift
  done
  case "$expected" in Create|Update) ;; *) usage ;; esac
  open_project "$project_dir"
  index_definitions
  [ -n "$new_ids$changed_ids" ] || refuse "nothing to deploy: the definitions are what NetSuite has"
  [ "$expected" = Update ] || [ -z "$changed_ids" ] || refuse "this would change $(one_line "$changed_ids"), not only create; use --expect Update"
  [ "$expected" = Create ] || [ -n "$changed_ids" ] || refuse "none of these exist yet: $(one_line "$new_ids"); use --expect Create"
  take_workbook_along
  [ -z "$along" ] || echo "note: $workbook_id is deployed as well, because its tabs use columns that are gone from $along or are other fields there now"
  check_previews
  if [ -n "$unpreviewed" ]; then
    [ "$is_unpreviewed" -eq 1 ] || refuse "not previewed since the last change: $unpreviewed. Run \"preview\" without names, which runs all of these, and look at the results first; --unpreviewed is only for what NetSuite's scripts cannot run"
    echo "note: nobody has seen these run as they are now: $unpreviewed"
  fi

  # The exports only take SuiteCloud and the builds only the RESTlet, so they can run at the same time.
  if [ -n "$changed_ids" ]; then find_changes_in_netsuite > "$work/changes.txt" 2>&1 & check=$!; fi
  build_options="$(jq -n --argjson acceptLosses "$accept_losses" '{acceptLosses: $acceptLosses}')"
  mkdir -p "$work/built"
  in_parallel build_dataset $(only_type dataset "$new_ids $changed_ids") || { wait; refuse "nothing was deployed"; }
  if is_listed "$workbook_id" "$new_ids $changed_ids"; then build_workbook "$workbook_id" || { wait; refuse "nothing was deployed"; }; fi
  alone="$(datasets_without_workbook)"
  if [ -n "$alone" ]; then
    holder="$(new_holder_id)"
    build_holder "$holder" "$alone" || { wait; refuse "nothing was deployed"; }
  fi
  [ -z "$check" ] || wait "$check" || checked=$?
  if [ "$checked" -ne 0 ]; then
    cat "$work/changes.txt" >&2
    [ "$checked" -eq 2 ] || refuse "nothing was deployed"
    [ "$is_forced" -eq 1 ] || refuse "nothing was deployed. Keep a copy of your definition, pull --force, and make the edits again in what that brings; or overwrite these changes with deploy --force"
    keep_overwritten
  fi

  removed="$(removed_tabs)"
  deploy_built "$holder" || exit 1
  echo "deployed $(one_line "$new_ids $changed_ids")"
  [ -z "$removed" ] || echo "taken out of $workbook_id: $removed"
  check_saved $(only_listed "$workbook_id" "$new_ids $changed_ids") $alone || status=1
  [ -z "$changed_ids" ] || echo "note: a deploy removes the sharing with single roles and employees; share $(one_line "$changed_ids") again in NetSuite if it had any (sharing with everyone stays)"
  return "$status"
}

command_delete() {
  [ $# -ge 2 ] || usage
  local project_dir="$1" id folder is_forced=0
  id="$(valid_id "$2")" || exit 1
  shift 2
  while [ $# -gt 0 ]; do
    case "$1" in
      --force) is_forced=1 ;;
      *) usage ;;
    esac
    shift
  done
  open_project "$project_dir"
  index_definitions
  require_place_for "$id"
  local parameters=(--param "id=$id")
  if [ "$(type_of "$id")" = dataset ]; then
    require_unused_dataset "$id" "$is_forced" || refuse "$id was not deleted"
    parameters+=(--param force=T)
  fi
  if ! export_objects "$work/export" "$id"; then
    [ ! -f "$project/saved/$id.xml" ] || complain "if somebody else deleted it, restore brings it back; if it should stay gone, remove $project/definitions/$id.json and $project/saved/$id.*"
    refuse "without a complete export there is no way back, so $id was not deleted"
  fi
  folder="$project/deleted/$id"
  # What an earlier delete kept stays apart, or restore would mix the two.
  [ ! -e "$folder" ] || mv "$folder" "$folder.$(date +%Y%m%d%H%M%S)" || exit 1
  mkdir -p "$folder" && cp "$work/export"/*.xml "$folder/" && number_copies "$folder" $(objects_in "$folder") || exit 1
  if ! ask "$work/deleted.json" DELETE "${parameters[@]}" --data '{}'; then
    is_gone "$id" || refuse "NetSuite did not confirm that it deleted $id. If it is gone all the same, restore brings it back from $folder"
    echo "note: that answer got lost, but $id is gone"
  fi
  [ ! -f "$project/definitions/$id.json" ] || mv "$project/definitions/$id.json" "$folder/" || exit 1
  rm -f "$project/saved/$id.json" "$project/saved/$id.xml" "$project/saved/$id.number" "$project/.doubts/$id"
  echo "deleted $id; what NetSuite had is kept in $folder, and restore brings it back from there"
}

# Deploys the export itself, so everything is as it was, also what a definition has no words for.
command_restore() {
  [ $# -eq 2 ] || usage
  local id one holder="" status=0
  id="$(valid_id "$2")" || exit 1
  open_project "$1"
  [ -n "$(newest_copy "$id")" ] || refuse "there is no export of $id in $project/deleted or $project/saved to restore it from"
  index_definitions
  has_place_for "$id" || refuse "$project is for $workbook_id. To restore $id, init another folder and copy $(newest_copy "$id") to its deleted/$id"
  [ -z "$new_ids$changed_ids" ] || refuse "these definitions have edits that are not deployed: $(one_line "$new_ids $changed_ids"). Deploy them first, or move them out of $project/definitions"

  mkdir -p "$work/kept" "$work/built" && gather_copies "$id" || exit 1
  new_ids="$id"
  add_datasets_that_are_gone "$id" || refuse "nothing was restored"
  echo "restoring $(one_line "$new_ids") from the export in $(newest_copy "$id")"
  read_export "$work/kept" || refuse "nothing was restored"
  for one in $new_ids; do
    cp "$work/kept/$one.xml" "$work/built/" && cp "$work/kept/$one.answer.json" "$work/built/$one.json" || exit 1
  done
  for one in $(used_texts "$work/built" $new_ids); do [ ! -f "$work/kept/$one.xml" ] || cp "$work/kept/$one.xml" "$work/built/" || exit 1; done
  if [ "$(type_of "$id")" = dataset ]; then
    holder="$(new_holder_id)"
    build_holder "$holder" "$id" || refuse "nothing was restored"
  fi

  deploy_built "$holder" || exit 1
  echo "restored $(one_line "$new_ids")"
  : > "$work/previewed.list"
  check_saved "$id" || status=1
  echo "note: sharing with single roles and employees does not come back; share $(one_line "$new_ids") again in NetSuite if it had any (sharing with everyone does)"
  return "$status"
}

# --- definitions -------------------------------------------------------------------------------------------------

# Sets all_ids, new_ids, changed_ids (definitions NetSuite does not have, or has differently) and workbook_id.
index_definitions() {
  all_ids="" new_ids="" changed_ids="" workbook_id=""
  local copy file type id
  for copy in "$definitions"/*.json; do
    [ -e "$copy" ] || return 0
    file="$project/definitions/$(basename "$copy")"
    type="$(jq -r 'if type == "object" and (keys == ["workbook"] or keys == ["dataset"]) then keys[0] else "neither" end' "$copy" 2>/dev/null)" \
      || refuse "$file is not JSON: $(jq . "$copy" 2>&1 >/dev/null | head -1)"
    [ "$type" != neither ] || refuse "$file must hold either {\"workbook\": {…}} or {\"dataset\": {…}}"
    id="$(jq -r --arg type "$type" '.[$type].id // empty' "$copy")"
    valid_id "$id" > /dev/null || refuse "$file needs an id of its own, such as \"cust${type}_time_by_class\""
    [ "$(type_of "$id")" = "$type" ] || refuse "$file: $id is not the id of a $type"
    [ "$(basename "$file")" = "$id.json" ] || refuse "$file has the id $id, so name it $id.json"
    if [ "$type" = workbook ]; then
      [ -z "$workbook_id" ] || refuse "$project has two workbooks, $workbook_id and $id; use a folder for each"
      jq -e '.workbook.tabs | type == "array"' "$copy" > /dev/null || refuse "$file needs \"tabs\", a list of tables, pivots or charts"
      workbook_id="$id"
    fi
    all_ids="$all_ids $id"
    if [ ! -f "$project/saved/$id.json" ]; then new_ids="$new_ids $id"
    elif [ "$(jq -S -c . "$copy")" != "$(jq -S -c . "$project/saved/$id.json")" ]; then changed_ids="$changed_ids $id"
    fi
  done
}

require_place_for() { has_place_for "$1" || refuse "$project is for $workbook_id; use another folder for $1"; }
has_place_for() { [ "$(type_of "$1")" = dataset ] || [ -z "$workbook_id" ] || [ "$workbook_id" = "$1" ]; }

# Tabs refer to a column by its place in the dataset, so when one is gone or becomes another field, they have to be
# written in the same deploy. Then this adds the workbook to changed_ids and sets along to the dataset.
take_workbook_along() {
  local dataset book="$project/saved/$workbook_id.json"
  along=""
  [ -n "$workbook_id" ] && [ -f "$book" ] && ! is_listed "$workbook_id" "$changed_ids" || return 0
  for dataset in $(only_type dataset "$changed_ids"); do
    ! uses_lost_columns "$book" "$dataset" || { along="$dataset"; changed_ids="$changed_ids $workbook_id"; return 0; }
  done
}

uses_lost_columns() {
  jq -n -e --arg dataset "$2" --slurpfile book "$1" --slurpfile before "$project/saved/$2.json" --slurpfile after "$(definition_file "$2")" '
    def column: {alias, field, type};
    [$after[0].dataset.columns[] | column] as $columns
    | [$before[0].dataset.columns[] | column | select(. as $column | $columns | map(. == $column) | any | not) | .alias | ., "\($dataset).\(.)"] as $lost
    | [$book[0].workbook | .tabs, .links | .. | strings] | map(. as $text | $lost | index($text) != null) | any' > /dev/null
}

definition_file() { printf '%s/%s.json' "$definitions" "$1"; }

# tabs_of <workbook definition file>: index, name, id and results file of the tabs that have a definition. Names that
# would end up in the same file get a dot and the number of the tab, and the dot keeps them apart from all other names.
tabs_of() {
  jq -r 'def file_name: gsub("[^A-Za-z0-9_-]"; "_");
    [.workbook.tabs[] | (.name // "") | file_name | ascii_downcase] as $files
    | .workbook.tabs | to_entries[] | select(.value.type != "stored")
    | (.value.name // "tab \(.key + 1)") as $name | ($name | file_name) as $file
    | [.key, $name, (.value.id // ""), $file + (if ([$files[] | select(. == ($file | ascii_downcase))] | length) > 1 then ".\(.key + 1)" else "" end)]
    | @tsv' "$1"
}

# The saved tabs that the definition leaves out, so that a deploy takes them out of the workbook
removed_tabs() {
  is_listed "$workbook_id" "$changed_ids" || return 0
  jq -r --slurpfile saved "$project/saved/$workbook_id.json" '[.workbook.tabs[].id] as $ids
    | [$saved[0].workbook.tabs[] | select(.id as $id | $ids | index($id) | not) | "\"\(.name)\""] | join(", ")' "$(definition_file "$workbook_id")"
}

# tab_datasets <workbook definition file> <tab index>: the ids of the datasets a tab shows
tab_datasets() {
  jq -r --argjson index "$2" '.workbook as $book | $book.tabs[$index] as $tab | [$tab.dataset, ($book.links[]? | select(.id == $tab.link) | .datasets[])] | map(select(. != null)) | unique[]' "$1"
}

workbook_datasets() { jq -r '[.workbook.tabs[]?.dataset, .workbook.links[]?.datasets[]?] | map(select(. != null)) | unique[]' "$1"; }

# Datasets that are deployed without a workbook that uses them, which SuiteCloud refuses.
datasets_without_workbook() {
  local id used=""
  is_listed "$workbook_id" "$new_ids $changed_ids" && used="$(workbook_datasets "$(definition_file "$workbook_id")")"
  for id in $(only_type dataset "$new_ids $changed_ids"); do is_listed "$id" "$used" || printf '%s\n' "$id"; done
}

# --- previews ----------------------------------------------------------------------------------------------------

# Writes one line per preview to previews.tsv: the tab index or "dataset", the name to show and the results file.
list_previews() {
  local wanted id
  : > "$work/previews.tsv"; : > "$work/tabs.tsv"
  [ -z "$workbook_id" ] || tabs_of "$(definition_file "$workbook_id")" > "$work/tabs.tsv" || return 1
  if [ $# -eq 0 ]; then
    # A tab also shows that its dataset works, so a dataset runs on its own only where deploy asks for that.
    cut -f 1,2,4 "$work/tabs.tsv" > "$work/previews.tsv"
    for id in $(if [ -n "$workbook_id" ]; then datasets_without_workbook; else echo "$all_ids"; fi); do printf 'dataset\t%s\t%s\n' "$id" "$id" >> "$work/previews.tsv"; done
  fi
  for wanted in "$@"; do
    if is_listed "$wanted" "$all_ids" && [ "$(type_of "$wanted")" = dataset ]; then printf 'dataset\t%s\t%s\n' "$wanted" "$wanted" >> "$work/previews.tsv"; continue; fi
    awk -F '\t' -v OFS='\t' -v wanted="$wanted" '$2 == wanted || $3 == wanted { print $1, $2, $4 }' "$work/tabs.tsv" > "$work/found.tsv"
    [ -s "$work/found.tsv" ] || { complain "there is no tab or dataset \"$wanted\" in the definitions (tabs: $(cut -f 2 "$work/tabs.tsv" | paste -s -d ',' -); datasets:$(one_line " $(only_type dataset "$all_ids")"))"; return 1; }
    cat "$work/found.tsv" >> "$work/previews.tsv"
  done
  [ -s "$work/previews.tsv" ] || { complain "the workbook has no tab that can be previewed"; return 1; }
}

preview_one() {
  local number="$1" key name file body answer
  IFS=$'\t' read -r key name file < <(sed -n "${number}p" "$work/previews.tsv")
  body="$work/preview_$number.body.json" answer="$work/preview_$number.json"
  if [ "$key" = dataset ]; then
    jq '{run: true, dataset: .dataset}' "$(definition_file "$name")" > "$body" || return 1
  else
    local workbook dataset saved_datasets=""; workbook="$(definition_file "$workbook_id")"
    for dataset in $(tab_datasets "$workbook" "$key"); do
      if is_listed "$dataset" "$new_ids $changed_ids"; then jq .dataset "$(definition_file "$dataset")"
      elif [ -f "$project/saved/$dataset.xml" ]; then jq -Rs . "$project/saved/$dataset.xml"; saved_datasets="$saved_datasets $dataset"
      fi
    done > "$body.datasets"
    translations_of "$project/saved" $saved_datasets > "$body.translations" || return 1
    jq -n --slurpfile book "$workbook" --argjson index "$key" --slurpfile datasets "$body.datasets" --slurpfile translations "$body.translations" \
      '{run: true, workbook: ($book[0].workbook | .tabs = [.tabs[$index]]), datasets: $datasets, translations: $translations[0]}' > "$body" || return 1
  fi
  if ! ask "$answer" POST --data "@$body" 2> "$work/preview_$number.problem"; then
    # Only this tab was sent, so NetSuite calls it the first one.
    printf '%s: FAILED: %s\n' "$name" "$(sed -e 's/^workbook: //' -e "s/workbook\.tabs\[0\]/workbook.tabs[$key]/g" "$work/preview_$number.problem")" > "$work/preview_$number.txt"
    return 1
  fi
  cp "$answer" "$project/results/$file.json" || return 1
  { printf '%s: ' "$name"; summary_of "$answer"; } > "$work/preview_$number.txt"
  mkdir -p "$project/results/.previewed" && preview_key "$key" "$name" "$definitions" > "$project/results/.previewed/$file"
}

summary_of() {
  size_of "$1"
  jq -r '(.notes[]? | "  note: \(.)"), (.items[:2][] | "  \(tojson | if length > 300 then .[:300] + "…" else . end)")' "$1"
}

# The items of pivots and charts are not rows but the cells where a row and a column meet.
size_of() { jq -r '"\(.totalRecords) \(if .measures then "cell(s) with the totals" else "row(s)" end)\(if .isTotalCapped then " or more" else "" end)"' "$1"; }

# preview_key <tab index or "dataset"> <dataset id> <folder with definitions>: a hash of everything a preview depends on,
# so that a preview counts until its tab, link or dataset changes
preview_key() {
  local key="$1" name="$2" folder="$3" dataset
  { if [ "$key" = dataset ]; then jq -S -c .dataset "$folder/$name.json"
    else
      jq -S -c --argjson index "$key" '.workbook as $book | $book.tabs[$index] as $tab | {tab: $tab, links: [$book.links[]? | select(.id == $tab.link)]}' "$folder/$workbook_id.json"
      for dataset in $(tab_datasets "$folder/$workbook_id.json" "$key"); do [ ! -f "$folder/$dataset.json" ] || jq -S -c .dataset "$folder/$dataset.json"; done
    fi; } | shasum -a 256 | cut -d ' ' -f 1
}

# Previews are how a wrong field, a filter that finds nothing or a missing join shows up before it is saved. Sets
# unpreviewed to the tabs and datasets that are new or changed, or show a changed dataset, and never ran as they are now;
# the results files of those that did are listed in previewed.list, to compare them with what was saved.
check_previews() {
  local index name file key saved_keys="" id
  unpreviewed=""
  : > "$work/previewed.list"
  if [ -n "$workbook_id" ]; then
    if [ -f "$project/saved/$workbook_id.json" ]; then
      for index in $(jq -r '.workbook.tabs | keys[]' "$project/saved/$workbook_id.json"); do saved_keys="$saved_keys $(preview_key "$index" "" "$project/saved")"; done
    fi
    while IFS=$'\t' read -r index name file; do
      key="$(preview_key "$index" "$name" "$definitions")"
      is_listed "$key" "$saved_keys" || note_preview "$key" "$file" "\"$name\""
    done < <(tabs_of "$(definition_file "$workbook_id")" | cut -f 1,2,4)
  fi
  for id in $(datasets_without_workbook); do note_preview "$(preview_key dataset "$id" "$definitions")" "$id" "$id"; done
}

note_preview() {
  if [ "$(cat "$project/results/.previewed/$2" 2>/dev/null)" = "$1" ]; then printf '%s\n' "$2" >> "$work/previewed.list"
  else unpreviewed="$unpreviewed${unpreviewed:+, }$3"
  fi
}

# --- building ----------------------------------------------------------------------------------------------------

build_dataset() {
  local id="$1" body="$work/built/$1.body.json"
  current_and_translations "$id" "$work/built/$id" || return 1
  jq -n --slurpfile definition "$(definition_file "$id")" --slurpfile current "$work/built/$id.current" --slurpfile translations "$work/built/$id.translations" --argjson options "$build_options" \
    --arg workbook "$(only_listed "$workbook_id" "$new_ids $changed_ids")" \
    '{build: ({dataset: $definition[0].dataset, translations: $translations[0], deployedWith: [$workbook | select(. != "")]} + $options + $current[0])}' > "$body" || return 1
  build "$id" "$body"
}

build_workbook() {
  local id="$1" body="$work/built/$1.body.json" dataset datasets
  datasets="$(workbook_datasets "$(definition_file "$id")")"
  current_and_translations "$id" "$work/built/$id" $datasets || return 1
  : > "$work/built/before.list"
  for dataset in $datasets; do
    if [ -f "$work/built/$dataset.xml" ]; then
      jq -Rs . "$work/built/$dataset.xml"
      [ ! -f "$project/saved/$dataset.xml" ] || jq -Rs . "$project/saved/$dataset.xml" >> "$work/built/before.list"
    elif [ -f "$project/saved/$dataset.xml" ]; then jq -Rs . "$project/saved/$dataset.xml"
    fi
  done > "$work/built/datasets.list"
  jq -n --slurpfile definition "$(definition_file "$id")" --slurpfile current "$work/built/$id.current" --slurpfile translations "$work/built/$id.translations" --argjson options "$build_options" \
    --slurpfile datasets "$work/built/datasets.list" --slurpfile before "$work/built/before.list" \
    '{build: ({workbook: $definition[0].workbook, translations: $translations[0], datasets: $datasets, currentDatasets: $before} + $options + $current[0])}' > "$body" || return 1
  build "$id" "$body"
}

# A workbook with one table per dataset, only there because SuiteCloud saves no dataset without a workbook on it.
new_holder_id() { date '+custworkbook_zz_holds_dataset_%Y%m%d%H%M%S'; }

build_holder() {
  local holder="$1" dataset body="$work/built/$1.body.json"
  : > "$work/built/holder.list"; : > "$work/built/holder.xml"
  for dataset in $2; do
    jq -Rs . "$work/built/$dataset.xml" >> "$work/built/holder.xml"
    jq -c '.dataset | {type: "table", name: .id, dataset: .id, columns: [{column: .columns[0].alias}]}' "$work/built/$dataset.json" >> "$work/built/holder.list"
  done
  jq -n --arg id "$holder" --slurpfile tabs "$work/built/holder.list" --slurpfile datasets "$work/built/holder.xml" \
    '{build: {workbook: {id: $id, name: "Temporary, saves a dataset", tabs: $tabs}, datasets: $datasets}}' > "$body" || return 1
  build "$holder" "$body"
}

build() {
  local id="$1" body="$2" answer="$work/built/$1.json"
  if ! ask "$answer" POST --data "@$body" 2> "$work/built/$id.problem"; then
    complain "$id: $(sed 's/^workbook: //' "$work/built/$id.problem")"
    ! grep -q ' already exists' "$work/built/$id.problem" || complain "to change what is there, move your definition out of $project/definitions, pull $id, and make the edits in what that brings"
    return 1
  fi
  jq -j .xml "$answer" > "$work/built/$id.xml" || return 1
  jq -r --arg id "$id" '(.dropped[]? | "\($id): dropped: \(.)"), (.notes[]? | "\($id): \(.)")' "$answer"
}

# current_and_translations <id> <output prefix> [<dataset id> …]: the saved XML as {"current": …}, or {} for a new one,
# and the translated texts that it and the datasets use
current_and_translations() {
  local id="$1" output="$2"; shift 2
  if [ -f "$project/saved/$id.xml" ]; then jq -Rs '{current: .}' "$project/saved/$id.xml"; else echo '{}'; fi > "$output.current" || return 1
  translations_of "$project/saved" "$id" "$@" > "$output.translations"
}

# translations_of <folder> [<id> …]: the translated texts that these objects use, as a JSON array of XML texts
translations_of() {
  local folder="$1" text; shift
  for text in $(used_texts "$folder" "$@"); do [ ! -f "$folder/$text.xml" ] || jq -Rs . "$folder/$text.xml"; done | jq -s .
}

# used_datasets and used_texts <folder> [<id> …]: what the XML of these objects refers to
used_datasets() { names_in 'scriptid=custdataset[a-z0-9_]*' "$@"; }
used_texts() { names_in 'custcollectiontranslations_[a-z0-9_]+' "$@"; }
names_in() {
  local pattern="$1" folder="$2" id; shift 2
  for id in "$@"; do [ ! -f "$folder/$id.xml" ] || grep -ohE "$pattern" "$folder/$id.xml"; done | sed 's/^scriptid=//' | sort -u
}

# --- exports -------------------------------------------------------------------------------------------------------

# export_objects <folder> <id> …: these objects, the datasets that workbooks use, and the translated texts of them all.
# Returns 1 when one of the objects or a text is missing, and 2 when SuiteCloud did not work at all.
export_objects() {
  local folder="$1" datasets wanted asked="" part status=0; shift
  rm -rf "$folder"; mkdir -p "$folder" || return 1
  # What the last export had is most likely what this one needs, and one call is quicker than three.
  datasets="$(used_datasets "$project/saved" "$@")"
  wanted="$* $datasets $(used_texts "$project/saved" "$@" $datasets)"
  while [ -n "$(one_line "$wanted")" ]; do
    import_objects "$folder" $wanted || { complain "SuiteCloud did not export anything: $(problem_in "$folder/import.txt")"; return 2; }
    asked="$asked $wanted" wanted=""
    for part in $(used_datasets "$folder" $asked) $(used_texts "$folder" $asked); do is_listed "$part" "$asked" || wanted="$wanted $part"; done
  done
  for part in "$@" $(used_datasets "$folder" "$@") $(used_texts "$folder" $asked); do
    [ ! -s "$folder/$part.xml" ] || continue
    if [ "$(type_of "$part")" = dataset ] && ! is_listed "$part" "$*"; then
      complain "note: SuiteCloud does not export $part, so it can be used but not changed: $(why_not_exported "$part" "$folder")"
    else
      complain "SuiteCloud did not export $part: $(why_not_exported "$part" "$folder")"; status=1
    fi
  done
  return "$status"
}

# import_objects <folder> <id> …: one call for all types. An object that is not there is no error to suitecloud, so
# callers look for the files. Fails when suitecloud did not work at all.
import_objects() {
  local folder="$1"; shift
  write_deploy_xml
  rm -rf "$project/Objects"; mkdir -p "$project/Objects" || return 1
  run_suitecloud "$work/import.txt" object:import --type ALL --scriptid "$@" --destinationfolder /Objects --excludefiles
  cat "$work/import.txt" >> "$folder/import.txt"
  find "$project/Objects" -name '*.xml' -exec mv {} "$folder/" \;
  grep -qE '^(The following objects have (not )?been imported|No objects imported)' "$work/import.txt"
}

why_not_exported() {
  local reason; reason="$(export_problem "$1" "$2")"
  printf '%s' "${reason:-it is not in the account, or it belongs to a SuiteApp}"
}

# export_problem <id> <folder>: what kept SuiteCloud from exporting the object, or nothing when it is just not there
export_problem() { sed -nE "s/^.*:$1 failed: (.*)$/\1/p" "$2/import.txt" | head -1; }

problem_in() { grep -vE '^[[:space:]]*(- .*)?$|^The imported objects will overwrite|^The following objects have (not )?been imported|^No objects imported' "$1" | head -20; }

# What someone changed in the UI since the pull would otherwise be overwritten without a word. Prints the changes and
# returns 2 when there are any, or 1 when it cannot tell.
find_changes_in_netsuite() {
  local id different="" status=0
  export_objects "$work/now" $changed_ids || return 1
  for id in $changed_ids; do is_same_export "$work/now" "$id" || different="$different $id"; done
  [ -n "$different" ] || return 0
  read_export "$work/now" "$project/saved" || return 1
  for id in $different; do
    jq -r '.differences[]? | "  \(.)"' "$work/now/$id.answer.json" | sed -e 's/: sent /: pulled /' -e 's/, NetSuite has /, now /' > "$work/now/$id.changes"
    if [ ! -s "$work/now/$id.changes" ]; then
      ! has_same_parts "$work/now" "$id" || continue
      echo "  something that the definition does not say" > "$work/now/$id.changes"
    fi
    status=2
    complain "$id was changed in NetSuite after it was pulled:"
    cat "$work/now/$id.changes"
  done
  return "$status"
}

# is_same_export <folder> <id>: every export lists the dependencies in another order
is_same_export() {
  [ "$(grep -v '<dependency>' "$1/$2.xml")" = "$(grep -v '<dependency>' "$project/saved/$2.xml")" ] && has_same_texts "$1" "$2"
}

# has_same_parts <folder> <id>: some exports also have the parts of an expression in another order, which means nothing.
# Only the RESTlet can tell that from two columns or operands that changed places, so it has to be asked as well.
has_same_parts() { [ "$(parts_of "$1/$2.xml")" = "$(parts_of "$project/saved/$2.xml")" ] && has_same_texts "$1" "$2"; }

# Every tag on a line of its own; a tab is one long line of escaped XML.
parts_of() { grep -v '<dependency>' "$1" | sed 's/^ *//' | awk '{ gsub(/&lt;/, "\n<"); gsub(/&gt;/, ">"); gsub(/></, ">\n<"); print }' | LC_ALL=C sort; }

has_same_texts() {
  local text
  for text in $(used_texts "$project/saved" "$2"); do cmp -s "$1/$text.xml" "$project/saved/$text.xml" || return 1; done
}

keep_overwritten() {
  local folder id; folder="$project/overwritten/$(date +%Y%m%d%H%M%S)"
  mkdir -p "$folder" && cp "$work/now"/*.xml "$folder/" || refuse "nothing was deployed: cannot write to $folder"
  for id in $changed_ids; do [ ! -f "$work/now/$id.json" ] || cp "$work/now/$id.json" "$folder/"; done
  echo "what NetSuite had before is kept in $folder; to go back to it, copy its .json files to $project/definitions and deploy them"
}

# --- deploys -------------------------------------------------------------------------------------------------------

# deploy_built <holder>: creates new_ids and changes changed_ids from the XML in $work/built. Afterwards $pending is only
# there when check_saved still has to look at what was saved.
deploy_built() {
  local status=0
  stage_objects && check_dry_run "$1" && begin_deploy "$1" || { write_deploy_xml; return 1; }
  run_suitecloud "$pending/answer.txt" project:deploy
  write_deploy_xml
  if ! has_succeeded "$pending"; then
    report_failure "$pending/answer.txt"
    complain "SuiteCloud did not report success, so this looks at what NetSuite has now"
    keep_what_was_saved || { complain "that did not work either, so some of it may be saved; the next command in $project looks again"; return 1; }
    if [ -z "$unchanged_ids$unread_ids" ]; then echo "NetSuite has everything as it was sent; only its answer got lost"
    else tell_what_was_saved; complain "the deploy failed"; forget_deploy; status=1
    fi
  fi
  [ -z "$1" ] || delete_holder "$1"
  return "$status"
}

# Until somebody looked at what NetSuite saved, .deploying says what was sent. Without that, objects that a stopped
# deploy created would count as new, and could be neither deployed nor pulled.
begin_deploy() {
  local id next="$work/deploying"
  mkdir -p "$next/definitions" && printf '%s\n' "$1" > "$next/holder" && printf '%s\n' "$new_ids" > "$next/new" && printf '%s\n' "$changed_ids" > "$next/changed" && date +%s > "$next/started" || return 1
  for id in $new_ids $changed_ids; do cp "$work/built/$id.xml" "$work/built/$id.json" "$next/" || return 1; done
  find "$originals" -name '*.json' -exec cp {} "$next/definitions/" \;
  rm -rf "$pending"; mv "$next" "$pending"
}

finish_last_deploy() {
  local holder left
  [ -d "$pending" ] || return 0
  new_ids="$(cat "$pending/new")" changed_ids="$(cat "$pending/changed")" holder="$(cat "$pending/holder")"
  echo "note: the last deploy here was stopped before it saw what NetSuite saved of $(one_line "$new_ids $changed_ids"), so that comes first"
  if [ ! -f "$pending/answer.txt" ]; then
    left=$(($(cat "$pending/started") + longest_deploy - $(date +%s)))
    [ "$left" -le 0 ] || { echo "waiting $left seconds, because NetSuite may still be at work on it"; sleep "$left"; }
  elif ! has_succeeded "$pending"; then report_failure "$pending/answer.txt"
  fi
  keep_what_was_saved || refuse "what NetSuite saved could not be looked at; try again"
  tell_what_was_saved
  [ -z "$holder" ] || delete_holder "$holder"
  forget_deploy
}

# In one step, so that no half of it is left when this is stopped here.
forget_deploy() { mv "$pending" "$work/deployed"; }

has_succeeded() { grep -q '^Status: SUCCESS' "$1/answer.txt"; }

stage_objects() {
  local text staged
  rm -rf "$project/Objects"; mkdir -p "$project/Objects" || return 1
  cp "$work/built"/cust*.xml "$project/Objects/" || return 1
  staged="$(objects_in "$project/Objects")"
  for text in $(used_texts "$project/Objects" $staged); do
    [ -f "$project/Objects/$text.xml" ] || cp "$project/saved/$text.xml" "$project/Objects/" 2>/dev/null || { complain "the translated texts $text are missing from $project/saved; pull again"; return 1; }
  done
  used_datasets "$project/Objects" $staged | while read -r dataset; do [ -f "$project/Objects/$dataset.xml" ] || printf '%s\n' "$dataset"; done > "$work/dependencies.list"
  write_manifest "$work/dependencies.list"
  write_deploy_xml all
}

# check_dry_run <holder>: the deploy may only create and change what the definitions say
check_dry_run() {
  local id
  run_suitecloud "$work/dryrun.txt" project:deploy --dryrun
  grep -q '^Status: SUCCESS' "$work/dryrun.txt" || { report_failure "$work/dryrun.txt"; complain "the dry run failed; nothing was deployed"; return 1; }
  { for id in $new_ids $1; do printf 'CREATION %s\n' "$id"; done; for id in $changed_ids; do printf 'UPDATE %s\n' "$id"; done; } | sort > "$work/planned.txt"
  sed -nE 's/^.*CUSTOM_OBJECT_(CREATION|UPDATE) --- (cust(workbook|dataset)[a-z0-9_]*) .*$/\1 \2/p' "$work/dryrun.txt" | sort > "$work/listed.txt"
  cmp -s "$work/planned.txt" "$work/listed.txt" || { complain "the dry run would do [$(paste -s -d ',' "$work/listed.txt")], but [$(paste -s -d ',' "$work/planned.txt")] was expected; nothing was deployed"; return 1; }
}

# keep_what_was_saved: looks at what NetSuite has of new_ids and changed_ids, and takes that over. Sets saved_ids to what
# is as it was sent, other_ids to what is something else, unchanged_ids to what is as it was before, and unread_ids to
# what is not there or cannot be exported. Fails when it cannot look.
keep_what_was_saved() {
  local id found="$work/found"
  saved_ids="" other_ids="" unchanged_ids="" unread_ids=""
  export_objects "$found" $new_ids $changed_ids 2> "$work/found.problems"
  [ $? -ne 2 ] && read_export "$found" "$pending" 2>> "$work/found.problems" || { cat "$work/found.problems" >&2; return 1; }
  grep '^workbook: note: ' "$work/found.problems" >&2
  for id in $new_ids $changed_ids; do
    if ! has_all_parts "$found" "$id"; then unread_ids="$unread_ids $id"
    elif has_no_differences "$found/$id.answer.json"; then saved_ids="$saved_ids $id"
    elif is_listed "$id" "$changed_ids" && is_same_export "$found" "$id"; then unchanged_ids="$unchanged_ids $id"
    else
      other_ids="$other_ids $id"
      jq --arg type "$(type_of "$id")" '{($type): .[$type]}' "$pending/$id.json" > "$project/results/$id.sent.json"
      complain "NetSuite did not save $id as it was sent (which is kept in $project/results/$id.sent.json):"
      show_differences "$id"
    fi
  done
  keep_objects "$found" "$pending/definitions" $(for id in $(objects_in "$found"); do is_listed "$id" "$unchanged_ids $unread_ids" || echo "$id"; done) \
    || { complain "could not write to $project"; return 1; }
}

tell_what_was_saved() {
  local id problem
  for id in $saved_ids; do echo "$id is in NetSuite as it was sent: $(jq -r .url "$pending/$id.json")"; done
  for id in $unchanged_ids; do complain "$id is what it was before; your definition is untouched"; done
  for id in $unread_ids; do
    problem="$(export_problem "$id" "$work/found")"
    if [ -z "$problem" ] && [ ! -s "$work/found/$id.xml" ]; then complain "$id is not in NetSuite; your definition is untouched"
    else complain "what NetSuite has of $id could not be read back: $(why_not_exported "$id" "$work/found")"
    fi
  done
}

has_all_parts() {
  local part
  for part in "$2" $(used_texts "$1" "$2"); do [ -s "$1/$part.xml" ] || return 1; done
}

show_differences() { jq -r '.differences[] | "  \(.)"' "$work/found/$1.answer.json" >&2; }

delete_holder() {
  ask "$work/holder_deleted.json" DELETE --param "id=$1" --data '{}' 2> "$work/holder.problem" && return
  # After a deploy that failed it was never there.
  grep -q 'there is no workbook' "$work/holder.problem" || complain "delete the temporary workbook $1 if NetSuite has it: $(sed 's/^workbook: //' "$work/holder.problem"). It was only there to save a dataset, and keeps that from being deleted"
}

report_failure() { grep -vE '^[[:space:]]*(✔.*)?$' "$1" | head -40 >&2; }

# check_saved <id> …: each workbook, and each dataset without one. SuiteCloud reports success even when NetSuite ignored
# a definition, so only a new export tells what was saved.
check_saved() {
  local id status=0
  for id in "$@"; do echo "open it: $(jq -r .url "$work/built/$id.json")"; done
  keep_what_was_saved || { complain "it is deployed, but what NetSuite saved could not be looked at; the next command in $project tries again"; return 1; }
  [ -z "$other_ids$unchanged_ids$unread_ids" ] || status=1
  for id in $unchanged_ids; do
    complain "SuiteCloud reported success, but $id is what it was before. NetSuite does that when it finds something wrong in a definition. Yours is untouched:"
    show_differences "$id"
  done
  for id in $unread_ids; do complain "$id is deployed, but what NetSuite saved of it could not be read back: $(why_not_exported "$id" "$work/found"). The next command in $project tries again"; done
  [ -n "$unread_ids" ] || forget_deploy
  for id in "$@"; do ! is_listed "$id" "$saved_ids $other_ids" || run_saved "$id"; done
  # A workbook that stayed as it was still shows other numbers when its dataset changed.
  is_listed "$workbook_id" "$*" || ! shows_changed_dataset || run_saved "$workbook_id"
  return "$status"
}

has_no_differences() { jq -e '(.differences // []) == []' "$1" > /dev/null; }

shows_changed_dataset() {
  local dataset
  [ -n "$workbook_id" ] || return 1
  for dataset in $(workbook_datasets "$(definition_file "$workbook_id")"); do ! is_listed "$dataset" "$changed_ids" || return 0; done
  return 1
}

# Some workbooks open in NetSuite but not in scripts, so what cannot be run here is only worth a remark.
run_saved() {
  local problem number
  saved_id="$1"
  if ! problem="$(ask "$work/saved.json" GET --param "id=$saved_id" 2>&1)"; then echo "not run after saving: ${problem#workbook: }"; return; fi
  if [ "$(type_of "$saved_id")" = dataset ]; then
    if problem="$(ask "$work/saved_run.json" GET --param "id=$saved_id" --param run=T 2>&1)"; then echo "saved dataset: $(size_of "$work/saved_run.json")$(difference_to_preview "$work/saved_run.json" "$saved_id")"; else echo "not run after saving: ${problem#workbook: }"; fi
    return
  fi
  tabs_of "$project/saved/$saved_id.json" | cut -f 2-4 > "$work/saved_tabs.tsv"
  in_parallel run_saved_tab $(line_numbers "$work/saved_tabs.tsv")
  for number in $(line_numbers "$work/saved_tabs.tsv"); do cat "$work/saved_tab_$number.txt" 2>/dev/null; done
  # The UI can show more than scripts can run, and for those tabs the reason is usually the same.
  for number in $(line_numbers "$work/saved_tabs.tsv"); do cat "$work/saved_tab_$number.reason" 2>/dev/null; done | awk -F'\t' '{ tabs[$2] = tabs[$2] (tabs[$2] == "" ? "" : ", ") "\"" $1 "\"" } END { for (reason in tabs) print "not run after saving: " tabs[reason] ": " reason }'
}

run_saved_tab() {
  local name tab file answer="$work/saved_tab_$1.json" problem
  IFS=$'\t' read -r name tab file < <(sed -n "${1}p" "$work/saved_tabs.tsv")
  if ! problem="$(ask "$answer" GET --param "id=$saved_id" --param run=T --param "tab=$tab" 2>&1)"; then printf '%s\t%s\n' "$name" "$(printf '%s' "${problem#workbook: }" | tr '\n\t' '  ')" > "$work/saved_tab_$1.reason"; return 0; fi
  printf 'saved tab "%s": %s%s\n' "$name" "$(size_of "$answer")" "$(difference_to_preview "$answer" "$file")" > "$work/saved_tab_$1.txt"
}

# A limit that NetSuite reads differently once it is saved only shows in what the saved tab returns.
difference_to_preview() {
  local answer="$1" preview="$project/results/$2.json"
  grep -qxF -- "$2" "$work/previewed.list" || return 0
  if [ "$(size_of "$answer")" != "$(size_of "$preview")" ]; then echo ", but the preview had $(size_of "$preview")"
  elif ! have_same_numbers "$answer" "$preview"; then echo ", but with other numbers than the preview"
  fi
}

# Only the first page is here, so longer results are not compared.
have_same_numbers() {
  jq -n -e --slurpfile one "$1" --slurpfile other "$2" '
    def numbers_in: [.items[] | (.values // .) | .. | numbers];
    ($one[0] | numbers_in) as $one_numbers | ($other[0] | numbers_in) as $other_numbers
    | ($one[0].totalPages // 1) > 1
      or (($one_numbers | length) == ($other_numbers | length) and ((($one_numbers | add // 0) - ($other_numbers | add // 0)) | fabs) < 0.005)' > /dev/null
}

# --- reading exports -----------------------------------------------------------------------------------------------

# read_export <folder> [<folder with definitions to compare>]: writes a definition <id>.json next to every exported XML
read_export() {
  export_folder="$1" expected_folder="${2:-}"
  in_parallel read_one $(objects_in "$export_folder")
}

read_one() {
  local id="$1" type file datasets=""; type="$(type_of "$id")"
  local prefix="$export_folder/$id"
  [ "$type" = dataset ] || datasets="$(only_type dataset "$(objects_in "$export_folder")")"
  for file in $datasets; do jq -Rs . "$export_folder/$file.xml"; done | jq -s 'if . == [] then {} else {datasets: .} end' > "$prefix.extra"
  echo '{}' > "$prefix.expected"
  [ -z "$expected_folder" ] || [ ! -f "$expected_folder/$id.json" ] || jq --arg type "$type" '{expected: .[$type]}' "$expected_folder/$id.json" > "$prefix.expected"
  translations_of "$export_folder" "$id" $datasets > "$prefix.translations"
  jq -n --rawfile xml "$prefix.xml" --slurpfile translations "$prefix.translations" --slurpfile extra "$prefix.extra" --slurpfile expected "$prefix.expected" \
    '{read: ({xml: $xml, translations: $translations[0]} + $extra[0] + $expected[0])}' > "$prefix.body.json" || return 1
  ask "$prefix.answer.json" POST --data "@$prefix.body.json" || return 1
  jq --arg type "$type" '{($type): .[$type]}' "$prefix.answer.json" > "$prefix.json"
}

objects_in() { (cd "$1" && ls) | sed -nE 's/^(cust(workbook|dataset)[a-z0-9_]*)\.xml$/\1/p'; }

# keep_objects <folder> <folder with the definitions of before> <id> …: an export becomes the saved state, and also the
# definition to edit unless somebody edited that in the meantime.
keep_objects() {
  local folder="$1" before="$2" id text file is_edited; shift 2
  for id in "$@"; do
    file="$project/definitions/$id.json" is_edited=0
    [ ! -f "$file" ] || cmp -s "$file" "$before/$id.json" || cmp -s "$file" "$project/saved/$id.json" || is_edited=1
    for text in $(used_texts "$folder" "$id"); do [ ! -f "$folder/$text.xml" ] || cp "$folder/$text.xml" "$project/saved/" || return 1; done
    cp "$folder/$id.xml" "$folder/$id.json" "$project/saved/" || return 1
    if [ "$is_edited" -eq 1 ]; then echo "note: $file was edited in the meantime, so it stays as it is"; else cp "$folder/$id.json" "$file" || return 1; fi
  done
  number_copies "$project/saved" "$@"
}

# number_copies <folder> <id> …: numbers these exports, because the times of files change when somebody copies the project
number_copies() {
  local folder="$1" id number; shift
  number=$(($(cat "$project/.exports" 2>/dev/null || echo 0) + 1))
  echo "$number" > "$project/.exports" || return 1
  for id in "$@"; do echo "$number" > "$folder/$id.number" || return 1; done
}

describe_pull() {
  local id="$1" file
  for file in "$work/export"/*.answer.json; do
    jq -r '(.workbook // empty | "\(.id) \"\(.name)\": \(.tabs | map("\(.type) \"\(.name)\"") | join(", "))"),
      (.dataset // empty | "\(.id) \"\(.name)\" on \(.type): \(.columns | length) column(s)"),
      (.losses[]? | "  not in the definition: \(.)")' "$file"
  done
  echo "open it: $(jq -r .url "$work/export/$id.answer.json")"
  echo "pulled $id; edit the files in $project/definitions, then preview and deploy"
}

# --- delete and restore ----------------------------------------------------------------------------------------------

# Deleting a dataset that a workbook uses breaks the workbook for good, and scripts cannot look into every workbook.
require_unused_dataset() {
  local id="$1" is_forced="$2" unchecked other doubts="$work/doubts.txt" named="$project/.doubts/$1"
  ask "$work/usage.json" GET --param "id=$id" --param usedBy=T || return 1
  jq -e '.usedBy == []' "$work/usage.json" > /dev/null || { complain "$id is used by $(jq -r '.usedBy | map("\(.name) (\(.id))") | join(", ")' "$work/usage.json"); delete or change those first"; return 1; }
  jq -r '.hidden // empty' "$work/usage.json" > "$doubts"
  unchecked="$(jq -r '.unchecked[].id' "$work/usage.json")"
  if [ -n "$unchecked" ]; then
    mkdir -p "$work/unchecked" && import_objects "$work/unchecked" $unchecked || { complain "SuiteCloud could not look into the other workbooks: $(problem_in "$work/unchecked/import.txt")"; return 1; }
    for other in $unchecked; do
      if [ ! -s "$work/unchecked/$other.xml" ]; then jq -r --arg id "$other" '.unchecked[] | select(.id == $id) | "neither scripts nor SuiteCloud can read \(.name) (\(.id))"' "$work/usage.json" >> "$doubts"
      elif is_listed "$id" "$(used_datasets "$work/unchecked" "$other")"; then complain "$id is used by $other; delete or change that first"; return 1
      fi
    done
  fi
  [ -s "$doubts" ] || return 0
  # Somebody has to have read a doubt before --force can wave it through.
  if [ "$is_forced" -eq 1 ] && [ -f "$named" ] && ! grep -qvxFf "$named" "$doubts"; then sed 's/^/note: deleted although /' "$doubts"; return 0; fi
  mkdir -p "$project/.doubts" && cp "$doubts" "$named" || return 1
  complain "some workbook may still use $id, and deleting it would break that one for good:"
  sed 's/^/  /' "$doubts" >&2
  complain "look at the datasets of those workbooks in NetSuite, or ask an Administrator to. If none of them uses $id, run delete again with --force"
  return 1
}

# is_gone <id>: whether NetSuite says that there is no such object, and not just nothing or something else
is_gone() { ! ask "$work/gone.json" GET --param "id=$1" 2> "$work/gone.problem" && grep -q 'there is no ' "$work/gone.problem"; }

# newest_copy <id>: the folder that has the latest of the exports that pull, deploy and delete kept
newest_copy() {
  local folder number highest=-1 newest=""
  for folder in "$project/saved" "$project"/deleted/*; do
    [ -f "$folder/$1.xml" ] || continue
    number="$(cat "$folder/$1.number" 2>/dev/null || echo 0)"
    [ "$number" -le "$highest" ] || { highest="$number"; newest="$folder"; }
  done
  printf '%s' "$newest"
}

# gather_copies <id> …: the newest copies of these objects, of the datasets they use, and of the texts of them all, in $work/kept
gather_copies() {
  local id text folder
  for id in "$@"; do
    folder="$(newest_copy "$id")"
    [ -n "$folder" ] && [ ! -f "$work/kept/$id.xml" ] || continue
    for text in $(used_texts "$folder" "$id"); do [ ! -f "$folder/$text.xml" ] || cp "$folder/$text.xml" "$work/kept/" || return 1; done
    cp "$folder/$id.xml" "$work/kept/" && gather_copies $(used_datasets "$work/kept" "$id") || return 1
  done
}

# add_datasets_that_are_gone <id>: adds the datasets that were deleted as well to new_ids. The others may have changed
# since, so their exports of now replace the copies. Fails when the object itself is still there, or nobody knows.
add_datasets_that_are_gone() {
  local part text datasets problem
  datasets="$(for part in $(used_datasets "$work/kept" "$1"); do [ ! -f "$work/kept/$part.xml" ] || printf '%s\n' "$part"; done)"
  export_objects "$work/now" "$1" $datasets 2> "$work/now.problems"
  [ $? -ne 2 ] || { cat "$work/now.problems" >&2; return 1; }
  [ ! -s "$work/now/$1.xml" ] || { complain "$1 is still in NetSuite, and restore only brings back what is gone. To undo a change, put the old values into its definition and deploy that"; return 1; }
  for part in "$1" $datasets; do
    problem="$(export_problem "$part" "$work/now")"
    if [ -s "$work/now/$part.xml" ]; then
      for text in "$part" $(used_texts "$work/now" "$part"); do [ ! -s "$work/now/$text.xml" ] || cp "$work/now/$text.xml" "$work/kept/" || return 1; done
    elif [ -n "$problem" ]; then complain "$part may still be in NetSuite, but SuiteCloud cannot export it: $problem"; return 1
    else is_listed "$part" "$new_ids" || new_ids="$new_ids $part"
    fi
  done
}

# --- project -------------------------------------------------------------------------------------------------------

open_project() {
  is_own_project "$1" || refuse "$1 is not a project made by 'workbook.sh init'"
  project="$(cd "$1" && pwd)" || exit 1
  hold_project
  account="$(cat "$project/account")"
  work="$project/.work" originals="$project/.work/originals" definitions="$project/.work/definitions" pending="$project/.deploying"
  rm -rf "$work"; mkdir -p "$originals" "$definitions" "$project/definitions" "$project/saved" "$project/results" || exit 1
  write_deploy_xml
  finish_last_deploy
  copy_definitions
}

# Everything works on copies, so that what somebody edits in the meantime does not count as previewed or deployed.
copy_definitions() {
  local file id
  for file in "$project"/definitions/*.json; do
    [ -e "$file" ] || return 0
    id="$(basename "$file" .json)"
    cp "$file" "$originals/" || exit 1
    with_tab_ids "$file" "$project/saved/$id.json" > "$definitions/$id.json" 2>/dev/null || cp "$file" "$definitions/" || exit 1
  done
}

# with_tab_ids <workbook definition> <saved one>: a tab without an id is the saved one with the same name and type. As a
# new tab it would get another id, and dashboards that show it would lose it. Fails for everything else.
with_tab_ids() {
  [ -f "$2" ] && jq -e --slurpfile saved "$2" '
    [.workbook.tabs[].id | values] as $taken
    | [$saved[0].workbook.tabs[] | select(.id as $id | $taken | index($id) == null)] as $free
    | .workbook.tabs |= (reduce .[] as $tab ({tabs: [], free: $free};
        ([.free[] | select($tab.id == null and .type == $tab.type and .name == $tab.name)][0]) as $same
        | .tabs += [if $same then $tab + {id: $same.id} else $tab end]
        | .free |= map(select(.id != $same.id))) | .tabs)' "$1"
}

is_own_project() { [ -f "$1/project.json" ] && [ -f "$1/account" ] && grep -q "<projectname>$project_name</projectname>" "$1/manifest.xml" 2>/dev/null; }

# Two commands in one folder would take each other's files away.
hold_project() {
  local waited=0 owner
  [ "$(readlink "$project/.lock")" = "$me" ] || take_lock "$project/.lock" "$me" \
    || refuse "another workbook.sh (process $(process_in "$project/.lock")) is at work in $project; wait until it is done"
  trap 'give_back "$project/.lock" "$me"' EXIT
  # When a workbook.sh is stopped, the suitecloud command that it started goes on, and still needs the files here.
  while owner="$(readlink "$suitecloud_lock")" && [ "${owner#* }" = "$project" ] && is_running "$owner"; do
    [ "$waited" -ne 0 ] || echo "waiting for the suitecloud command of a workbook.sh that was stopped here"
    [ "$waited" -lt "$longest_wait" ] || refuse "process $(process_in "$suitecloud_lock") has been at work in $project for more than $longest_wait seconds"
    sleep 1
    waited=$((waited + 1))
  done
}

# take_lock <path> <owner>: a lock is a link that points to the identity of a process, so that taking and signing it is
# one step. After the identity the text can say more.
take_lock() {
  local owner aside="$1.$$"
  ln -s "$2" "$1" 2> /dev/null && return 0
  owner="$(readlink "$1")"
  if [ -n "$owner" ]; then
    ! is_running "$owner" || return 1
    # Its process was killed before it could give the lock back. Somebody else may notice that at the same moment, so what
    # is moved away has to be the lock from before.
    mv "$1" "$aside" 2> /dev/null || return 1
    [ "$(readlink "$aside")" = "$owner" ] || { ln -s "$(readlink "$aside")" "$1" 2> /dev/null; rm -f "$aside"; return 1; }
    rm -f "$aside"
  fi
  ln -s "$2" "$1" 2> /dev/null
}

give_back() { [ "$(readlink "$1")" != "$2" ] || rm -f "$1"; }
process_in() { readlink "$1" | sed 's/_.*//'; }

# identity_of <process number>: the number and when it started, because numbers are used again, or nothing when it is gone
identity_of() { LC_ALL=C TZ=UTC0 ps -o lstart= -p "$1" 2> /dev/null | awk -v process="$1" 'NF { $1 = $1; gsub(/ /, "-"); print process "_" $0 }'; }
is_running() { [ "$(identity_of "${1%%_*}")" = "${1%% *}" ]; }

write_manifest() {
  { echo '<manifest projecttype="ACCOUNTCUSTOMIZATION">'
    echo "  <projectname>$project_name</projectname>"
    echo '  <frameworkversion>1.0</frameworkversion>'
    if [ -n "${1:-}" ] && [ -s "$1" ]; then
      echo '  <dependencies>'
      echo '    <objects>'
      sed 's/.*/      <object>&<\/object>/' "$1"
      echo '    </objects>'
      echo '  </dependencies>'
    fi
    echo '</manifest>'
  } > "$project/manifest.xml" || exit 1
}

# Empty except while deploying, so that nothing is deployed by accident.
write_deploy_xml() {
  if [ "${1:-}" = all ]; then echo '<deploy><objects><path>~/Objects/*</path></objects></deploy>'; else echo '<deploy></deploy>'; fi > "$project/deploy.xml" || exit 1
}

# --- calls ---------------------------------------------------------------------------------------------------------

# run_suitecloud <output file> <argument> …: never two at once, from whatever folder, because they share one login and
# the second fails or logs the first one out. Its exit code says nothing, so callers read the output, which has its name
# only once suitecloud is done. The lock belongs to a process of its own, which goes on when this script is stopped.
run_suitecloud() {
  run_suitecloud_alone "$@" &
  wait $!
  # What runs in the background must not touch the folder any more once the script itself is gone.
  is_running "$me" || exit 1
}

run_suitecloud_alone() {
  local output="$1" process owner waited=0; shift
  # Bash 3.2 does not tell the number of a subshell, but a command that it starts knows its parent.
  process="$(exec sh -c 'echo $PPID')"
  owner="$(identity_of "$process") ${project:-no project}"
  until take_lock "$suitecloud_lock" "$owner"; do
    is_running "$me" || exit 1
    [ "$waited" -ne 5 ] || complain "waiting for the suitecloud command of another workbook.sh (process $(process_in "$suitecloud_lock"))"
    [ "$waited" -lt "$longest_wait" ] || { echo "process $(process_in "$suitecloud_lock") has kept suitecloud busy for $longest_wait seconds" > "$output"; exit 1; }
    sleep 1
    waited=$((waited + 1))
  done
  (cd "${project:-.}" && suitecloud "$@") 2>&1 | strip_terminal_codes > "$output.part"
  mv "$output.part" "$output"
  give_back "$suitecloud_lock" "$owner"
}

# ask <answer file> <method> [options of netsuite-cli restlet call]: fails with the RESTlet's own words
ask() {
  local answer="$1" problem
  # Calls that renew an expired login at the same moment trip over each other before anything is sent.
  call_restlet "$@" || { grep -q 'keychain write failed' "$answer.problem" && call_restlet "$@"; } \
    || { complain "the RESTlet call failed: $(head -c 1000 "$answer.problem")"; return 1; }
  jq -e 'type == "object"' "$answer" > /dev/null 2>&1 || { complain "the RESTlet did not answer with JSON: $(head -c 300 "$answer")"; return 1; }
  problem="$(jq -r '.error // empty | tostring' "$answer")"
  [ -z "$problem" ] || { complain "$problem"; return 1; }
}

call_restlet() {
  local answer="$1" method="$2"; shift 2
  netsuite-cli restlet call --account "$account" --script "$script_id" --deploy "$deployment_id" --method "$method" "$@" > "$answer" 2> "$answer.problem"
}

# in_parallel <function> <argument> …: a few at a time; fails if one of them does
in_parallel() {
  local task="$1" argument process status=0 running=""; shift
  for argument in "$@"; do
    "$task" "$argument" &
    running="$running $!"
    if [ "$(set -- $running; echo $#)" -ge "$calls_at_once" ]; then
      for process in $running; do wait "$process" || status=1; done
      running=""
    fi
  done
  for process in $running; do wait "$process" || status=1; done
  return "$status"
}

# Prints the lowercase id; it becomes a file name and part of a URL, so anything else is refused.
valid_id() {
  local id; id="$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')"
  case "$id" in
    std*) complain "$id comes with NetSuite or a script and cannot be exported or changed; GET ?id=$id shows its definition, to build your own from"; return 1 ;;
    *[!a-z0-9_]*) ;;
    custworkbook?* | custdataset?*) printf '%s' "$id"; return 0 ;;
  esac
  complain "'$1' is not the script id of a workbook or dataset (custworkbook… or custdataset…)"
  return 1
}
type_of() { case "$1" in custworkbook*) echo workbook ;; custdataset*) echo dataset ;; esac; }
only_type() { local id; for id in $2; do [ "$(type_of "$id")" = "$1" ] && printf '%s\n' "$id"; done; return 0; }
is_listed() { local item; [ -n "$1" ] || return 1; for item in $2; do [ "$item" = "$1" ] && return 0; done; return 1; }
only_listed() { ! is_listed "$1" "$2" || printf '%s\n' "$1"; }
one_line() { printf '%s' "$1" | xargs | sed 's/ /, /g'; }
line_numbers() { awk '{ print NR }' "$1"; }
upper() { printf '%s' "$1" | tr '[:lower:]' '[:upper:]'; }
info_line() { printf '%s\n' "$1" | sed -nE "s/^.*$2: *//p" | head -1; }
strip_terminal_codes() { sed $'s/\x1b\\[[0-9;]*[A-Za-z]//g'; }

# On one line: bash reads a script while it runs, and an update of the file in the meantime must not add anything.
main "$@"; exit
