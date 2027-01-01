/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Runs a tab straight from its definition. It goes through the same steps as saving it, so
 *   whatever a deploy would refuse is refused here too.
 */
define(["require", "exports", "./dataset-query.js", "./measures.js", "./native.js", "./pivot-results.js", "./validation.js", "./workbook-definition.js", "./workbook-native.js", "./workbook-objects.js"], function (require, exports, dataset_query_js_1, measures_js_1, native_js_1, pivot_results_js_1, validation_js_1, workbook_definition_js_1, workbook_native_js_1, workbook_objects_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.runTab = void 0;
    const runTab = (tab, links, datasetOf, paging, where) => {
        if (tab.type === 'stored')
            throw new validation_js_1.ValidationError(`${where} is "stored", so it can only run as it is saved: GET ?id=<workbook>&run=T&tab=${tab.id}`);
        (0, workbook_native_js_1.tabContent)(tab, links, datasetOf, 0, where);
        if (tab.type === 'table')
            return (0, dataset_query_js_1.runTable)(tab, datasetOf(tab.dataset), paging, where);
        refuseRepeats(tab, where);
        const link = links.find(({ id }) => id === tab.link);
        const datasets = (link ? link.datasets : [tab.dataset ?? '']).map(datasetOf);
        const { tab: runnable, changes } = withoutLimits(tab, datasets, where);
        const definition = (0, native_js_1.childObject)((0, workbook_native_js_1.tabContent)(withLabels(runnable), links, datasetOf, 0, where), 'definition') ?? {};
        const cells = (0, workbook_objects_js_1.runStoredTab)(definition, datasets, link && (0, workbook_native_js_1.writeLink)(link, null, datasetOf, `${where}.link`));
        const measures = tab.measures.filter(({ hidden }) => !hidden).map(({ id }) => ({ name: id, matches: ({ label }) => label === id }));
        const result = (0, pivot_results_js_1.pivotResult)(cells, measures, (fieldId) => fieldId, paging);
        const notes = [...changes, ...unsortedGroups(tab), ...(result.notes ?? [])];
        return { ...result, ...(notes.length > 0 ? { notes } : {}) };
    };
    exports.runTab = runTab;
    // SuiteScript stops with an error that says nothing when two places show the same thing.
    const refuseRepeats = (tab, where) => {
        const places = axesOf(tab).flat().map((dimension) => [...new Set((0, workbook_definition_js_1.itemsOf)(dimension).map(describeUse))]).flat();
        const repeated = places.find((use, index) => places.indexOf(use) !== index);
        if (repeated)
            throw new validation_js_1.ValidationError(`${where}: ${repeated} is in more than one row or column, and SuiteScript cannot run that; the saved tab does work in NetSuite`);
    };
    const unsortedGroups = (tab) => axesOf(tab).flatMap((dimensions) => dimensions.filter((dimension) => 'group' in dimension).slice(1)
        .map((group) => `in NetSuite's page the group ${(0, workbook_definition_js_1.itemsOf)(group).map(describeUse).join(' + ')} is not in order, because the page only sorts the first group of the rows or columns`));
    const axesOf = (tab) => (tab.type === 'pivot' ? [tab.rows, tab.columns] : [tab.category, tab.legend]);
    // Three things that the saved tab can do make SuiteScript stop with an error, so a preview goes without them.
    const withoutLimits = (tab, datasets, where) => {
        const changes = [];
        const comparison = tab.measureFilter && 'operator' in tab.measureFilter ? tab.measureFilter : undefined;
        const compared = tab.measures.find(({ id }) => id === comparison?.measure);
        const isDuration = compared !== undefined && comparison !== undefined && comparison.values.length > 0 && (0, measures_js_1.measureKind)(compared, datasets, tab.type === 'chart', where) === 'duration';
        if (isDuration)
            changes.push('the measureFilter is not applied here, because SuiteScript cannot compare durations; the saved tab applies it');
        const isComparing = comparison !== undefined && !isDuration;
        const runnable = withItems(isDuration ? { ...tab, measureFilter: undefined } : tab, (item) => {
            if (item.hierarchy === 'levels' && item.sort !== 'none' && item.sort?.by === undefined) {
                changes.push(`${item.column} is not in order here, because SuiteScript cannot sort levels by their names; the saved tab is sorted`);
                return { ...item, sort: 'none' };
            }
            if (item.hierarchy === 'path' && isComparing) {
                changes.push(`${item.column} shows names instead of paths here, because SuiteScript cannot combine paths with a measureFilter that compares; the saved tab shows the paths`);
                return { ...item, hierarchy: undefined };
            }
            return item;
        });
        return { tab: runnable, changes };
    };
    // Results carry labels but no ids, so every measure goes by its id, and every row and column by a text.
    const withLabels = (tab) => withItems({ ...tab, measures: tab.measures.map((measure) => ({ ...measure, label: measure.id })) }, (item) => ({ ...item, label: item.label ?? describeUse(item) }));
    const withItems = (tab, change) => {
        const changed = (dimension) => ('group' in dimension ? { ...dimension, group: dimension.group.map(change) } : { ...dimension, ...change(dimension) });
        return tab.type === 'pivot'
            ? { ...tab, rows: tab.rows.map(changed), columns: tab.columns.map(changed) }
            : { ...tab, category: tab.category.map(changed), legend: tab.legend.map(changed) };
    };
    const describeUse = ({ column, date, weekBased, hierarchy, consolidate, convertTo }) => {
        const converted = convertTo && `converted to ${convertTo.currency}${convertTo.date === undefined ? '' : ` on ${convertTo.date}`}`;
        const part = weekBased ? `week-based ${date ?? 'date'}` : date !== 'date' && date;
        const details = [part, hierarchy, consolidate && 'consolidated', converted].filter(Boolean);
        return details.length > 0 ? `${column} (${details.join(', ')})` : column;
    };
});
