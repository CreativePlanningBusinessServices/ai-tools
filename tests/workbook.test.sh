#!/usr/bin/env bash
# Runs workbook.sh against small pretend accounts (see workbook-bin), from the first definition to the delete.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/lib.sh"
helper="$here/../skills/netsuite-workbook/scripts/workbook.sh"
export PATH="$here/workbook-bin:$PATH"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
export FAKE_ACCOUNT

# Every section has accounts of its own, so several can run at the same time. The long ones come first.
sections="failing_deploys lost_answers changes_by_others first_deploy columns_that_go restores stopped_deploys
  workbook_on_other_datasets deletes failing_previews two_commands_at_once newest_copies doubts_before_a_delete pulls
  tab_ids results_files dataset_of_a_workbook edits_in_the_meantime wrong_definitions dataset_alone init usage"
sections_at_once=6

main() {
  local section worker
  make_saved_workbook
  for worker in $(seq 1 "$sections_at_once"); do run_sections_of "$worker" & done
  wait
  for section in $sections; do
    echo "-- $section ($(cat "$tmp/$section.seconds" 2>/dev/null) seconds)"
    cat "$tmp/$section.txt"
    fail_count=$((fail_count + $(cat "$tmp/$section.failed" 2>/dev/null || echo 1)))
  done
  assert_eq "$(cat "$tmp"/account.*/log | grep -c 'two suitecloud commands at once')" 0 "suitecloud commands never run at the same time"
  finish
}

# run_sections_of <worker>: whoever makes the folder of a section first runs it
run_sections_of() {
  local section
  for section in $sections; do
    mkdir "$tmp/$section.taken" 2>/dev/null || continue
    SECONDS=0
    ( "test_$section"; echo "$fail_count" > "$tmp/$section.failed" ) > "$tmp/$section.txt" 2>&1
    echo "$SECONDS" > "$tmp/$section.seconds"
  done
}

# /bin/bash is version 3.2 on a Mac, and the helper has to work there.
run_helper() { output="$(HOME="$FAKE_ACCOUNT" /bin/bash "$helper" "$@" 2>&1)"; status=$?; }
# start_helper <file for its output> <argument> …: in the background, so that an event can stop it with stop_helper
start_helper() { local file="$1"; shift; HOME="$FAKE_ACCOUNT" /bin/bash "$helper" "$@" > "$file" 2>&1 & echo $! > "$FAKE_ACCOUNT/helper"; }
stop_helper='kill -KILL "$(cat "$FAKE_ACCOUNT/helper")"'
assert_exits() { assert_eq "$status" "$1" "$2"; [ "$status" -eq "$1" ] || printf '%s\n' "$output" | sed 's/^/     /'; }
assert_file() { if [ -e "$1" ]; then pass "$2"; else fail "$2 (no $1)"; fi; }
assert_no_file() { if [ -e "$1" ] || [ -L "$1" ]; then fail "$2 (there is $1)"; else pass "$2"; fi; }

# A new pretend account with a project for it
new_account() {
  FAKE_ACCOUNT="$(mktemp -d "$tmp/account.XXXXXX")"
  mkdir -p "$FAKE_ACCOUNT/objects" "$FAKE_ACCOUNT/bodies" "$FAKE_ACCOUNT/.suitecloud-sdk"
  : > "$FAKE_ACCOUNT/log"; : > "$FAKE_ACCOUNT/flags"
  new_project project
}
new_project() { project="$FAKE_ACCOUNT/$1"; run_helper init "$project" --authid sandbox-login --account sandbox; }
flag() { printf '%s\n' "$1" >> "$FAKE_ACCOUNT/flags"; }
no_flags() { : > "$FAKE_ACCOUNT/flags"; }
when() { printf '%s\n' "$2" > "$FAKE_ACCOUNT/on_$1"; }
deploys() { grep -c '^suitecloud project:deploy$' "$FAKE_ACCOUNT/log"; }
edit() { local file="$project/definitions/$1.json"; jq "$2" "$file" > "$file.new" && mv "$file.new" "$file"; }
# What somebody else does to a saved object
change_saved() { local file="$FAKE_ACCOUNT/objects/$1.xml"; sed -E "$2" "$file" > "$file.new" && mv "$file.new" "$file"; }
sent() { jq -r "$1" "$FAKE_ACCOUNT"/bodies/*.json; }
saved_objects() { local id; for id in "$@"; do grep . "$FAKE_ACCOUNT/objects/$id.xml"; done; }
saved_definition() { sed -n 's/^ *<definition>\(.*\)<\/definition>$/\1/p' "$FAKE_ACCOUNT/objects/$1.xml"; }

write_dataset() { # <id>
  jq -n --arg id "$1" '{dataset: {id: $id, name: "Time entries", type: "timebill", columns: [{field: "id", alias: "id"}, {field: "hours", alias: "hours"}]}}' > "$project/definitions/$1.json"
}
write_workbook() { # <id> <dataset id>
  jq -n --arg id "$1" --arg dataset "$2" '{workbook: {id: $id, name: "Time", tabs: [
    {type: "table", name: "Entries", dataset: $dataset, columns: [{column: "id"}, {column: "hours"}]},
    {type: "pivot", name: "Hours / class", dataset: $dataset, rows: [{column: "class"}], measures: [{id: "hours", column: "hours", aggregation: "sum"}]}]}}' > "$project/definitions/$1.json"
}
# An account in which custworkbook_time and custdataset_time are saved already; sections get a copy of it
make_saved_workbook() {
  new_account
  write_dataset custdataset_time; write_workbook custworkbook_time custdataset_time
  run_helper preview "$project"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "the workbook that most sections start from is deployed"
  saved_account="$FAKE_ACCOUNT"
}
with_saved_workbook() {
  FAKE_ACCOUNT="$(mktemp -d "$tmp/account.XXXXXX")"
  cp -R "$saved_account/." "$FAKE_ACCOUNT"
  project="$FAKE_ACCOUNT/project"
}

test_usage() {
  run_helper_outside() { FAKE_ACCOUNT="$tmp" run_helper "$@"; }
  run_helper_outside
  assert_exits 2 "without a command it is a usage error"
  run_helper_outside save "$tmp/x"
  assert_exits 2 "an unknown command is a usage error"
  run_helper_outside init "$tmp/x" --authid sandbox-login
  assert_exits 2 "init without an account is a usage error"
  run_helper_outside pull "$tmp/x"
  assert_exits 2 "pull without an id is a usage error"
  run_helper_outside restore "$tmp/x"
  assert_exits 2 "restore without an id is a usage error"
}

test_init() {
  new_account
  assert_exits 0 "init makes a project"
  assert_contains "$output" "initialized $project for account 1234567_SB1" "init says which account the project is for"
  assert_eq "$(jq -r .defaultAuthId "$project/project.json")" sandbox-login "init writes the auth id"
  assert_eq "$(cat "$project/account")" sandbox "init remembers the netsuite-cli alias"
  assert_eq "$(cat "$project/deploy.xml")" '<deploy></deploy>' "init leaves nothing to deploy"
  run_helper init "$project" --authid sandbox-login --account sandbox
  assert_exits 0 "init can run again on the same project"
  assert_not_contains "$output" "it already has" "init says nothing about an empty project"
  write_dataset custdataset_time
  run_helper init "$project" --authid sandbox-login --account sandbox
  assert_contains "$output" "it already has $project/definitions/custdataset_time.json: Time entries" "init says what an existing project holds"
  run_helper init "$project" --authid clerk-login --account sandbox
  assert_exits 1 "init refuses a project that is for another login"
  local other="$FAKE_ACCOUNT/other"
  run_helper init "$other" --authid no-login --account sandbox
  assert_exits 1 "init refuses an unknown auth id"
  assert_contains "$output" "no-login is not a SuiteCloud auth id" "init names the unknown auth id"
  run_helper init "$other" --authid sandbox-login --account nowhere
  assert_contains "$output" "nowhere is not a netsuite-cli alias" "init names the unknown alias"
  run_helper init "$other" --authid sandbox-login --account production
  assert_exits 1 "init refuses an auth id and an alias of two accounts"
  assert_contains "$output" "sandbox-login is for account 1234567_SB1 but production is for 1234567" "init names both accounts"
  assert_no_file "$other" "a refused init makes no folder"
  mkdir "$FAKE_ACCOUNT/somebodys"; echo "keep me" > "$FAKE_ACCOUNT/somebodys/notes.txt"
  run_helper init "$FAKE_ACCOUNT/somebodys" --authid sandbox-login --account sandbox
  assert_exits 1 "init refuses a folder with other files"
  run_helper init "$FAKE_ACCOUNT/clerk" --authid clerk-login --account sandbox
  assert_exits 0 "init works for another role"
  assert_contains "$output" "clerk-login is not an Administrator" "init warns when the role cannot deploy"
  flag "no restlet"
  run_helper init "$FAKE_ACCOUNT/no-restlet" --authid sandbox-login --account sandbox
  assert_exits 1 "init fails without the RESTlet"
  assert_contains "$output" "INSTALL.md" "init points to how the RESTlet is installed"
  no_flags
  run_helper preview "$FAKE_ACCOUNT/somebodys"
  assert_exits 1 "the other commands refuse a folder that init did not make"
}

test_first_deploy() {
  new_account
  run_helper preview "$project"
  assert_exits 1 "preview needs a definition"
  assert_contains "$output" "there is no definition in $project/definitions" "preview says where definitions go"
  write_dataset custdataset_time
  write_workbook custworkbook_time custdataset_time
  run_helper deploy "$project" --expect Create
  assert_exits 1 "deploy refuses what was never previewed"
  assert_contains "$output" 'not previewed since the last change: "Entries", "Hours / class".' "deploy names the tabs to preview"
  run_helper preview "$project"
  assert_exits 0 "preview runs every tab"
  assert_contains "$output" "Entries: 2 row(s)" "preview prints the number of rows"
  assert_contains "$output" '{"values":{"hours":2}}' "preview prints the first items"
  assert_not_contains "$output" "custdataset_time:" "a dataset that the tabs show does not run on its own"
  assert_eq "$(jq .totalRecords "$project/results/Hours___class.json")" 2 "preview keeps the full results under the name of the tab"
  run_helper preview "$project" "Hours / class"
  assert_not_contains "$output" "Entries" "preview with a name runs only that tab"
  run_helper preview "$project" custdataset_time
  assert_contains "$output" "custdataset_time: 2 row(s)" "preview with a dataset id runs the dataset"
  run_helper preview "$project" Hours
  assert_exits 1 "preview refuses a name that no tab has"
  assert_contains "$output" 'there is no tab or dataset "Hours" in the definitions (tabs: Entries,Hours / class; datasets:custdataset_time)' "preview lists the tabs and datasets there are"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy --expect Update refuses when everything is new"
  assert_eq "$(deploys)" 0 "nothing has been deployed so far"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "deploy saves the workbook"
  assert_contains "$output" "deployed custdataset_time, custworkbook_time" "deploy names what it saved"
  assert_contains "$output" "open it: /app/common/report/custworkbook_time" "deploy gives the link"
  assert_contains "$output" 'saved tab "Entries": 2 row(s)' "deploy runs the saved tabs"
  assert_not_contains "$output" "but" "deploy has no remark when the saved tabs return the same as the previews"
  assert_not_contains "$output" "sharing" "deploy does not talk about sharing when everything is new"
  assert_contains "$(grep '^suitecloud project:deploy' "$FAKE_ACCOUNT/log" | head -1)" "--dryrun" "deploy begins with a dry run"
  assert_eq "$(jq -r '.workbook.tabs[1].id' "$project/definitions/custworkbook_time.json")" custpivot_time_2 "after the deploy the definition has the ids of the tabs"
  assert_eq "$(jq -r .workbook.name "$project/definitions/custworkbook_time.json")" Time "after the deploy the definition has the texts, not their references"
  assert_eq "$(cat "$project/deploy.xml")" '<deploy></deploy>' "after the deploy nothing is left to deploy"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy refuses when nothing changed"
  assert_contains "$output" "nothing to deploy" "deploy says that nothing changed"

  edit custworkbook_time '.workbook.tabs[1].measures += [{id: "entries", column: "id", aggregation: "count"}]'
  run_helper deploy "$project" --expect Update
  assert_contains "$output" 'not previewed since the last change: "Hours / class".' "only the changed tab needs another preview"
  run_helper preview "$project" custpivot_time_2
  assert_contains "$output" "Hours / class: 2 cell(s) with the totals" "a tab can be previewed by its id"
  run_helper deploy "$project" --expect Create
  assert_exits 1 "deploy --expect Create refuses to change something"
  assert_contains "$output" "this would change custworkbook_time" "deploy names what would change"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "deploy saves the change"
  assert_contains "$output" "a deploy removes the sharing with single roles and employees" "deploy reminds of the sharing after a change"
  assert_eq "$(saved_definition custworkbook_time | jq '.tabs[1].measures | length')" 2 "the account has the change"
  assert_eq "$(sent '.build | select(.workbook) | has("current")' | paste -s -d ' ' -)" "false true" "a change is built on what is saved"
  edit custworkbook_time '.workbook.tabs[1].measures |= .[:1]'
  run_helper deploy "$project" --expect Update --unpreviewed
  assert_exits 0 "--unpreviewed deploys without a preview"
  assert_contains "$output" 'nobody has seen these run as they are now: "Hours / class"' "--unpreviewed names what did not run"

  edit custworkbook_time '.workbook.tabs |= .[:1]'
  run_helper preview "$project"
  assert_contains "$output" 'a deploy would take out of custworkbook_time what is no longer in its definition: "Hours / class"' "preview names the tabs that a deploy takes away"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "a tab can be taken out"
  assert_contains "$output" 'taken out of custworkbook_time: "Hours / class"' "deploy names it too"
}

test_changes_by_others() {
  with_saved_workbook
  edit custworkbook_time '.workbook.tabs |= .[:1]'
  run_helper preview "$project"
  flag "exports in another order"
  change_saved custworkbook_time 's/"column":"hours"/"column":"duration"/'
  change_saved custcollectiontranslations_custdataset_time 's/Time entries/Hours/'
  edit custdataset_time '.dataset.columns += [{field: "memo", alias: "memo"}]'
  run_helper preview "$project"
  local deploys_before; deploys_before="$(deploys)"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy refuses to overwrite a change made in NetSuite"
  assert_contains "$output" "custworkbook_time was changed in NetSuite after it was pulled:
  tabs: pulled [" "deploy says what was changed in NetSuite"
  assert_contains "$output" 'custdataset_time was changed in NetSuite after it was pulled:
  name: pulled "Time entries", now "Hours"' "deploy names every changed object, and compares the translated texts too"
  assert_eq "$(deploys)" "$deploys_before" "a refused deploy never reaches the account"
  run_helper pull "$project" custworkbook_time
  assert_exits 1 "pull refuses to throw away edits"
  assert_contains "$output" "have edits that are not deployed: custdataset_time, custworkbook_time" "pull names the edited definitions"
  run_helper deploy "$project" --expect Update --force
  assert_exits 0 "deploy --force overwrites the other changes"
  assert_contains "$output" 'name: pulled "Time entries", now "Hours"' "deploy --force still says what it overwrites"
  assert_contains "$output" "what NetSuite had before is kept in $project/overwritten/" "deploy --force says where that is kept"
  assert_eq "$(jq -r .dataset.name "$project"/overwritten/*/custdataset_time.json)" Hours "the overwritten dataset is kept"
  assert_contains "$(cat "$project"/overwritten/*/custworkbook_time.json)" duration "so is the overwritten workbook"
  assert_eq "$(saved_definition custworkbook_time | jq '.tabs | length')" 1 "the account has the forced change"

  with_saved_workbook
  flag "exports in another order"
  edit custworkbook_time '.workbook.tabs |= .[:1]'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "an export in another order is not a change"
  edit custworkbook_time '.workbook.name = "Hours"'
  change_saved custworkbook_time 's/(&lt;x&gt;1&lt;\/x&gt;)(&lt;x&gt;2&lt;\/x&gt;)/\2\1/'
  run_helper deploy "$project" --expect Update
  assert_exits 1 "two parts that changed places are a change"
  assert_contains "$output" "layout: pulled [1,2], now [2,1]" "deploy says which"
  change_saved custworkbook_time 's/(&lt;x&gt;2&lt;\/x&gt;)(&lt;x&gt;1&lt;\/x&gt;)/\2\1/; s/wide&gt;3/wide\&gt;5/'
  run_helper deploy "$project" --expect Update
  assert_exits 1 "a change is also noticed where the definition has no words for it"
  assert_contains "$output" "  something that the definition does not say" "deploy says that it cannot name it"
  rm "$FAKE_ACCOUNT/objects/custworkbook_time.xml"
  run_helper deploy "$project" --expect Update --force
  assert_exits 1 "deploy refuses to change what is gone"
  assert_contains "$output" "SuiteCloud did not export custworkbook_time: it is not in the account, or it belongs to a SuiteApp" "deploy says that it is not there"
}

test_failing_previews() {
  with_saved_workbook
  edit custworkbook_time '.workbook.tabs += [{type: "pivot", name: "Broken", dataset: "custdataset_time", measures: []}]'
  run_helper preview "$project"
  assert_exits 1 "a tab that fails makes the preview fail"
  assert_contains "$output" 'Broken: FAILED: workbook.tabs[2].measures[0]: custdataset_time has no column "hourz"' "the message has the number the tab has in the file"
  assert_contains "$output" "Entries: 2 row(s)" "the other tabs are still shown"
  edit custworkbook_time '.workbook.tabs |= .[:2] | .workbook.tabs[0].name = "All entries"'
  flag "has losses"
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy refuses to drop what the definition cannot describe"
  assert_contains "$output" "custworkbook_time: the tab \"Hours\" has parts a definition cannot describe" "deploy says what would be lost"
  run_helper deploy "$project" --expect Update --accept-losses
  assert_exits 0 "--accept-losses goes on"
  assert_contains "$output" 'custworkbook_time: dropped: changing the tab "Hours": a colour' "deploy lists what was lost"
  run_helper pull "$project" custworkbook_time
  assert_contains "$output" "not in the definition: a colour" "pull lists what the definition leaves out"
  no_flags
  flag "keychain race once"
  run_helper preview "$project" "All entries"
  assert_exits 0 "a call that lost the race for a new login is tried again"
  flag "answers with a page"
  run_helper preview "$project" "All entries"
  assert_exits 1 "an answer that is not JSON is a failure"
  assert_contains "$output" "did not answer with JSON: <html>maintenance" "the answer is shown"
}

test_failing_deploys() {
  with_saved_workbook
  edit custworkbook_time '.workbook.tabs[0].name = "All entries"'
  run_helper preview "$project"
  flag "refuses deploys"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "a failed dry run stops the deploy"
  assert_contains "$output" "Details: The object is not right." "the reasons of SuiteCloud are shown"
  assert_contains "$output" "the dry run failed; nothing was deployed" "deploy says that nothing was deployed"
  assert_eq "$(cat "$project/deploy.xml")" '<deploy></deploy>' "after a failed dry run nothing is left to deploy"
  no_flags
  flag "ignores changes of custworkbook_time"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy fails when NetSuite ignored what was sent"
  assert_contains "$output" "SuiteCloud reported success, but custworkbook_time is what it was before" "deploy names the object that did not change"
  assert_contains "$output" "  tabs: sent " "deploy lists the differences"
  assert_eq "$(jq -r '.workbook.tabs[0].name' "$project/definitions/custworkbook_time.json")" "All entries" "the edit is still there"
  no_flags
  flag "saves something else of custdataset_time"
  edit custdataset_time '.dataset.name = "Hours"'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy fails when NetSuite saved something else"
  assert_contains "$output" "NetSuite did not save custdataset_time as it was sent" "deploy names the object that is different"
  assert_contains "$output" '  columns: sent [{"field":"id"' "deploy lists the differences here too"
  assert_eq "$(jq -r '.dataset.columns[1].alias' "$project/results/custdataset_time.sent.json")" hours "deploy keeps what was sent"
  assert_eq "$(jq -r '.dataset.columns[1].alias' "$project/definitions/custdataset_time.json")" hour "the definition is what NetSuite has"
  assert_eq "$(jq -r '.workbook.tabs[0].name' "$project/definitions/custworkbook_time.json")" "All entries" "the workbook that went well has its edit"
  no_flags
  edit custdataset_time '.dataset.columns[1].alias = "hours"'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "the next deploy can put it right"

  edit custworkbook_time '.workbook.tabs[0].name = "Entries"'
  edit custdataset_time '.dataset.columns += [{field: "memo", alias: "memo"}]'
  run_helper preview "$project"
  when deploy "echo 'export of custdataset_time fails' >> $FAKE_ACCOUNT/flags"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy fails when one of the objects could not be checked"
  assert_contains "$output" "custdataset_time is deployed, but what NetSuite saved of it could not be read back: An unexpected error has occurred.." "deploy names the object that is not checked, and passes on why"
  assert_contains "$output" 'saved tab "Entries": 2 row(s)' "the workbook is checked"
  no_flags
  run_helper deploy "$project" --expect Update
  assert_contains "$output" "custdataset_time is in NetSuite as it was sent" "the next command finds out"
  assert_contains "$output" "nothing to deploy" "and then there is nothing left to deploy"

  edit custworkbook_time '.workbook.tabs[0].name = "Every entry"'
  run_helper preview "$project"
  when deploy "echo 'no network' >> $FAKE_ACCOUNT/flags"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "deploy fails when nothing could be checked"
  assert_contains "$output" "deployed custworkbook_time" "but it says that it is deployed"
  assert_contains "$output" "SuiteCloud did not export anything: The request could not be sent." "why it could not be checked"
  assert_contains "$output" "what NetSuite saved could not be looked at; the next command in $project tries again" "and what happens next"
  run_helper preview "$project"
  assert_exits 1 "a command stops when it cannot find out either"
  assert_contains "$output" "what NetSuite saved could not be looked at; try again" "it says why"
  no_flags
  run_helper preview "$project"
  assert_exits 0 "once it can, it goes on"
  assert_contains "$output" "custworkbook_time is in NetSuite as it was sent" "after it found out"

  edit custworkbook_time '.workbook.tabs[0].name = "All entries"'
  run_helper preview "$project"
  flag "misreads limits once saved"; flag "scripts cannot run custpivot_time_2"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "remarks about the saved tabs are no failure"
  assert_contains "$output" 'saved tab "All entries": 2 row(s), but with other numbers than the preview' "deploy says when a saved tab returns other numbers"
  assert_contains "$output" "not run after saving: \"Hours / class\": NetSuite's scripts cannot run this tab; open it in the UI" "deploy says which saved tabs scripts cannot run"
  no_flags
  edit custworkbook_time '.workbook.tabs[0].name = "Each entry"'
  run_helper preview "$project"
  flag "drops a row once saved"
  run_helper deploy "$project" --expect Update
  assert_contains "$output" 'saved tab "Each entry": 1 row(s), but the preview had 2 row(s)' "deploy says when a saved tab returns another number of rows"
  assert_contains "$output" $'saved tab "Hours / class": 1 cell(s) with the totals\n' "a tab that did not change is not compared with an old preview"
}

test_lost_answers() {
  new_account
  write_dataset custdataset_time
  run_helper preview "$project"
  flag "loses answers of deploys"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "a deploy whose answer got lost is checked in NetSuite"
  assert_contains "$output" "NetSuite has everything as it was sent; only its answer got lost" "deploy says what happened"
  assert_contains "$output" "deployed custdataset_time" "and goes on"
  assert_eq "$(ls "$FAKE_ACCOUNT/objects" | grep -c '^custworkbook')" 0 "the temporary workbook is gone here too"
  no_flags

  write_workbook custworkbook_time custdataset_time
  run_helper preview "$project"
  flag "breaks off deploys"
  run_helper deploy "$project" --expect Create
  assert_exits 1 "a deploy that saved nothing fails"
  assert_contains "$output" "The connection was closed." "deploy shows what SuiteCloud said"
  assert_contains "$output" "custworkbook_time is not in NetSuite; your definition is untouched" "deploy says what is not there"
  assert_contains "$output" "the deploy failed" "deploy says that it failed"
  assert_eq "$(cat "$project/deploy.xml")" '<deploy></deploy>' "after a failed deploy nothing is left to deploy"
  assert_eq "$(jq '.workbook.tabs | length' "$project/definitions/custworkbook_time.json")" 2 "the definition is still there"
  no_flags
  flag "loses answers of deploys"; flag "ignores changes of custdataset_time"
  edit custdataset_time '.dataset.name = "Hours"'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "a deploy that saved only a part fails"
  assert_contains "$output" "custworkbook_time is in NetSuite as it was sent: /app/common/report/custworkbook_time" "deploy names what is there"
  assert_contains "$output" "custdataset_time is what it was before; your definition is untouched" "and what is not"
  assert_eq "$(jq -r .dataset.name "$project/definitions/custdataset_time.json")" Hours "the edits are still there"
  no_flags
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "the rest can be deployed on its own"
  assert_contains "$output" "deployed custdataset_time" "and only that is"

  edit custdataset_time '.dataset.name = "Lost hours"'
  run_helper preview "$project"
  flag "loses answers of deploys"
  when deploy "echo 'no network' >> $FAKE_ACCOUNT/flags"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "a deploy fails when its answer is lost and nobody can look"
  assert_contains "$output" "that did not work either, so some of it may be saved; the next command in $project looks again" "deploy does not say that nothing was saved"
  no_flags
  run_helper deploy "$project" --expect Update
  assert_contains "$output" "custdataset_time is in NetSuite as it was sent" "the next command finds out"
  assert_contains "$output" "nothing to deploy" "so there is nothing to deploy"
  assert_eq "$(ls "$FAKE_ACCOUNT/objects" | grep -c '^custworkbook_zz')" 0 "it also takes the temporary workbook away"

  with_saved_workbook
  flag "loses answers of deletes"
  run_helper delete "$project" custworkbook_time
  assert_exits 0 "a delete whose answer got lost is checked in NetSuite"
  assert_contains "$output" "that answer got lost, but custworkbook_time is gone" "delete says what happened"
  assert_no_file "$project/definitions/custworkbook_time.json" "and the definition is no longer among the others"
  flag "no answers after a delete"
  run_helper delete "$project" custdataset_time
  assert_exits 1 "a delete fails when nobody can look"
  assert_contains "$output" "NetSuite did not confirm that it deleted custdataset_time. If it is gone all the same, restore brings it back from $project/deleted/custdataset_time" "delete says what that means"
  no_flags
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore brings both back"
}

test_stopped_deploys() {
  new_account
  write_dataset custdataset_time; write_workbook custworkbook_time custdataset_time
  run_helper preview "$project"
  when deploy "$stop_helper; sleep 1"
  start_helper "$FAKE_ACCOUNT/output" deploy "$project" --expect Create; wait
  assert_no_file "$FAKE_ACCOUNT/objects/custworkbook_time.xml" "when the helper is stopped, suitecloud is still at work"
  run_helper deploy "$project" --expect Create
  assert_contains "$output" "waiting for the suitecloud command of a workbook.sh that was stopped here" "the next command waits for it"
  assert_contains "$output" "the last deploy here was stopped before it saw what NetSuite saved of custdataset_time, custworkbook_time, so that comes first" "it says what it does"
  assert_contains "$output" "custworkbook_time is in NetSuite as it was sent: /app/common/report/custworkbook_time" "it finds what was saved"
  assert_contains "$output" "nothing to deploy" "so nothing is left to deploy"
  assert_eq "$(jq -r '.workbook.tabs[1].id' "$project/definitions/custworkbook_time.json")" custpivot_time_2 "the definition has the ids of the tabs"
  assert_no_file "$project/.deploying" "nothing is left of the stopped deploy"
  run_helper preview "$project"
  assert_not_contains "$output" "was stopped" "the next one has nothing to say about it"

  edit custdataset_time '.dataset.name = "Hours"'
  run_helper preview "$project"
  when deploy "echo '$stop_helper' > $FAKE_ACCOUNT/on_suitecloud"
  start_helper "$FAKE_ACCOUNT/output" deploy "$project" --expect Update; wait
  edit custdataset_time '.dataset.name = "More hours"'
  run_helper preview "$project"
  assert_contains "$output" "custdataset_time is in NetSuite as it was sent" "a deploy can also be stopped while it looks at what was saved"
  assert_contains "$output" "$project/definitions/custdataset_time.json was edited in the meantime, so it stays as it is" "an edit after that stays"
  assert_eq "$(ls "$FAKE_ACCOUNT/objects" | grep -c '^custworkbook_zz')" 0 "the temporary workbook is gone"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "the edit can be deployed"

  edit custdataset_time '.dataset.name = "Even more hours"'
  run_helper preview "$project"
  flag "breaks off deploys"
  when deploy "$stop_helper"
  start_helper "$FAKE_ACCOUNT/output" deploy "$project" --expect Update; wait
  until [ -f "$project/.deploying/answer.txt" ]; do sleep 0.1; done
  no_flags
  rm "$project/.deploying/answer.txt"; echo "$(($(date +%s) - 58))" > "$project/.deploying/started"
  run_helper deploy "$project" --expect Update
  assert_contains "$output" "because NetSuite may still be at work on it" "without an answer it gives NetSuite time to finish"
  assert_contains "$output" "custdataset_time is what it was before; your definition is untouched" "it finds that nothing was saved"
  assert_contains "$output" "deployed custdataset_time" "and deploys it"
  assert_exits 0 "so a deploy can simply be repeated"
}

test_results_files() {
  with_saved_workbook
  edit custworkbook_time '.workbook.tabs[1].name = "entries" | .workbook.tabs += [.workbook.tabs[0] + {name: "Entries.2"}, .workbook.tabs[0] + {name: "- x"}] | .workbook.tabs[2, 3] |= del(.id)'
  run_helper preview "$project"
  assert_file "$project/results/Entries.1.json" "the first of two tabs with the same name has results of its own"
  assert_file "$project/results/entries.2.json" "the second one too"
  assert_file "$project/results/Entries_2.json" "a tab whose name looks like that as well"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "such tabs can be deployed"
  assert_contains "$output" $'saved tab "- x": 2 row(s)\n' "a name can begin with a dash"
}

test_wrong_definitions() {
  new_account
  write_dataset custdataset_time
  mv "$project/definitions/custdataset_time.json" "$project/definitions/time.json"
  run_helper preview "$project"
  assert_exits 1 "a file has to be named after its id"
  assert_contains "$output" "$project/definitions/time.json has the id custdataset_time, so name it custdataset_time.json" "the message has the right file name"
  echo '{"dataset": {' > "$project/definitions/time.json"
  run_helper preview "$project"
  assert_contains "$output" "time.json is not JSON" "a file that is not JSON is named"
  echo '{"id": "custdataset_time"}' > "$project/definitions/time.json"
  run_helper preview "$project"
  assert_contains "$output" 'must hold either {"workbook": {…}} or {"dataset": {…}}' "a file needs a workbook or a dataset"
  echo '{"dataset": {"name": "Time"}}' > "$project/definitions/time.json"
  run_helper preview "$project"
  assert_contains "$output" "needs an id of its own" "a definition needs an id"
  rm "$project/definitions/time.json"
  echo '{"workbook": {"id": "custworkbook_time", "name": "Time"}}' > "$project/definitions/custworkbook_time.json"
  run_helper preview "$project"
  assert_contains "$output" 'needs "tabs"' "a workbook needs tabs"
  write_workbook custworkbook_time custdataset_time; write_workbook custworkbook_more custdataset_time
  run_helper preview "$project"
  assert_contains "$output" "has two workbooks, custworkbook_more and custworkbook_time" "a project has one workbook"
  local id
  for id in custworkbook_ "custworkbook_a b" ../custworkbook_a custsearch_a; do
    run_helper pull "$project" "$id"
    assert_exits 1 "pull refuses the id '$id'"
  done
  run_helper pull "$project" stddataset_time
  assert_contains "$output" "comes with NetSuite" "pull explains why a standard dataset cannot be pulled"
}

test_dataset_alone() {
  new_account
  write_dataset custdataset_time
  run_helper deploy "$project" --expect Create
  assert_contains "$output" "not previewed since the last change: custdataset_time." "a dataset alone needs a preview too"
  run_helper preview "$project"
  assert_contains "$output" "custdataset_time: 2 row(s)" "preview runs the dataset when there is no workbook"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "deploy saves a dataset alone"
  assert_contains "$output" "saved dataset: 2 row(s)" "deploy runs the saved dataset"
  assert_file "$FAKE_ACCOUNT/objects/custdataset_time.xml" "the account has the dataset"
  assert_eq "$(ls "$FAKE_ACCOUNT/objects" | grep -c '^custworkbook')" 0 "the workbook that SuiteCloud wanted is gone again"
  assert_contains "$(sent '.build.workbook.id // empty')" custworkbook_zz_holds_dataset_ "there was such a workbook"
  edit custdataset_time '.dataset.columns += [{field: "memo", alias: "memo"}]'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "deploy changes a dataset alone"
  assert_eq "$(saved_definition custdataset_time | jq '.columns | length')" 3 "the account has the new column"
}

test_dataset_of_a_workbook() {
  with_saved_workbook
  edit custdataset_time '.dataset.columns += [{field: "memo", alias: "memo"}]'
  run_helper deploy "$project" --expect Update
  assert_contains "$output" 'not previewed since the last change: "Entries", "Hours / class", custdataset_time.' "a changed dataset and all tabs on it need a preview"
  run_helper preview "$project"
  assert_contains "$output" "custdataset_time: 2 row(s)" "preview runs the changed dataset as well"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "then it can be deployed"
  assert_contains "$output" "deployed custdataset_time" "only the dataset is"
  assert_contains "$output" "saved dataset: 2 row(s)" "deploy runs it"
  assert_contains "$output" 'saved tab "Entries": 2 row(s)' "and the tabs that show it"
}

test_columns_that_go() {
  with_saved_workbook
  edit custdataset_time '.dataset.columns |= [.[0], {field: "memo", alias: "memo"}]'
  edit custworkbook_time '.workbook.tabs[0].columns[1].column = "memo" | .workbook.tabs[1].measures[0].column = "id"'
  run_helper preview "$project"
  rm "$FAKE_ACCOUNT"/bodies/*
  run_helper deploy "$project" --expect Update
  assert_exits 0 "a column can go from the dataset and the workbook in one deploy"
  assert_not_contains "$output" "deployed as well" "both were edited, so there is nothing to say about that"
  assert_eq "$(sent '.build | select(.dataset) | .deployedWith | tojson')" '["custworkbook_time"]' "the dataset is built for the workbook that goes with it"
  assert_eq "$(sent '.build | select(.workbook) | [.datasets, .currentDatasets] | map(length, (.[0] | contains("memo"))) | tojson')" '[1,true,1,false]' "the workbook is built with the dataset as it was and as it will be"

  edit custdataset_time '.dataset.columns[1].field = "title"'
  run_helper preview "$project"
  assert_not_contains "$output" "custdataset_time:" "a column that becomes another field is previewed in the tabs"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "such a column can be deployed"
  assert_contains "$output" "custworkbook_time is deployed as well, because its tabs use columns that are gone from custdataset_time or are other fields there now" "deploy says that the workbook goes along"
  assert_contains "$output" "deployed custdataset_time, custworkbook_time" "both are deployed"

  edit custdataset_time '.dataset.columns += [{field: "customer", alias: "customer"}]'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  edit custdataset_time '.dataset.columns |= .[:2]'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_contains "$output" $'deployed custdataset_time\n' "the workbook stays alone when no tab uses the column"

  local first="$project"
  new_project second
  write_workbook custworkbook_other custdataset_time; edit custworkbook_other '.workbook.tabs |= [.[0] | .columns[1].column = "memo"]'
  run_helper preview "$project"; run_helper deploy "$project" --expect Create
  project="$first"
  edit custdataset_time '.dataset.columns |= .[:1]'
  edit custworkbook_time '.workbook.tabs[0].columns |= .[:1]'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  assert_exits 1 "a column stays when a workbook of another folder uses it"
  assert_contains "$output" "another field: memo in custworkbook_other. Change those workbooks first" "deploy names that workbook"
}

test_tab_ids() {
  with_saved_workbook
  edit custworkbook_time '.workbook.tabs |= map(del(.id))'
  run_helper deploy "$project" --expect Update
  assert_contains "$output" "nothing to deploy" "a definition that was written again without the ids of the tabs is the same"
  edit custworkbook_time '.workbook.tabs |= [.[1], .[0], (.[0] | .columns |= .[:1])] | .workbook.tabs[0].measures[0].aggregation = "average"'
  run_helper preview "$project"
  assert_not_contains "$output" "would take out" "no tab is taken for a new one"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "such a definition can be deployed"
  assert_eq "$(saved_definition custworkbook_time | jq -c '[.tabs[].id]')" '["custpivot_time_2","custtable_time_1","custtable_time_3"]' "the tabs keep their ids, and a second tab with the same name gets its own"
}

test_workbook_on_other_datasets() {
  new_account
  write_dataset custdataset_time
  run_helper preview "$project"
  run_helper deploy "$project" --expect Create
  new_project second
  write_workbook custworkbook_other custdataset_time
  run_helper preview "$project"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "a workbook can use a dataset that is not in the project"
  assert_file "$project/definitions/custdataset_time.json" "after the deploy the project has the dataset too"

  new_account
  flag "keeps texts in place"
  write_dataset custdataset_time; write_workbook custworkbook_time custdataset_time
  run_helper preview "$project"
  run_helper deploy "$project" --expect Create
  assert_exits 0 "deploy works when NetSuite makes no translation collections"
  rm "$project/definitions/custdataset_time.json"
  edit custworkbook_time '.workbook.tabs[0].columns |= .[:1]'
  run_helper preview "$project"
  assert_exits 0 "preview works for a saved dataset that has no file"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "so does deploy"
}

test_pulls() {
  with_saved_workbook
  new_project pulled
  run_helper pull "$project" CUSTWORKBOOK_TIME
  assert_exits 0 "pull takes an id in capitals"
  assert_contains "$output" 'custworkbook_time "Time": table "Entries", pivot "Hours / class"' "pull lists the tabs"
  assert_contains "$output" 'custdataset_time "Time entries" on timebill: 2 column(s)' "pull also gets the datasets"
  assert_contains "$output" "open it: /app/common/report/custworkbook_time" "pull gives the link"
  assert_eq "$(jq -r .workbook.name "$project/definitions/custworkbook_time.json")" Time "pull gets the translated texts"
  run_helper pull "$project" custworkbook_else
  assert_contains "$output" "$project is for custworkbook_time; use another folder for custworkbook_else" "one folder is for one workbook"
  edit custworkbook_time '.workbook.name = "Changed"'
  local calls_before; calls_before="$(grep -c '^suitecloud object:import' "$FAKE_ACCOUNT/log")"
  run_helper pull "$project" custworkbook_time --force
  assert_exits 0 "pull --force throws the edits away"
  assert_eq "$(jq -r .workbook.name "$project/definitions/custworkbook_time.json")" Time "the definition is what NetSuite has again"
  assert_eq "$(($(grep -c '^suitecloud object:import' "$FAKE_ACCOUNT/log") - calls_before))" 1 "one export is enough for what is known already"
  run_helper pull "$project" custdataset_missing
  assert_exits 1 "pull fails for an object that is not there"
  assert_contains "$output" "SuiteCloud did not export custdataset_missing: it is not in the account, or it belongs to a SuiteApp" "pull says what that can mean"
  flag "export of custcollectiontranslations_custworkbook_time fails"
  run_helper pull "$project" custworkbook_time
  assert_exits 1 "pull fails when the texts did not come along"
  assert_contains "$output" "SuiteCloud did not export custcollectiontranslations_custworkbook_time: An unexpected error has occurred.." "pull passes on what SuiteCloud says"
  no_flags
  flag "no export of custdataset_time"
  rm "$project/definitions/custdataset_time.json" "$project/saved/custdataset_time".*
  run_helper pull "$project" custworkbook_time
  assert_exits 0 "pull works when SuiteCloud cannot export a dataset"
  assert_contains "$output" "SuiteCloud does not export custdataset_time, so it can be used but not changed" "pull says which dataset cannot be changed"
}

test_edits_in_the_meantime() {
  with_saved_workbook
  local file="$project/definitions/custworkbook_time.json" rename
  rename() { printf 'jq %s %s > %s.new && mv %s.new %s' "'.workbook.tabs[0].name = \"$1\"'" "$file" "$file" "$file" "$file"; }
  edit custworkbook_time '.workbook.tabs[0].name = "First"'
  when run "$(rename Second)"
  run_helper preview "$project" First
  assert_contains "$output" "First: 2 row(s)" "preview runs what was there when it began"
  run_helper deploy "$project" --expect Update
  assert_contains "$output" 'not previewed since the last change: "Second"' "an edit during a preview does not count as previewed"
  run_helper preview "$project"
  when deploy "$(rename Third)"
  run_helper deploy "$project" --expect Update
  assert_exits 0 "an edit during a deploy does no harm"
  assert_contains "$output" "$file was edited in the meantime, so it stays as it is" "deploy says that there is a newer edit"
  assert_eq "$(jq -r '.workbook.tabs[0].name' "$file")" Third "the edit is still there"
  assert_eq "$(saved_definition custworkbook_time | jq -r '.tabs[0].name')" Second "the account has what was previewed"
}

test_two_commands_at_once() {
  with_saved_workbook
  local started; started="$(LC_ALL=C TZ=UTC0 ps -o lstart= -p $$ | xargs | tr ' ' '-')"
  ln -s "$$_$started" "$project/.lock"
  run_helper preview "$project"
  assert_exits 1 "a second command in the same folder is refused"
  assert_contains "$output" "another workbook.sh (process $$) is at work in $project; wait until it is done" "it says who is there"
  rm "$project/.lock"; ln -s 9999999 "$project/.lock"
  run_helper preview "$project"
  assert_exits 0 "the lock of a process that is gone does not count"
  ln -s "$$_Thu-Jan-1-00:00:00-1970" "$project/.lock"
  run_helper preview "$project"
  assert_exits 0 "nor does that of one whose number belongs to another process now"
  ln -s "9999999_Thu-Jan-1-00:00:00-1970 $project" "$FAKE_ACCOUNT/.suitecloud-sdk/cp-workbook.lock"
  run_helper pull "$project" custworkbook_time
  assert_exits 0 "the same goes for the lock on suitecloud"
  assert_no_file "$FAKE_ACCOUNT/.suitecloud-sdk/cp-workbook.lock" "which is given back as well"
  assert_no_file "$project/.lock" "a command gives the lock back"
  run_helper preview "$project" "No such tab"
  assert_no_file "$project/.lock" "also when it fails"

  flag "slow exports"
  new_project one; new_project two
  start_helper "$FAKE_ACCOUNT/one.txt" pull "$FAKE_ACCOUNT/one" custworkbook_time
  start_helper "$FAKE_ACCOUNT/two.txt" pull "$FAKE_ACCOUNT/two" custworkbook_time
  start_helper "$FAKE_ACCOUNT/three.txt" init "$FAKE_ACCOUNT/three" --authid sandbox-login --account sandbox
  wait
  assert_contains "$(cat "$FAKE_ACCOUNT/one.txt")" "pulled custworkbook_time" "commands in different folders can run at the same time"
  assert_contains "$(cat "$FAKE_ACCOUNT/two.txt")" "pulled custworkbook_time" "the second one finishes too"
  assert_contains "$(cat "$FAKE_ACCOUNT/three.txt")" "initialized $FAKE_ACCOUNT/three" "and so does init"
}

test_deletes() {
  with_saved_workbook
  run_helper delete "$project" custdataset_time
  assert_exits 1 "delete refuses a dataset that a workbook uses"
  assert_contains "$output" "custdataset_time is used by Time (custworkbook_time)" "delete names the workbook"
  echo custworkbook_time > "$FAKE_ACCOUNT/unchecked"
  run_helper delete "$project" custdataset_time
  assert_exits 1 "delete looks into workbooks that scripts cannot read"
  assert_contains "$output" "custdataset_time is used by custworkbook_time" "delete finds the dataset in the export"
  rm "$FAKE_ACCOUNT/unchecked"
  flag "no export of custworkbook_time"
  run_helper delete "$project" custworkbook_time
  assert_exits 1 "delete refuses what it cannot keep a copy of"
  assert_contains "$output" "without a complete export there is no way back, so custworkbook_time was not deleted" "delete says why"
  no_flags; flag "export of custcollectiontranslations_custworkbook_time fails"
  run_helper delete "$project" custworkbook_time
  assert_exits 1 "delete refuses when the texts would not be in the copy"
  assert_file "$FAKE_ACCOUNT/objects/custworkbook_time.xml" "the workbook is still there"
  no_flags
  run_helper delete "$project" custworkbook_time
  assert_exits 0 "delete removes a workbook"
  assert_contains "$output" "deleted custworkbook_time; what NetSuite had is kept in $project/deleted/custworkbook_time" "delete says where its copy is"
  assert_no_file "$FAKE_ACCOUNT/objects/custworkbook_time.xml" "the workbook is gone"
  assert_file "$project/deleted/custworkbook_time/custworkbook_time.xml" "delete keeps the export"
  assert_file "$project/deleted/custworkbook_time/custworkbook_time.json" "delete keeps the definition"
  assert_no_file "$project/definitions/custworkbook_time.json" "the definition is no longer among the others"
  run_helper delete "$project" custdataset_time
  assert_exits 0 "delete removes a dataset that nothing uses"

  with_saved_workbook
  new_project other
  write_workbook custworkbook_other custdataset_time
  run_helper delete "$project" custworkbook_time
  assert_exits 1 "delete refuses a workbook in the folder of another one"
  assert_contains "$output" "$project is for custworkbook_other; use another folder for custworkbook_time" "where restore could not bring it back"
  project="$FAKE_ACCOUNT/project"
  rm "$FAKE_ACCOUNT/objects/custworkbook_time.xml"
  run_helper delete "$project" custworkbook_time
  assert_exits 1 "delete fails for what is gone already"
  assert_contains "$output" "if somebody else deleted it, restore brings it back; if it should stay gone, remove $project/definitions/custworkbook_time.json and $project/saved/custworkbook_time.*" "delete says what can be done"
}

test_doubts_before_a_delete() {
  with_saved_workbook
  echo custworkbook_time > "$FAKE_ACCOUNT/unchecked"; flag "no export of custworkbook_time"
  run_helper delete "$project" custdataset_time --force
  assert_exits 1 "delete --force needs a doubt that was named before"
  assert_contains "$output" "  neither scripts nor SuiteCloud can read Time (custworkbook_time)" "delete names the workbook it could not check"
  assert_file "$FAKE_ACCOUNT/objects/custdataset_time.xml" "the dataset is still there"
  flag "role sees its own only"
  run_helper delete "$project" custdataset_time --force
  assert_exits 1 "a new doubt is named first as well"
  assert_contains "$output" "  this role only sees its own workbooks" "delete says what it cannot see"
  assert_contains "$output" "  neither scripts nor SuiteCloud can read Time (custworkbook_time)" "together with what it said before"
  run_helper delete "$project" custdataset_time
  assert_exits 1 "without --force a doubt stays one"
  run_helper delete "$project" custdataset_time --force
  assert_exits 0 "delete --force goes on without having checked every workbook"
  assert_contains "$output" "note: deleted although neither scripts nor SuiteCloud can read Time (custworkbook_time)" "delete repeats what it did not know"
  run_helper restore "$project" custdataset_time
  assert_exits 0 "the dataset can be brought back"
  run_helper delete "$project" custdataset_time --force
  assert_exits 1 "after that the doubts have to be named again"
  flag "no network"
  run_helper delete "$project" custdataset_time
  assert_contains "$output" "SuiteCloud could not look into the other workbooks: The request could not be sent." "delete says why it cannot look into a workbook"
}

test_restores() {
  with_saved_workbook
  local before; before="$(saved_objects custworkbook_time custdataset_time)"
  run_helper restore "$project" custworkbook_else
  assert_exits 1 "restore needs an export"
  assert_contains "$output" "there is no export of custworkbook_else in $project/deleted or $project/saved" "restore says where it looked"
  rm "$FAKE_ACCOUNT/objects/custworkbook_time.xml"
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore brings back what somebody else deleted"
  assert_eq "$(saved_objects custworkbook_time custdataset_time)" "$before" "it is what it was at the last deploy"
  run_helper delete "$project" custworkbook_time
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore brings a workbook back"
  assert_contains "$output" "restored custworkbook_time" "restore names it"
  assert_contains "$output" "open it: /app/common/report/custworkbook_time" "restore gives the link"
  assert_contains "$output" 'saved tab "Entries": 2 row(s)' "restore runs the tabs"
  assert_eq "$(saved_objects custworkbook_time custdataset_time)" "$before" "it is what it was, and its dataset was left alone"
  run_helper deploy "$project" --expect Update
  assert_contains "$output" "nothing to deploy" "the restored definition is the saved one"
  run_helper restore "$project" custworkbook_time
  assert_exits 1 "restore refuses what is still there"
  assert_contains "$output" "custworkbook_time is still in NetSuite, and restore only brings back what is gone" "restore says so"
  run_helper delete "$project" custworkbook_time
  flag "export of custdataset_time fails"
  run_helper restore "$project" custworkbook_time
  assert_exits 1 "restore refuses when it cannot tell whether a dataset is gone"
  assert_contains "$output" "custdataset_time may still be in NetSuite, but SuiteCloud cannot export it: An unexpected error has occurred.." "restore passes on why"
  no_flags; flag "no network"
  run_helper restore "$project" custworkbook_time
  assert_exits 1 "restore refuses when it cannot look at all"
  assert_contains "$output" "SuiteCloud did not export anything: The request could not be sent." "restore says why"
  no_flags
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore works once it can"

  run_helper delete "$project" custworkbook_time
  assert_eq "$(ls "$project/deleted" | grep -c '^custworkbook_time')" 3 "another delete does not mix its copy with those before"
  run_helper delete "$project" custdataset_time
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore brings a workbook back whose dataset is gone too"
  assert_contains "$output" "restored custworkbook_time, custdataset_time" "restore names both"
  assert_eq "$(saved_objects custworkbook_time custdataset_time)" "$before" "both are what they were"

  run_helper delete "$project" custworkbook_time
  run_helper delete "$project" custdataset_time
  run_helper restore "$project" custdataset_time
  assert_exits 0 "restore brings a dataset back"
  assert_contains "$output" "saved dataset: 2 row(s)" "restore runs it"
  assert_eq "$(ls "$FAKE_ACCOUNT/objects" | grep -v '^custcollection')" custdataset_time.xml "the workbook that was only there to save it is gone"
  edit custdataset_time '.dataset.name = "Changed"'
  run_helper restore "$project" custworkbook_time
  assert_exits 1 "restore refuses while there are edits"
  assert_contains "$output" "these definitions have edits that are not deployed: custdataset_time" "restore names them"
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore works on a dataset that has changed since"
  assert_contains "$(cat "$FAKE_ACCOUNT/objects/custcollectiontranslations_custdataset_time.xml")" Changed "restore leaves the changed dataset alone"
  run_helper delete "$project" custworkbook_time
  write_workbook custworkbook_other custdataset_time
  run_helper restore "$project" custworkbook_time
  assert_contains "$output" "$project is for custworkbook_other. To restore custworkbook_time, init another folder and copy $project/deleted/custworkbook_time to its deleted/custworkbook_time" "restore does not put two workbooks into a folder, but says how it goes"
  local copy="$project/deleted/custworkbook_time"
  new_project another
  mkdir "$project/deleted" && cp -R "$copy" "$project/deleted/custworkbook_time"
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "that way works"
}

test_newest_copies() {
  with_saved_workbook
  run_helper delete "$project" custworkbook_time
  edit custdataset_time '.dataset.name = "Newer"'
  run_helper preview "$project"
  run_helper deploy "$project" --expect Update
  run_helper delete "$project" custdataset_time
  # A folder that was copied or came out of a repository has the times of then.
  touch -t 202601010000 "$project"/deleted/custdataset_time/*
  run_helper restore "$project" custworkbook_time
  assert_contains "$output" "restoring custworkbook_time, custdataset_time from the export in $project/deleted/custworkbook_time" "restore says which copy it takes"
  assert_contains "$output" "restored custworkbook_time, custdataset_time" "restore brings both back"
  assert_eq "$(jq -r .dataset.name "$project/definitions/custdataset_time.json")" Newer "the dataset in its latest form, not the one it had when the workbook was deleted"

  touch "$project"/deleted/*/*
  edit custworkbook_time '.workbook.name = "Latest"'
  run_helper deploy "$project" --expect Update
  rm "$FAKE_ACCOUNT/objects/custworkbook_time.xml"
  run_helper restore "$project" custworkbook_time
  assert_exits 0 "restore works after somebody else deleted it"
  assert_eq "$(jq -r .workbook.name "$project/definitions/custworkbook_time.json")" Latest "what was saved last counts, not an older delete"
}

main
