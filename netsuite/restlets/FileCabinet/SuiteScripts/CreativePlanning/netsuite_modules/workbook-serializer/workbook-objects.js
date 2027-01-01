/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Runs a pivot or chart straight from its stored form by building the N/workbook objects for
 *   it, so a tab can be tried before anything is saved. A chart runs as the pivot it is drawn from.
 */
define(["require", "exports", "N/datasetLink", "N/workbook", "./dataset-definition.js", "./dataset-info.js", "./dates.js", "./draft-query.js", "./n-workbook.js", "./native.js"], function (require, exports, datasetLink, workbook, dataset_definition_js_1, dataset_info_js_1, dates_js_1, draft_query_js_1, n_workbook_js_1, native_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.runStoredTab = void 0;
    const runStoredTab = (definition, datasets, link) => {
        const parts = { datasets, columns: new Set(), measures: new Map(), items: new Map(), dimensions: new Map() };
        (0, native_js_1.childObjects)(definition, 'measures').forEach((measure) => measureOf(measure, parts));
        const rowAxis = (0, native_js_1.childObject)(definition, 'rowAxis') ?? (0, native_js_1.childObject)(definition, 'categoryDef');
        const columnAxis = (0, native_js_1.childObject)(definition, 'columnAxis') ?? (0, native_js_1.childObject)(definition, 'legendDef');
        // Sorts and filters refer to parts of both trees, so the trees come first.
        const rowRoot = buildTree((0, native_js_1.childObject)(rowAxis, 'dimensionTree') ?? {}, parts);
        const columnRoot = buildTree((0, native_js_1.childObject)(columnAxis, 'dimensionTree') ?? {}, parts);
        const pivotOptions = {
            ...(link ? { datasetLink: buildLink(link, parts) } : { dataset: datasets[0].source() }),
            rowAxis: (0, n_workbook_js_1.build)('createPivotAxis', { root: rowRoot, ...whenAny('sortDefinitions', (0, native_js_1.childObjects)(rowAxis, 'sorting').map((sort) => buildSortDefinition(sort, parts))) }),
            columnAxis: (0, n_workbook_js_1.build)('createPivotAxis', { root: columnRoot, ...whenAny('sortDefinitions', (0, native_js_1.childObjects)(columnAxis, 'sorting').map((sort) => buildSortDefinition(sort, parts))) }),
            ...whenAny('filterExpressions', (0, native_js_1.childObjects)(definition, 'filters').map((filter) => scriptValue(filter.expression, parts))),
            ...whenAny('aggregationFilters', (0, native_js_1.childObjects)(definition, 'dimensionFilters').map((filter) => buildAggregationFilter(filter, parts))),
        };
        return (0, n_workbook_js_1.runPivot)(pivotOptions, () => {
            const formulaHint = (0, dataset_info_js_1.failedFormulaHint)(datasets, [...parts.columns]);
            return (0, draft_query_js_1.missingPeriodsHint)(datasets.map(({ definition: saved }) => saved)) ?? (formulaHint === undefined ? UNEXPECTED_HINT : `${formulaHint}. Otherwise ${UNEXPECTED_HINT}`);
        });
    };
    exports.runStoredTab = runStoredTab;
    const whenAny = (name, list) => (list.length > 0 ? { [name]: list } : {});
    const buildTree = (stored, parts) => {
        const children = (0, native_js_1.childObjects)(stored, 'children').map((child) => (child.ref === undefined ? buildTree(child, parts) : parts.measures.get(child.ref)));
        const totalLine = stored.totalLineVisibility === 'first' ? 'FIRST_LINE' : stored.totalLineVisibility === 'last' ? 'LAST_LINE' : 'HIDDEN';
        const built = stored._T_ === 'dataDimension'
            ? (0, n_workbook_js_1.build)('createDataDimension', { items: (0, native_js_1.childObjects)(stored, 'items').map((item) => buildItem(item, parts)), children, totalLine })
            : (0, n_workbook_js_1.build)('createSection', { children, totalLine });
        parts.dimensions.set(stored.id, built);
        return built;
    };
    const buildItem = (stored, parts) => {
        const item = (0, n_workbook_js_1.build)('createDataDimensionItem', { expression: scriptValue(stored.expression, parts), ...labelOf(stored) });
        parts.items.set(stored.id, item);
        return item;
    };
    // A formula holds copies of the measures it uses; everything else points to one by id.
    const measureOf = (stored, parts) => {
        if (stored.ref !== undefined)
            return parts.measures.get(stored.ref);
        const measure = buildMeasure(stored, parts);
        parts.measures.set(stored.id, measure);
        return measure;
    };
    const buildMeasure = (stored, parts) => {
        const label = labelOf(stored);
        if (stored.expressions !== undefined)
            return (0, n_workbook_js_1.build)('createDataMeasure', { aggregation: 'COUNT_DISTINCT', expressions: scriptValue(stored.expressions, parts), ...label });
        const expression = scriptValue(stored.expression, parts);
        return stored._T_ === 'calculatedMeasure'
            ? (0, n_workbook_js_1.build)('createCalculatedMeasure', { expression, ...label })
            : (0, n_workbook_js_1.build)('createDataMeasure', { aggregation: String(stored.aggregation).toUpperCase(), expression, ...label });
    };
    const labelOf = ({ label }) => (typeof label === 'string' ? { label } : {});
    const buildLink = (stored, parts) => {
        const linked = (0, native_js_1.childList)(stored, 'datasets').flatMap((id) => parts.datasets.find((candidate) => candidate.id === id) ?? []);
        const fieldIn = (pair, id) => (Array.isArray(pair) ? pair : []).map((field) => (0, native_js_1.childObject)(field, 'args') ?? {}).find((args) => args.dataSourceId === id) ?? {};
        return datasetLink.create({
            id: 'custdslink_preview',
            datasets: linked.map(({ source }) => source()),
            expressions: (0, native_js_1.childList)((0, native_js_1.childObject)(stored, 'mapping'), 'expressions').map((pair) => linked.map(({ id }) => fieldOf(fieldIn(pair, id), parts))),
        });
    };
    const buildSortDefinition = (stored, parts) => (0, n_workbook_js_1.build)('createSortDefinition', { selector: buildSelector((0, native_js_1.childObject)(stored, 'sortedNodes'), parts), sortBys: (0, native_js_1.childObjects)(stored, 'sortBy').map((sort) => buildSort(sort, parts)) });
    const buildSort = (stored, parts) => {
        const outer = (0, native_js_1.childObject)(stored, 'comparator') ?? {};
        const comparator = (0, native_js_1.childObject)(outer, 'internalComparator') ?? outer;
        const sort = (0, n_workbook_js_1.build)('createSort', {
            ascending: comparator.desc !== true,
            nullsLast: comparator.nullsLast === true,
            ...(comparator._T_ === 'textComparator' ? { caseSensitive: comparator.ignoreCase !== true } : {}),
        });
        if (stored._T_ !== 'sortByMeasure')
            return (0, n_workbook_js_1.build)('createSortByDataDimensionItem', { item: parts.items.get((0, native_js_1.childObject)(stored, 'dataDimensionItem')?.ref), sort });
        return (0, n_workbook_js_1.build)('createSortByMeasure', { measure: measureOf((0, native_js_1.childObject)(stored, 'measure') ?? {}, parts), otherAxisSelector: buildSelector((0, native_js_1.childObject)(stored, 'dimensionHoldingMeasure'), parts), sort });
    };
    const buildAggregationFilter = (stored, parts) => {
        const row = stored.filteredDimensionInColumns !== true;
        const filtered = buildSelector((0, native_js_1.childObject)(stored, 'filteredDimension'), parts);
        if (stored._T_ === 'limitingDimensionFilter') {
            return (0, n_workbook_js_1.build)('createLimitingFilter', { row, filteredNodesSelector: filtered, limit: (0, native_js_1.numberOf)(stored.limit), sortBys: (0, native_js_1.childObjects)(stored, 'sortBy').map((sort) => buildSort(sort, parts)) });
        }
        const other = (0, n_workbook_js_1.build)('createPathSelector', { elements: [buildSelector((0, native_js_1.childObject)(stored, 'otherAxisStaticDimension'), parts)] });
        return (0, n_workbook_js_1.build)('createConditionalFilter', {
            row,
            rowSelector: row ? filtered : other,
            columnSelector: row ? other : filtered,
            measure: measureOf((0, native_js_1.childObject)(stored, 'measure') ?? {}, parts),
            predicate: scriptValue(stored.predicate, parts),
        });
    };
    const buildSelector = (stored, parts) => {
        if (stored?._T_ === 'reportNodePathSelector')
            return (0, n_workbook_js_1.build)('createPathSelector', { elements: (0, native_js_1.childObjects)(stored, 'selectors').map((selector) => buildSelector(selector, parts)) });
        if (stored?._T_ === 'dimensionSelector')
            return (0, n_workbook_js_1.build)('createDimensionSelector', { dimension: parts.dimensions.get((0, native_js_1.childObject)(stored, 'dimension')?.ref) });
        return workbook.DescendantOrSelfNodesSelector;
    };
    // ============ Expressions ============
    const scriptValue = (value, parts) => {
        if (Array.isArray(value))
            return value.map((item) => scriptValue(item, parts));
        if (typeof value === 'number')
            return numberConstant(value);
        if (typeof value === 'string')
            return (0, n_workbook_js_1.build)('createConstant', { constant: value, type: 'TEXT' });
        if (typeof value === 'boolean')
            return (0, n_workbook_js_1.build)('createConstant', { constant: value, type: 'BOOLEAN' });
        if (!(0, native_js_1.isNativeObject)(value))
            return undefined;
        return typeof value.function === 'string' ? expressionOf(value.function, (0, native_js_1.childObject)(value, 'args') ?? {}, parts) : literal(value);
    };
    const expressionOf = (name, args, parts) => {
        if (name === 'field')
            return fieldOf(args, parts);
        if (name === 'measureValue')
            return (0, n_workbook_js_1.createExpression)('MEASURE_VALUE', { measure: measureOf((0, native_js_1.childObject)(args, 'measure') ?? {}, parts) });
        if (name === 'dateTimeProperty') {
            return (0, n_workbook_js_1.createExpression)('DATE_TIME_PROPERTY', {
                dateTime: scriptValue(args.dateTime, parts),
                property: DATE_PROPERTIES[String(args.property)],
                hierarchy: args.hierarchy === 'week' ? 'WEEK_BASED' : 'MONTH_BASED',
            });
        }
        const known = FUNCTIONS[name];
        if (!known)
            throw new Error(`no N/workbook expression for ${name}`);
        const parameters = Object.keys(args).map((key) => [known.names?.[key] ?? key, PLAIN_ARGUMENTS.includes(key) ? String(args[key]).toUpperCase() : scriptValue(args[key], parts)]);
        return (0, n_workbook_js_1.createExpression)(known.id, Object.fromEntries(parameters));
    };
    const fieldOf = (args, parts) => {
        const dataset = parts.datasets.find((candidate) => candidate.id === args.dataSourceId);
        const column = dataset?.columns.find((candidate) => candidate.uniqueId === args.fieldId);
        if (!dataset || !column)
            throw new Error(`no column for ${String(args.dataSourceId)} ${String(args.fieldId)}`);
        parts.columns.add(column);
        return dataset.source().getExpressionFromColumn({ alias: column.alias });
    };
    const literal = (value) => {
        switch (value._T_) {
            case 'localDate':
                return (0, n_workbook_js_1.build)('createConstant', { constant: (0, dates_js_1.isoToAccountText)((0, dates_js_1.storedMsToIsoDate)((0, native_js_1.numberOf)(value.ms) ?? 0)), type: 'DATE' });
            case 'localDateTime':
                return (0, n_workbook_js_1.build)('createConstant', { constant: (0, dates_js_1.isoToAccountText)((0, dates_js_1.storedMsToIsoDateTime)((0, native_js_1.numberOf)(value.ms) ?? 0)), type: 'DATE_TIME' });
            case 'simpleRecordKey':
                return (0, n_workbook_js_1.build)('createConstant', { constant: (0, n_workbook_js_1.build)('createSimpleRecordKey', { key: value.value }) });
            case 'stringBasedHierarchyIdentifier':
                return value.id;
            case 'currency':
                return numberConstant((0, native_js_1.numberOf)(value.amount) ?? 0);
            default:
                throw new Error(`no N/workbook constant for ${String(value._T_)}`);
        }
    };
    // N/workbook only takes whole numbers, so a decimal becomes a division; more than 15 digits would not be exact.
    const numberConstant = (value) => {
        if (Number.isInteger(value))
            return (0, n_workbook_js_1.build)('createConstant', { constant: value, type: 'INTEGER' });
        const [whole, decimals] = (0, dataset_definition_js_1.decimalText)(Math.abs(value)).split('.');
        const divisor = 10 ** Math.min(decimals.length, Math.max(0, 15 - whole.length));
        return (0, n_workbook_js_1.createExpression)('DIVIDE', { operand1: numberConstant(Math.round(value * divisor)), operand2: numberConstant(divisor) });
    };
    const UNEXPECTED_HINT = 'leave out its filters, sorts and measures one by one to find the part; a saved tab can do some things that scripts cannot, so it may still work in the UI';
    const OPERANDS = { a: 'operand1', b: 'operand2' };
    const FUNCTIONS = {
        and: { id: 'AND' },
        or: { id: 'OR' },
        not: { id: 'NOT', names: { a: 'expression' } },
        isNull: { id: 'IS_NULL', names: { a: 'expression' } },
        equals: { id: 'EQUALS', names: OPERANDS },
        compare: { id: 'COMPARE', names: OPERANDS },
        between: { id: 'BETWEEN' },
        anyOf: { id: 'ANY_OF' },
        childOf: { id: 'CHILD_OF' },
        inRange: { id: 'IN_RANGE' },
        dateRangeSelectorId: { id: 'DATE_RANGE_SELECTOR_ID' },
        dateSelectorId: { id: 'DATE_SELECTOR_ID' },
        truncateDateTime: { id: 'TRUNCATE_DATE_TIME' },
        plus: { id: 'PLUS', names: OPERANDS },
        minus: { id: 'MINUS', names: OPERANDS },
        multiply: { id: 'MULTIPLY', names: OPERANDS },
        divide: { id: 'DIVIDE', names: OPERANDS },
        simpleConsolidate: { id: 'SIMPLE_CONSOLIDATE' },
        currencyConversion: { id: 'CURRENCY_CONVERSION' },
        hierarchy: { id: 'HIERARCHY' },
        hierarchyToText: { id: 'HIERARCHY_TO_TEXT' },
        recordDisplayValue: { id: 'RECORD_DISPLAY_VALUE' },
        recordKey: { id: 'RECORD_KEY' },
        lambdaArgument: { id: 'LAMBDA' },
    };
    const PLAIN_ARGUMENTS = ['comparisonType', 'unit'];
    const DATE_PROPERTIES = { year: 'YEAR', quarter: 'QUARTER', month: 'MONTH', day: 'DAY_OF_MONTH', dayOfWeek: 'DAY_OF_WEEK', datetime: 'DATE' };
});
