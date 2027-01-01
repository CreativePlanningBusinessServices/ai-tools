/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: What SuiteScript can see of a saved workbook: an overview of its tabs, their results, and
 *   the dataset columns they use. NetSuite leaves labels, number formats and some settings out here, so
 *   the full definition comes from the SDF export instead (see workbook-native.ts).
 */
define(["require", "exports", "N/runtime", "N/workbook", "./dataset-definition.js", "./dataset-info.js", "./dataset-query.js", "./conditions.js", "./dates.js", "./draft-query.js", "./n-workbook.js", "./pivot-results.js", "./validation.js", "./workbook-definition.js"], function (require, exports, runtime, workbook, dataset_definition_js_1, dataset_info_js_1, dataset_query_js_1, conditions_js_1, dates_js_1, draft_query_js_1, n_workbook_js_1, pivot_results_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.listed = exports.datasetUsage = exports.pickTab = exports.runSavedTab = exports.loadOverview = void 0;
    const loadOverview = (id) => {
        const { raw, tabs } = loadTabs(id);
        return (0, validation_js_1.compact)({ id, name: String(raw.name ?? ''), description: textOrNothing(raw.description), tabs: tabs.map(tabOverview) });
    };
    exports.loadOverview = loadOverview;
    const runSavedTab = (id, wanted, paging) => {
        const { loaded, tabs } = loadTabs(id);
        const tab = (0, exports.pickTab)(tabs, wanted, id);
        return { tab: { id: tab.id, name: tab.name, type: tab.type }, ...(tab.type === 'table' ? runSavedTable(tab, paging) : runSavedPivot(loaded, tab, paging)) };
    };
    exports.runSavedTab = runSavedTab;
    const pickTab = (tabs, wanted, where) => {
        const names = tabs.map(({ id, name }) => (id ? `${JSON.stringify(name)} (${id})` : JSON.stringify(name))).join(', ');
        if (wanted === undefined && tabs.length === 1)
            return tabs[0];
        if (wanted === undefined)
            throw new validation_js_1.ValidationError(`${where} has several tabs; choose one with "tab": ${names}`);
        const found = tabs.filter(({ id, name }) => id === wanted || name.toLowerCase() === wanted.toLowerCase());
        if (found.length !== 1)
            throw new validation_js_1.ValidationError(`${where} has ${found.length === 0 ? 'no' : 'more than one'} tab ${JSON.stringify(wanted)}; it has: ${names}`);
        return found[0];
    };
    exports.pickTab = pickTab;
    const datasetUsage = (datasetId) => {
        const seesAll = runtime.getCurrentUser().getPermission({ name: ANALYTICS_ADMINISTRATOR }) === runtime.Permission.FULL;
        const usage = { usedBy: [], unchecked: [], ...(seesAll ? {} : { hidden: 'this role only sees its own workbooks and those shared with it, so other people may use the dataset too' }) };
        const startedAt = Date.now();
        workbook.list().map(exports.listed).filter(({ id }) => mayShow(id, datasetId)).forEach(({ id, name }) => {
            const shortage = Date.now() - startedAt > LONGEST_CHECK_MS ? 'time' : runtime.getCurrentScript().getRemainingUsage() < USAGE_RESERVE && 'governance units';
            if (shortage) {
                usage.unchecked.push({ id, name, reason: `not reached before the script ran out of ${shortage}` });
                return;
            }
            try {
                const tabs = loadTabs(id).tabs.filter(({ datasets }) => datasets.includes(datasetId)).map((tab) => (0, validation_js_1.compact)({ id: tab.id, name: tab.name, type: tab.type, columns: columnsUsed(tab, datasetId) }));
                if (tabs.length > 0)
                    usage.usedBy.push({ id, name, tabs });
                if (tabs.some(({ columns }) => columns === undefined))
                    usage.unchecked.push({ id, name, reason: 'scripts cannot tell which of its linked datasets some of its columns come from' });
            }
            catch (error) {
                usage.unchecked.push({ id, name, reason: (0, validation_js_1.messageOf)(error) });
            }
        });
        return usage;
    };
    exports.datasetUsage = datasetUsage;
    // NetSuite's own workbooks only show its own datasets. Those that a script in the account builds can show any.
    const mayShow = (workbookId, datasetId) => datasetId.startsWith('std') || !/^std(?!workbookcustomscript)/i.test(workbookId);
    const loadTabs = (id) => {
        const loaded = loadWorkbook(id);
        const raw = JSON.parse(JSON.stringify(loaded));
        const numberOf = datasetNumbers();
        if (!(0, validation_js_1.isObject)(raw))
            throw new Error('N/workbook returned no JSON for the workbook');
        const read = (list, type) => listOfObjects(list).map((tab) => {
            const datasets = (0, validation_js_1.isObject)(tab.datasetLink) ? listOfObjects(tab.datasetLink.datasets) : listOfObjects([tab.dataset]);
            // NetSuite reports the id of a chart without its prefix; only the charts of its own workbooks have none.
            const tabId = type === 'chart' && id.startsWith('cust') && !String(tab.id).startsWith('custchart') ? `custchart${String(tab.id)}` : String(tab.id);
            return { id: tabId, name: String(tab.name ?? tabId), type, datasets: datasets.map((dataset) => String(dataset.id)), raw: tab, aliasOf: aliasLookup(datasets, numberOf) };
        });
        return { loaded, raw, tabs: [...read(raw.tables, 'table'), ...read(raw.pivots, 'pivot'), ...read(raw.charts, 'chart')] };
    };
    const loadWorkbook = (id) => {
        try {
            return workbook.load({ id });
        }
        catch (error) {
            if (!workbook.list().some((entry) => (0, exports.listed)(entry).id === id))
                throw new validation_js_1.ValidationError(`there is no workbook ${id}, or this role cannot see it`);
            const reason = (0, validation_js_1.messageOf)(error);
            const hint = /unable to load/i.test(reason) ? 'it may be damaged, so see whether it still opens in the UI' : 'that happens with some filters on relative dates or periods, and its SDF export still works';
            throw new validation_js_1.ValidationError(`NetSuite's scripts cannot load ${id} (${reason}); ${hint}`);
        }
    };
    // Linked datasets often have the same columns, so there the name says which dataset it is, as in a definition.
    const aliasLookup = (datasets, numberOf) => {
        const sources = datasets.map(({ id, columns }) => ({
            id: String(id),
            aliases: new Map(listOfObjects(columns).map((column) => [(0, dataset_definition_js_1.columnFromLoaded)(column).field ?? String(column.fieldId), String(column.alias)])),
        }));
        return (fieldId, datasetNumber) => {
            if (sources.length === 1)
                return sources[0].aliases.get(fieldId) ?? fieldId;
            // Scripts cannot run every dataset, so one may have no number; then it is the one that is left.
            const unnumbered = sources.filter(({ id }) => numberOf(id) === undefined);
            const source = sources.find(({ id }) => numberOf(id) === datasetNumber) ?? (unnumbered.length === 1 ? unnumbered[0] : undefined);
            return source ? `${source.id}.${source.aliases.get(fieldId) ?? fieldId}` : fieldId;
        };
    };
    const datasetNumbers = () => {
        const known = new Map();
        return (datasetId) => {
            if (!known.has(datasetId))
                known.set(datasetId, (0, dataset_info_js_1.datasetNumber)(datasetId));
            return known.get(datasetId);
        };
    };
    const tabOverview = ({ id, name, type, datasets, raw, aliasOf }) => {
        const base = { id, name, type, datasets };
        if (type === 'table')
            return { ...base, columns: listOfObjects(raw.columns).map(describeTableColumn) };
        const [rowAxis, columnAxis] = axesOf(raw);
        const filters = listOfObjects(raw.filterExpressions).map((filter) => (0, pivot_results_js_1.expressionText)(filter, aliasOf));
        const measureFilters = listOfObjects(raw.aggregationFilters).map((filter) => measureFilterText(filter, aliasOf));
        const common = {
            measures: measuresOf(raw).map((measure) => (0, pivot_results_js_1.measureName)(measure, aliasOf)),
            ...(filters.length > 0 ? { filters } : {}),
            ...(measureFilters.length > 0 ? { measureFilter: measureFilters.join('; ') } : {}),
        };
        const [first, second] = [dimensionsOf(rowAxis, aliasOf), dimensionsOf(columnAxis, aliasOf)];
        if (type === 'pivot')
            return { ...base, rows: first, columns: second, ...common };
        return (0, validation_js_1.compact)({ ...base, chartType: String(raw.type).toLowerCase(), title: textOrNothing(raw.title), category: first, legend: second, ...common });
    };
    const axesOf = (raw) => [(0, validation_js_1.isObject)(raw.category) ? raw.category : raw.rowAxis, (0, validation_js_1.isObject)(raw.legend) ? raw.legend : raw.columnAxis];
    const dimensionsOf = (axis, aliasOf) => {
        const labels = [];
        const visit = (holder) => {
            if (!(0, validation_js_1.isObject)(holder))
                return;
            if (Array.isArray(holder.items))
                labels.push(listOfObjects(holder.items).map(({ expression }) => (0, pivot_results_js_1.expressionText)(expression, aliasOf)).join(' + '));
            visit(listOfObjects(holder.children).find(({ items }) => Array.isArray(items)));
        };
        visit((0, validation_js_1.isObject)(axis) ? axis.root : undefined);
        return labels;
    };
    // NetSuite's own charts name their measures in the series only.
    const measuresOf = (raw) => {
        const inAxes = axisMeasures(raw);
        return inAxes.length > 0 ? inAxes : listOfObjects(raw.series).flatMap(({ aspects }) => listOfObjects(aspects).map(({ measure }) => measure)).filter(validation_js_1.isObject);
    };
    const axisMeasures = (raw) => {
        const found = new Map();
        const visit = (holder) => {
            listOfObjects((0, validation_js_1.isObject)(holder) ? holder.children : []).forEach((child) => {
                if (Array.isArray(child.children))
                    visit(child);
                else
                    found.set(child.id, child);
            });
        };
        axesOf(raw).forEach((axis) => visit((0, validation_js_1.isObject)(axis) ? axis.root : undefined));
        return [...found.values()];
    };
    const measureFilterText = (filter, aliasOf) => {
        if ((0, validation_js_1.isObject)(filter.predicate))
            return `${(0, pivot_results_js_1.measureName)((0, validation_js_1.isObject)(filter.measure) ? filter.measure : {}, aliasOf)}: ${(0, pivot_results_js_1.expressionText)(filter.predicate, aliasOf)}`;
        const [sort] = listOfObjects(filter.sortBys);
        const isTop = (0, validation_js_1.isObject)(sort?.sort) && sort.sort.ascending === false;
        return `${isTop ? 'top' : 'bottom'} ${String(filter.limit)} by ${(0, pivot_results_js_1.measureName)((0, validation_js_1.isObject)(sort?.measure) ? sort.measure : {}, aliasOf)}`;
    };
    const runSavedPivot = (loaded, { id, type, raw, aliasOf }, paging) => {
        const saved = measuresOf(raw);
        const names = (0, dataset_query_js_1.uniqueNames)(saved.map((measure) => (0, pivot_results_js_1.measureName)(measure, aliasOf)));
        const measures = saved.map(({ id: measureId }, index) => ({ name: names[index], matches: (candidate) => candidate.id === measureId }));
        const cells = type === 'pivot' ? runLoadedPivot(loaded, id) : runChart(loaded, String(raw.id), axisMeasures(raw).length > 0);
        return (0, pivot_results_js_1.pivotResult)(cells, measures, aliasOf, paging);
    };
    const runLoadedPivot = (loaded, id) => {
        const sources = datasetsOf(loadedTab(loaded.pivots, id)).map((source) => (0, dataset_info_js_1.withReadableCriteria)(source));
        return (0, n_workbook_js_1.pivotCells)(() => loaded.runPivot({ id }), () => hintFor(sources));
    };
    const runChart = (loaded, id, hasMeasuresInLegend) => {
        const chart = loadedTab(loaded.charts, id);
        const sources = datasetsOf(chart).map((source) => (0, dataset_info_js_1.withReadableCriteria)(source));
        const { category, legend } = chart;
        const axis = (root, sortDefinitions = []) => (0, n_workbook_js_1.build)('createPivotAxis', { root, ...(sortDefinitions.length > 0 ? { sortDefinitions } : {}) });
        const measures = chart.series.flatMap(({ aspects }) => aspects.map(({ measure }) => measure));
        return (0, n_workbook_js_1.runPivot)({
            ...(chart.datasetLink ? { datasetLink: chart.datasetLink } : { dataset: chart.dataset }),
            rowAxis: axis(category.root ?? workbook.createSection({ children: [] }), category.sortDefinitions),
            columnAxis: hasMeasuresInLegend ? axis(legend.root, legend.sortDefinitions) : axis(withMeasures(legend.root, measures)),
            ...(chart.filterExpressions?.length > 0 ? { filterExpressions: chart.filterExpressions } : {}),
            ...(chart.aggregationFilters?.length > 0 ? { aggregationFilters: chart.aggregationFilters } : {}),
        }, () => hintFor(sources));
    };
    const hintFor = (sources) => (0, draft_query_js_1.missingPeriodsHint)(sources.map((source) => (0, dataset_info_js_1.savedDefinition)(source).definition)) ?? UNEXPECTED_HINT;
    const loadedTab = (tabs, id) => {
        const found = tabs.find((candidate) => String(candidate.id) === id);
        if (!found)
            throw new Error(`N/workbook has no tab ${id}`);
        return found;
    };
    // The typings do not give pivots a link.
    const datasetsOf = (tab) => {
        const link = Reflect.get(tab, 'datasetLink');
        return isDatasetLink(link) ? link.datasets : [tab.dataset];
    };
    const isDatasetLink = (value) => (0, validation_js_1.isObject)(value) && Array.isArray(value.datasets);
    const withMeasures = (part, measures) => {
        const inner = part?.children.find((child) => 'items' in child);
        const children = inner ? [withMeasures(inner, measures)] : measures;
        return part && 'items' in part ? (0, n_workbook_js_1.build)('createDataDimension', { items: part.items, children }) : (0, n_workbook_js_1.build)('createSection', { children });
    };
    const runSavedTable = ({ datasets, raw }, paging) => {
        const info = (0, dataset_info_js_1.loadDatasetInfo)(datasets[0]);
        const columnNamed = (alias) => info.columns.find((column) => column.alias === alias);
        const columns = listOfObjects(raw.columns).map((column) => readTableColumn(column, columnNamed(column.datasetColumnAlias)));
        const result = (0, dataset_query_js_1.runWorkingColumns)(info, columns, paging);
        const guesses = columns.filter(({ column, filter }) => chosenIn(filter, columnNamed(column)).length > 0).map(({ column, filter }) => `${column} as ${filter?.compare === undefined ? 'internal ids' : `${filter.compare}s`}`);
        if (result.totalRecords > 0 || guesses.length === 0)
            return result;
        const note = `nothing was found. Scripts do not say what a filter on records compares, so it was taken on ${guesses.join(' and on ')}; the SDF export does say it`;
        return { ...result, notes: [...(result.notes ?? []), note] };
    };
    // One column that this format does not cover leaves the others readable.
    const describeTableColumn = (raw) => {
        try {
            return readTableColumn(raw);
        }
        catch (error) {
            if (!(error instanceof validation_js_1.ValidationError))
                throw error;
            return { column: String(raw.datasetColumnAlias), problem: error.message };
        }
    };
    const readTableColumn = (raw, column) => {
        const alias = String(raw.datasetColumnAlias);
        const shown = readContext((0, validation_js_1.isObject)(raw.fieldContext) ? raw.fieldContext : {}, alias, column);
        return (0, validation_js_1.compact)({
            column: alias,
            label: textOrNothing(raw.label),
            width: typeof raw.width === 'number' ? raw.width : undefined,
            ...shown,
            sort: (0, validation_js_1.isObject)(raw.sort) ? readSort(raw.sort) : undefined,
            filter: (0, validation_js_1.isObject)(raw.condition) ? withCompared(readTableFilter(raw.condition, alias, column), column, shown.show === 'path') : undefined,
        });
    };
    // Scripts do not say that a filter compares names or paths. Where internal ids are numbers, any other text has to be one.
    const withCompared = (filter, column, showsPaths) => {
        const names = chosenIn(filter, column).filter((value) => typeof value === 'string');
        if (!filter || column?.hasTextKeys !== false || names.length === 0)
            return filter;
        const { match, conditions } = (0, workbook_definition_js_1.conditionsOf)(filter);
        const named = conditions.map(({ operator, values }) => ({ operator, values: values.map((value) => (typeof value === 'number' ? String(value) : value)) }));
        const compare = showsPaths || names.some((name) => name.includes(PATH_DELIMITER)) ? 'path' : 'name';
        return { ...(named.length === 1 ? named[0] : match === 'all' ? { all: named } : { any: named }), caseSensitive: filter.caseSensitive, compare };
    };
    // The records that a filter picks, by whatever it compares.
    const chosenIn = (filter, column) => {
        const conditions = filter && column && (0, dataset_info_js_1.isLookup)(column) ? (0, workbook_definition_js_1.conditionsOf)(filter).conditions : [];
        return conditions.filter(({ operator }) => conditions_js_1.LIST_OPERATORS.includes(operator)).flatMap(({ values }) => values.filter((value) => typeof value === 'string' || typeof value === 'number'));
    };
    const readContext = ({ name, parameters }, alias, column) => {
        switch (name) {
            case 'HIERARCHY':
                return { show: 'path' };
            case 'IDENTIFIER':
                return column && (0, dataset_info_js_1.isLookup)(column) ? { show: 'id' } : {};
            case 'CONSOLIDATED':
            case 'CURRENCY_CONSOLIDATED':
                return { consolidate: true };
            case 'CONVERTED':
                return { convertTo: readConversion((0, validation_js_1.isObject)(parameters) ? parameters : {}, alias) };
            default:
                if (name === undefined || PLAIN_CONTEXTS.some((plain) => plain === name))
                    return {};
                throw new validation_js_1.ValidationError(`${alias} is shown as ${String(name)}, which this format does not cover`);
        }
    };
    const readConversion = ({ currencyId, date }, alias) => {
        // The page only offers today or a fixed date.
        if ((0, validation_js_1.isObject)(date) && date.dateId !== 'TODAY')
            throw new validation_js_1.ValidationError(`${alias} is converted at the rate of ${JSON.stringify(date)}, a relative date that this format does not cover`);
        return (0, validation_js_1.compact)({ currency: Number(currencyId), date: typeof date === 'string' ? (0, dates_js_1.accountTextToIso)(date) : undefined });
    };
    const readSort = ({ ascending, nullsLast, caseSensitive }) => (0, validation_js_1.compact)({ descending: ascending === false || undefined, blanksLast: nullsLast === true || undefined, caseSensitive: caseSensitive === true || undefined });
    const readTableFilter = (raw, alias, column) => {
        const filters = listOfObjects(raw.filters);
        const conditions = filters.map(({ operator: name, values }) => {
            const operator = conditions_js_1.OPERATORS.find((candidate) => candidate === name);
            if (!operator)
                throw new validation_js_1.ValidationError(`the filter on ${alias} has a condition that this format does not cover (${String(name)})`);
            const isText = (value) => column?.kind === 'text' && typeof value === 'string';
            return (0, conditions_js_1.withPlainEmptiness)({ operator, values: (Array.isArray(values) ? values : []).map((value) => (isText(value) ? value : (0, dataset_definition_js_1.valueFromLoaded)(value, operator))) });
        });
        if (conditions.length === 0)
            return undefined;
        const caseSensitive = (conditions.some(conditions_js_1.comparesText) && filters.some((filter) => filter.caseSensitive === true)) || undefined;
        if (conditions.length === 1)
            return (0, validation_js_1.compact)({ ...conditions[0], caseSensitive });
        return (0, validation_js_1.compact)(raw.operator === 'OR' ? { any: conditions, caseSensitive } : { all: conditions, caseSensitive });
    };
    const columnsUsed = ({ type, raw, datasets, aliasOf }, datasetId) => {
        if (type === 'table')
            return [...new Set(listOfObjects(raw.columns).map(({ datasetColumnAlias }) => String(datasetColumnAlias)))];
        const { dataset: _dataset, datasetLink, ...definition } = raw;
        const isLinked = (0, validation_js_1.isObject)(datasetLink);
        const names = [...new Set(fieldNames([definition, isLinked ? datasetLink.expressions : []], aliasOf))];
        if (!isLinked)
            return names;
        if (names.some((name) => !datasets.some((id) => name.startsWith(`${id}.`))))
            return undefined;
        return names.filter((name) => name.startsWith(`${datasetId}.`)).map((name) => name.slice(datasetId.length + 1));
    };
    const fieldNames = (value, aliasOf) => {
        if (Array.isArray(value))
            return value.flatMap((item) => fieldNames(item, aliasOf));
        if (!(0, validation_js_1.isObject)(value))
            return [];
        return value.functionId === 'FIELD' ? [(0, pivot_results_js_1.expressionText)(value, aliasOf)] : Object.values(value).flatMap((item) => fieldNames(item, aliasOf));
    };
    const listed = (entry) => {
        const raw = JSON.parse(JSON.stringify(entry));
        const { id, name, description } = (0, validation_js_1.isObject)(raw) ? raw : {};
        return (0, validation_js_1.compact)({ id: String(id), name: String(name ?? ''), description: textOrNothing(description) });
    };
    exports.listed = listed;
    const listOfObjects = (value) => (Array.isArray(value) ? value.filter(validation_js_1.isObject) : []);
    const textOrNothing = (value) => (typeof value === 'string' && value !== '' ? value : undefined);
    const ANALYTICS_ADMINISTRATOR = 'ADMI_ANALYTICS';
    const PATH_DELIMITER = ' : ';
    // Ways to show a value that need no mention: a record by its name, an amount in its own currency.
    const PLAIN_CONTEXTS = ['DEFAULT', 'DISPLAY', 'NONE', 'RAW', 'UNCONSOLIDATED'];
    // Enough for the delete, save and logging that may follow the check; a RESTlet is stopped after five minutes.
    const USAGE_RESERVE = 200;
    const LONGEST_CHECK_MS = 200_000;
    const UNEXPECTED_HINT = 'that happens when its filters compare with a decimal or a duration, with levels sorted by name, with paths beside a measure filter that compares, with one column in two places, with some calculated measures, and with formulas that fail on some of the rows. Pull the workbook and run its definition instead, or open it in the UI';
});
