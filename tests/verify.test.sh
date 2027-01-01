#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/lib.sh"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
pkg="$tmp/pkg"
js_root="$pkg/FileCabinet/SuiteScripts/CreativePlanning"
for file in RESTlet/cp_saved_search_rl.js RESTlet/cp_file_cabinet_rl.js RESTlet/cp_mr_driver_rl.js RESTlet/cp_email_template_rl.js RESTlet/cp_pdf_template_rl.js RESTlet/cp_workbook_rl.js \
            netsuite_modules/saved-search-serializer/index.js netsuite_modules/file-cabinet/index.js \
            netsuite_modules/email-template/index.js netsuite_modules/pdf-template/index.js netsuite_modules/pdf-template/statement-data.js netsuite_modules/pdf-template/label-data.js netsuite_modules/pdf-template/freemarker-literal.js netsuite_modules/pdf-template/gl-data.js netsuite_modules/pdf-template/billable-lines.js netsuite_modules/pdf-template/freemarker-constructs.js \
            $(sed -n 's#.*CreativePlanning/\(netsuite_modules/workbook-serializer/.*\)</path>.*#\1#p' "$here/../netsuite/restlets/deploy.xml") \
            netsuite_modules/extra/index.js; do
  mkdir -p "$js_root/$(dirname "$file")"
  printf 'define([], function () {});\n// %s\n' "$file" > "$js_root/$file"
done
cp "$here/../netsuite/restlets/verify.sh" "$pkg/verify.sh"
# verify.sh takes its file list from deploy.xml; this one lists an extra module.
sed 's#</files>#    <path>~/FileCabinet/SuiteScripts/CreativePlanning/netsuite_modules/extra/index.js</path>\
    </files>#' "$here/../netsuite/restlets/deploy.xml" > "$pkg/deploy.xml"
export PATH="$here/bin:$PATH" STUB_PACKAGE_DIR="$pkg"

run_verify() { STUB_MODE="$1" bash "$pkg/verify.sh" testalias > "$tmp/out.log" 2>&1; echo $?; }

assert_eq "$(run_verify ok)" 0 "healthy install exits 0"
assert_contains "$(cat "$tmp/out.log")" "all checks passed" "healthy install says so"
assert_not_contains "$(cat "$tmp/out.log")" "FAIL" "healthy install has no FAIL lines"
assert_contains "$(cat "$tmp/out.log")" "PASS deployed netsuite_modules/extra/index.js matches package" "every file in deploy.xml is checked"
assert_contains "$(cat "$tmp/out.log")" "PASS email template: describe template 7" "the email template RESTlet is exercised"
assert_contains "$(cat "$tmp/out.log")" "PASS pdf template: describe template 9" "the PDF template RESTlet is exercised"

assert_contains "$(cat "$tmp/out.log")" "PASS workbook: list the datasets" "the workbook RESTlet is exercised"
assert_contains "$(cat "$tmp/out.log")" "PASS deployed netsuite_modules/workbook-serializer/index.js matches package" "its modules are checked"

assert_eq "$(run_verify no-workbooks)" 1 "an account without the workbook feature exits 1"
assert_eq "$(grep '^FAIL' "$tmp/out.log")" "FAIL workbook: list the datasets" "only the workbook line fails then"

assert_eq "$(run_verify standard-only)" 0 "an account with only standard PDF templates exits 0"
assert_contains "$(cat "$tmp/out.log")" "PASS pdf template: describe template 11" "the describe check falls back to a standard template"

assert_eq "$(run_verify missing-script)" 1 "missing script exits 1"
assert_contains "$(cat "$tmp/out.log")" "FAIL all six scripts installed" "missing script is named"

assert_eq "$(run_verify mismatch)" 1 "changed deployed file exits 1"
assert_contains "$(cat "$tmp/out.log")" "FAIL deployed RESTlet/cp_saved_search_rl.js matches package" "mismatched file is named"

assert_eq "$(run_verify auth-fail)" 1 "unreachable account exits 1"
assert_contains "$(cat "$tmp/out.log")" "couldn't query account 'testalias'" "unreachable account is explained"
assert_not_contains "$(cat "$tmp/out.log")" "PASS" "unreachable account stops before running checks"

bash "$pkg/verify.sh" > "$tmp/out.log" 2>&1
assert_eq "$?" 1 "no alias exits 1"
assert_contains "$(cat "$tmp/out.log")" "usage" "no alias prints usage"

finish
