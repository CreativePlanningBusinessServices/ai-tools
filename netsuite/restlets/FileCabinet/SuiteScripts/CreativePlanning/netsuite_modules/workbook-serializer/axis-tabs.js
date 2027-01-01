/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Pivots and charts to and from the stored form. A chart is a pivot drawn differently: its
 *   category stands where a pivot has rows, and its legend where a pivot has columns.
 */
define(["require", "exports", "./measures.js", "./column-use.js", "./conditions.js", "./losses.js", "./native.js", "./tab-filters.js", "./validation.js", "./workbook-definition.js"], function (require, exports, measures_js_1, column_use_js_1, conditions_js_1, losses_js_1, native_js_1, tab_filters_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.measuresInOrder = exports.readChart = exports.readPivot = exports.writeChart = exports.writePivot = void 0;
    const writePivot = (tab, datasets, where) => {
        const tree = writeAxes(tab.rows, tab.columns, tab, datasets, where);
        refuseTinyLimits(tab, where);
        const definition = (0, validation_js_1.compact)({
            version: 1,
            rowAxis: (0, validation_js_1.compact)({
                dimensionTree: tree.rowRoot,
                sorting: tree.rowSorting,
                compactView: tab.compact || undefined,
                uiSettings: tab.freezeHeaders?.rows ? { headerAlwaysVisible: true } : undefined,
            }),
            columnAxis: (0, validation_js_1.compact)({
                dimensionTree: tree.columnRoot,
                sorting: tree.columnSorting,
                uiSettings: tab.freezeHeaders?.columns ? { headerAlwaysVisible: true } : undefined,
            }),
            ...tree.rest,
        });
        return { definition, format: formatText(tree.measures) };
    };
    exports.writePivot = writePivot;
    const writeChart = (tab, datasets, where) => {
        const tree = writeAxes(tab.category, tab.legend, tab, datasets, where);
        const definition = (0, validation_js_1.compact)({
            version: 1,
            _T_: CHART_NODES[tab.chartType],
            title: { text: tab.title ?? '' },
            subtitle: { text: tab.subtitle ?? '' },
            categoryDef: (0, validation_js_1.compact)({ dimensionTree: tree.rowRoot, axis: { title: { text: tab.categoryTitle ?? '' } }, sorting: tree.rowSorting }),
            legendDef: (0, validation_js_1.compact)({
                dimensionTree: tree.columnRoot,
                axes: tree.measures.map(({ measure }) => ({ title: { text: measure.axisTitle ?? '' } })),
                sorting: tree.columnSorting,
            }),
            series: tree.measures.map(({ id }) => ({ aspects: [(0, native_js_1.node)('ValueAspect', { measureId: id })] })),
            ...tree.rest,
            options: tab.stacking && tab.stacking !== 'none' ? { stacking: tab.stacking } : undefined,
        });
        return { definition, format: formatText(tree.measures) };
    };
    exports.writeChart = writeChart;
    const readPivot = (definition, format, datasets, labelOf, losses) => {
        const rowAxis = (0, native_js_1.childObject)(definition, 'rowAxis');
        const columnAxis = (0, native_js_1.childObject)(definition, 'columnAxis');
        const axes = readAxes(definition, rowAxis, columnAxis, { format, axisTitles: [] }, datasets, labelOf, losses);
        const freeze = (0, validation_js_1.compact)({ rows: frozen(rowAxis), columns: frozen(columnAxis) });
        return (0, validation_js_1.compact)({
            rows: axes.rows,
            columns: axes.columns,
            ...axes.rest,
            compact: rowAxis?.compactView === true || undefined,
            freezeHeaders: Object.keys(freeze).length > 0 ? freeze : undefined,
        });
    };
    exports.readPivot = readPivot;
    const readChart = (definition, format, datasets, labelOf, losses) => {
        const category = (0, native_js_1.childObject)(definition, 'categoryDef');
        const legend = (0, native_js_1.childObject)(definition, 'legendDef');
        const axisTitles = (0, native_js_1.childObjects)(legend, 'axes').map((axis) => labelOf((0, native_js_1.childObject)(axis, 'title')?.text));
        const axes = readAxes(definition, category, legend, { format, axisTitles }, datasets, labelOf, losses);
        const chartType = Object.keys(CHART_NODES).find((name) => CHART_NODES[name] === definition._T_);
        if (!chartType)
            (0, losses_js_1.addLoss)(losses, `the chart type ${String(definition._T_)} was read as column`, definition, '_T_');
        const stacking = (0, native_js_1.childObject)(definition, 'options')?.stacking;
        return (0, validation_js_1.compact)({
            chartType: chartType ?? 'column',
            stacking: stacking === 'normal' || stacking === 'percent' ? stacking : undefined,
            title: labelOf((0, native_js_1.childObject)(definition, 'title')?.text),
            subtitle: labelOf((0, native_js_1.childObject)(definition, 'subtitle')?.text),
            category: axes.rows,
            categoryTitle: labelOf((0, native_js_1.childObject)(category, 'axis', 'title')?.text),
            legend: axes.columns,
            ...axes.rest,
        });
    };
    exports.readChart = readChart;
    const writeAxes = (rows, columns, tab, datasets, where) => {
        let lastId = 0;
        const newId = () => {
            lastId += 1;
            return lastId;
        };
        const [rowName, columnName] = tab.type === 'pivot' ? ['rows', 'columns'] : ['category', 'legend'];
        const writtenRows = rows.map((dimension, index) => writeDimension(dimension, datasets, newId, `${where}.${rowName}[${index}]`));
        const writtenColumns = columns.map((dimension, index) => writeDimension(dimension, datasets, newId, `${where}.${columnName}[${index}]`));
        const measures = (0, measures_js_1.writeMeasures)(tab.measures, datasets, tab.type === 'chart', newId, where);
        const filters = tab.filters.map((filter, index) => ({ id: newId(), expression: (0, tab_filters_js_1.filterExpression)(filter, datasets, `${where}.filters[${index}]`) }));
        const rowRootId = newId();
        const columnRootId = newId();
        const measureFilter = tab.measureFilter && writeMeasureFilter(tab.measureFilter, writtenRows, writtenColumns, rowRootId, columnRootId, measures, datasets, `${where}.measureFilter`);
        const styles = (0, measures_js_1.conditionalStyles)(measures, innermostNodes(writtenRows, rowRootId), innermostNodes(writtenColumns, columnRootId), where);
        return {
            rowRoot: rowTree(writtenRows, rowRootId),
            columnRoot: columnTree(writtenColumns, columnRootId, measures.map(({ id }) => (0, native_js_1.reference)(id))),
            rowSorting: writeSorting(writtenRows, columnRootId, measures, where),
            columnSorting: writeSorting(writtenColumns, rowRootId, measures, where),
            measures,
            rest: (0, validation_js_1.compact)({
                measures: measures.map(({ stored }) => stored),
                filters: filters.length > 0 ? filters : undefined,
                dimensionFilters: measureFilter ? [measureFilter] : undefined,
                styles: styles ?? undefined,
            }),
        };
    };
    const writeDimension = (dimension, datasets, newId, where) => ({
        dimension,
        items: (0, workbook_definition_js_1.itemsOf)(dimension).map((item, index) => {
            const place = 'group' in dimension ? `${where}.group[${index}]` : where;
            const column = (0, column_use_js_1.tabColumn)(datasets, item.column, place);
            const isPart = (0, column_use_js_1.isDateColumn)(column) && item.date !== undefined && item.date !== 'date';
            return { item, id: newId(), expression: (0, column_use_js_1.useExpression)(item, column, place), kind: isPart ? 'integer' : column.kind };
        }),
        id: newId(),
    });
    // The total line of a dimension is a setting of what holds it: the root, or the dimension before it.
    const rowTree = (dimensions, rootId) => {
        const inner = dimensions.reduceRight((child, { dimension, id, items }, index) => {
            const next = dimensions[index + 1]?.dimension;
            return (0, native_js_1.node)('dataDimension', (0, validation_js_1.compact)({
                id,
                children: child ? [child] : undefined,
                totalLineVisibility: next?.total,
                hierarchyExpressionSettings: totalsEachLevel(dimension) ? { internalTotalLinesVisibility: dimension.total } : undefined,
                items: storedItems(items),
            }));
        }, null);
        return (0, native_js_1.node)('section', (0, validation_js_1.compact)({ id: rootId, children: inner ? [inner] : undefined, totalLineVisibility: dimensions[0]?.dimension.total }));
    };
    // In columns the measures are repeated beside a dimension to make its total.
    const columnTree = (dimensions, rootId, measures) => {
        const withTotal = (child, total) => total === 'first' ? [...measures, child] : total === 'last' ? [child, ...measures] : [child];
        const inner = dimensions.reduceRight((child, { dimension, id, items }, index) => {
            const next = dimensions[index + 1]?.dimension;
            return (0, native_js_1.node)('dataDimension', (0, validation_js_1.compact)({
                id,
                children: child ? withTotal(child, next?.total) : measures,
                hierarchyExpressionSettings: totalsEachLevel(dimension) ? { [dimension.total === 'first' ? 'measuresBefore' : 'measuresAfter']: measures } : undefined,
                items: storedItems(items),
            }));
        }, null);
        return (0, native_js_1.node)('section', { id: rootId, children: inner ? withTotal(inner, dimensions[0].dimension.total) : measures });
    };
    const totalsEachLevel = (dimension) => 'totalEachLevel' in dimension && dimension.totalEachLevel === true;
    const storedItems = (items) => items.map(({ item, id, expression }) => (0, validation_js_1.compact)({ id, expression, label: item.label }));
    const nodesOf = (dimensionId) => (0, native_js_1.node)('reportNodePathSelector', { selectors: [(0, native_js_1.node)('descendantOrSelfNodesSelector'), (0, native_js_1.node)('dimensionSelector', { dimension: (0, native_js_1.reference)(dimensionId) })] });
    const rootPath = (rootId) => (0, native_js_1.node)('reportNodePathSelector', { selectors: [(0, native_js_1.node)('dimensionSelector', { dimension: (0, native_js_1.reference)(rootId) })] });
    const innermostNodes = (dimensions, rootId) => nodesOf(dimensions[dimensions.length - 1]?.id ?? rootId);
    const writeSorting = (dimensions, otherRootId, measures, where) => {
        const sorting = dimensions.flatMap(({ dimension, id, items }) => {
            const byMeasure = 'group' in dimension && dimension.sort ? [measureSort(dimension.sort, otherRootId, measures, where)] : [];
            const byItem = items.flatMap(({ item, id: itemId, kind }) => {
                if (item.sort === 'none')
                    return [];
                const rule = item.sort ?? {};
                if (rule.by !== undefined)
                    return [measureSort(rule, otherRootId, measures, where)];
                return [(0, native_js_1.node)('sortByDataDimensionItem', { dataDimensionItem: (0, native_js_1.reference)(itemId), comparator: comparator(kind, rule, item.hierarchy === 'path') })];
            });
            const definition = (sortBy) => (0, native_js_1.node)('sortDefinition', { sortedNodes: nodesOf(id), sortBy });
            // NetSuite's page reads only the first sort of each definition, so the later columns of a group also get one of their own.
            // Scripts apply the definitions one after the other: the one that holds them all has to be the last.
            const laterColumns = byMeasure.length > 0 ? [] : byItem.slice(1).reverse().map((sort) => definition([sort]));
            const sortBy = [...byMeasure, ...byItem];
            return sortBy.length > 0 ? [...laterColumns, definition(sortBy)] : [];
        });
        return sorting.length > 0 ? sorting : undefined;
    };
    const measureSort = (rule, otherRootId, measures, where) => {
        const { id, kind } = comparableMeasure(rule.by ?? '', measures, where, 'sort');
        return (0, native_js_1.node)('sortByMeasure', { dimensionHoldingMeasure: rootPath(otherRootId), measure: (0, native_js_1.reference)(id), comparator: comparator(kind, rule) });
    };
    const comparableMeasure = (name, measures, where, purpose) => {
        const found = measures.find(({ measure }) => measure.id === name);
        if (!found)
            throw new validation_js_1.ValidationError(`${where}: there is no visible measure ${JSON.stringify(name)}`);
        if (found.kind === null)
            throw new validation_js_1.ValidationError(`${where}: NetSuite's editor cannot ${purpose} by a calculated measure; ${purpose} by ${name}'s parts, or make it a formula column in the dataset`);
        return { id: found.id, kind: found.kind };
    };
    const comparator = (kind, rule, isPathText = false) => {
        const direction = (0, validation_js_1.compact)({ desc: rule.descending, nullsLast: rule.blanksLast });
        const text = (0, native_js_1.node)('textComparator', (0, validation_js_1.compact)({ ignoreCase: rule.caseSensitive ? undefined : true, locale: (0, native_js_1.node)('userPreferenceLocaleProvider'), ...direction }));
        if (kind === 'text' || kind === 'multiSelect' || kind === 'longText' || isPathText)
            return text;
        if (kind === 'id')
            return (0, native_js_1.node)('simpleRecordKeyComparator', { internalComparator: (0, native_js_1.node)('numberComparator', direction) });
        if (kind === 'record')
            return (0, native_js_1.node)('recordDisplayValueComparator', { internalComparator: text });
        if (kind === 'period')
            return (0, native_js_1.node)('accountingPeriodRecordComparator', { internalComparator: (0, native_js_1.node)('dateComparator', direction) });
        return (0, native_js_1.node)(COMPARATORS[kind], direction);
    };
    const writeMeasureFilter = (filter, rows, columns, rowRootId, columnRootId, measures, datasets, where) => {
        const target = [...rows, ...columns].find(({ dimension }) => isLimited(dimension, filter));
        if (!target) {
            (0, column_use_js_1.tabColumn)(datasets, filter.column, where);
            const { column, date, weekBased } = filter;
            throw new validation_js_1.ValidationError(`${where}: ${date === undefined ? column : JSON.stringify({ column, date, weekBased })} is not one of the rows or columns of this tab`);
        }
        const inColumns = columns.includes(target);
        const { id, kind } = comparableMeasure(filter.measure, measures, where, 'filter');
        const place = { filteredDimension: nodesOf(target.id), ...(inColumns ? { filteredDimensionInColumns: true } : {}) };
        const otherRootId = inColumns ? rowRootId : columnRootId;
        if ('operator' in filter) {
            return (0, native_js_1.node)('conditionalDimensionFilter', {
                ...place,
                otherAxisStaticDimension: (0, native_js_1.node)('dimensionSelector', { dimension: (0, native_js_1.reference)(otherRootId) }),
                measure: (0, native_js_1.reference)(id),
                predicate: (0, tab_filters_js_1.limitExpression)(filter, kind, where),
            });
        }
        const isTop = 'top' in filter;
        const order = kind === 'currency' ? (0, native_js_1.node)('currencyComparator', (0, validation_js_1.compact)({ desc: isTop || undefined, nullsLast: true })) : comparator(kind, { descending: isTop || undefined, blanksLast: true });
        return (0, native_js_1.node)('limitingDimensionFilter', {
            ...place,
            sortBy: [(0, native_js_1.node)('sortByMeasure', { dimensionHoldingMeasure: rootPath(otherRootId), measure: (0, native_js_1.reference)(id), comparator: order })],
            limit: isTop ? filter.top : filter.bottom,
        });
    };
    // Without a date part, a measure filter on a date goes with the first row or column of that date.
    const isLimited = (dimension, { column, date, weekBased }) => (0, workbook_definition_js_1.itemsOf)(dimension).some((item) => item.column === column && (date === undefined || ((item.date ?? 'date') === date && isInWeeks(item) === isInWeeks({ date, weekBased }))));
    // The day of the week only exists in weeks, so there it makes no difference.
    const isInWeeks = ({ date, weekBased }) => weekBased === true && date !== 'dayOfWeek';
    // All that SuiteCloud says to such a pivot is "A file upload error occurred"; charts, tables and datasets take these numbers.
    // The rules of a hidden measure are not saved.
    const refuseTinyLimits = ({ filters, measureFilter, measures }, where) => {
        const conditions = [
            ...filters.flatMap((filter) => (0, workbook_definition_js_1.conditionsOf)(filter).conditions),
            ...(measureFilter && 'operator' in measureFilter ? [measureFilter] : []),
            ...measures.flatMap(({ hidden, conditionalFormat }) => (hidden ? [] : conditionalFormat?.rules ?? [])),
        ];
        const limits = conditions.filter(({ operator }) => !(0, conditions_js_1.isListOperator)(operator)).flatMap(({ values }) => values);
        const tiny = limits.find((limit) => typeof limit === 'number' && limit !== 0 && Math.abs(limit) < SMALLEST_LIMIT);
        if (tiny !== undefined)
            throw new validation_js_1.ValidationError(`${where}: NetSuite cannot save a comparison with ${String(tiny)} in a pivot; the smallest number it takes is ${SMALLEST_LIMIT}`);
    };
    const formatText = (measures) => JSON.stringify({ view: {}, layoutItem: (0, measures_js_1.numberFormats)(measures) });
    const readAxes = (definition, rowAxis, columnAxis, looks, datasets, labelOf, losses) => {
        const { measures, idOf } = (0, measures_js_1.readMeasures)((0, exports.measuresInOrder)(definition), { ...looks, styles: (0, native_js_1.childObject)(definition, 'styles') }, datasets, labelOf, losses);
        const read = (axis, isColumnAxis) => dimensionChain((0, native_js_1.childObject)(axis, 'dimensionTree'), isColumnAxis).flatMap((held) => {
            const { stored } = held;
            const dimension = (0, losses_js_1.noteLoss)(losses, 'a row or column', () => readDimension(held, (0, native_js_1.childObjects)(axis, 'sorting'), datasets, labelOf, idOf, losses), stored);
            return dimension ? [{ id: stored.id, dimension }] : [];
        });
        const rows = read(rowAxis, false);
        const columns = read(columnAxis, true);
        const filters = (0, native_js_1.childObjects)(definition, 'filters').flatMap((filter) => {
            const result = (0, losses_js_1.noteLoss)(losses, 'a filter', () => (0, tab_filters_js_1.readFilter)(filter.expression, datasets), filter);
            return result ? [result] : [];
        });
        const [limit, ...furtherLimits] = (0, native_js_1.childObjects)(definition, 'dimensionFilters');
        const measureFilter = limit && (0, losses_js_1.noteLoss)(losses, 'the measure filter', () => readMeasureFilter(limit, [...rows, ...columns], idOf), limit);
        furtherLimits.forEach((further) => (0, losses_js_1.addLoss)(losses, 'another measure filter: a definition only takes one', further));
        const dimensionsOf = (axis) => axis.map(({ dimension }) => dimension);
        return { rows: dimensionsOf(rows), columns: dimensionsOf(columns), rest: (0, validation_js_1.compact)({ measures, filters, measureFilter }) };
    };
    // The page shows the measures in the order they have in the tree, which can differ from the one of their own list.
    const measuresInOrder = (definition) => {
        const innermost = (holder) => {
            const inner = (0, native_js_1.childObjects)(holder, 'children').find((child) => child._T_ === 'dataDimension');
            return inner ? innermost(inner) : holder;
        };
        const axis = (0, native_js_1.childObject)(definition, 'columnAxis') ?? (0, native_js_1.childObject)(definition, 'legendDef');
        const shown = (0, native_js_1.childObjects)(innermost((0, native_js_1.childObject)(axis, 'dimensionTree')), 'children').map(({ ref }) => ref);
        const placeOf = ({ id }) => (shown.includes(id) ? shown.indexOf(id) : shown.length);
        return [...(0, native_js_1.childObjects)(definition, 'measures')].sort((one, other) => placeOf(one) - placeOf(other));
    };
    exports.measuresInOrder = measuresInOrder;
    const dimensionChain = (holder, isColumnAxis) => {
        const children = (0, native_js_1.childObjects)(holder, 'children');
        const position = children.findIndex((child) => child._T_ === 'dataDimension');
        if (!holder || position === -1)
            return [];
        const total = isColumnAxis ? (position > 0 ? 'first' : children.length > 1 ? 'last' : undefined) : holder.totalLineVisibility;
        return [{ stored: children[position], total: total === 'first' || total === 'last' ? total : undefined }, ...dimensionChain(children[position], isColumnAxis)];
    };
    const readDimension = ({ stored, total }, sorting, datasets, labelOf, idOf, losses) => {
        const sorts = sorting.filter((definition) => sortedDimension(definition) === stored.id).flatMap((definition) => (0, native_js_1.childObjects)(definition, 'sortBy'));
        const items = (0, native_js_1.childObjects)(stored, 'items').map((item) => {
            const own = sorts.find((sort) => (0, native_js_1.childObject)(sort, 'dataDimensionItem')?.ref === item.id);
            const rule = own && readComparator(own.comparator);
            return (0, validation_js_1.compact)({ ...(0, column_use_js_1.readUse)(item.expression, datasets), label: labelOf(item.label), sort: rule ? (Object.keys(rule).length > 0 ? rule : undefined) : 'none' });
        });
        if (items.length === 0)
            throw new losses_js_1.NotCovered('it shows no column of the dataset');
        const byMeasure = sorts.find((sort) => sort._T_ === 'sortByMeasure');
        const measureRule = byMeasure
            && (0, losses_js_1.noteLoss)(losses, `the sorting of ${items.map(({ column }) => column).join(', ')}`, () => ({ by: idOf(byMeasure.measure), ...readComparator(byMeasure.comparator) }), stored, 'sorts');
        if (items.length !== 1)
            return (0, validation_js_1.compact)({ group: items, total, sort: measureRule });
        const [item] = items;
        return (0, validation_js_1.compact)({ ...item, sort: measureRule ?? item.sort, total, totalEachLevel: hasLevelTotals(stored.hierarchyExpressionSettings) });
    };
    const hasLevelTotals = (settings) => ((0, native_js_1.isNativeObject)(settings) && Object.values(settings).some((total) => (Array.isArray(total) ? total.length > 0 : total))) || undefined;
    const sortedDimension = (definition) => lastSelected((0, native_js_1.childObject)(definition, 'sortedNodes'));
    const lastSelected = (path) => {
        const selectors = (0, native_js_1.childObjects)(path, 'selectors');
        return (0, native_js_1.childObject)(selectors[selectors.length - 1] ?? path, 'dimension')?.ref;
    };
    const readComparator = (value) => {
        const outer = (0, native_js_1.childObject)(value) ?? {};
        const inner = (0, native_js_1.childObject)(outer, 'internalComparator') ?? outer;
        return (0, validation_js_1.compact)({
            descending: inner.desc === true || undefined,
            caseSensitive: (inner._T_ === 'textComparator' && inner.ignoreCase !== true) || undefined,
            blanksLast: inner.nullsLast === true || undefined,
        });
    };
    const readMeasureFilter = (stored, dimensions, idOf) => {
        const limited = dimensions.find(({ id }) => id === lastSelected((0, native_js_1.childObject)(stored, 'filteredDimension')));
        if (!limited)
            throw new losses_js_1.NotCovered('it limits something other than a row or column of the tab');
        const target = limitedColumn(limited.dimension, dimensions.map(({ dimension }) => dimension));
        if (stored._T_ === 'conditionalDimensionFilter')
            return { ...target, measure: idOf(stored.measure), ...(0, tab_filters_js_1.readLimit)(stored.predicate) };
        const [sort] = (0, native_js_1.childObjects)(stored, 'sortBy');
        const limit = (0, native_js_1.numberOf)(stored.limit);
        if (!sort || limit === undefined)
            throw new losses_js_1.NotCovered('it is neither a top or bottom list nor a comparison');
        return { ...target, measure: idOf(sort.measure), ...((0, native_js_1.childObject)(sort, 'comparator')?.desc === true ? { top: limit } : { bottom: limit }) };
    };
    // The full date only needs to be named when another part of that date comes before it.
    const limitedColumn = (limited, all) => {
        const [{ column, date, weekBased }] = (0, workbook_definition_js_1.itemsOf)(limited);
        const found = [(0, validation_js_1.compact)({ column, date, weekBased }), (0, validation_js_1.compact)({ column, date: date ?? 'date', weekBased })].find((target) => all.find((dimension) => isLimited(dimension, target)) === limited);
        if (!found)
            throw new losses_js_1.NotCovered(`it limits the second of two rows or columns that show ${column}`);
        return found;
    };
    const frozen = (axis) => (0, native_js_1.childObject)(axis, 'uiSettings')?.headerAlwaysVisible === true || undefined;
    const SMALLEST_LIMIT = 0.000001;
    const CHART_NODES = { column: 'ColumnChart', bar: 'BarChart', line: 'LineChart', area: 'AreaChart' };
    const COMPARATORS = {
        count: 'numberComparator', integer: 'numberComparator', decimal: 'numberComparator', percent: 'numberComparator', currency: 'weakCurrencyComparator', date: 'dateComparator',
        datetime: 'dateTimeComparator', duration: 'durationComparator', boolean: 'booleanComparator',
    };
});
