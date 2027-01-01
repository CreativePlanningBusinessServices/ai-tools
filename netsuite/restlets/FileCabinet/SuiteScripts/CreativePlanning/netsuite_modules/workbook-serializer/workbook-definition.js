/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: The JSON definition of a workbook: its table, pivot and chart tabs. It offers what the
 *   Analytics workbook editor can show and nothing else, because a workbook with anything else in it
 *   saves fine and then fails to open there. This file checks the shape; the files that write the tabs
 *   (axis-tabs.ts, table-tabs.ts, tab-filters.ts, measures.ts) check what depends on the type of a column.
 */
define(["require", "exports", "./conditions.js", "./dataset-definition.js", "./validation.js", "./dates.js"], function (require, exports, conditions_js_1, dataset_definition_js_1, validation_js_1, dates_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.tabFromJson = exports.workbookFromJson = exports.conditionsOf = exports.itemsOf = exports.linkOf = exports.ICON_COLORS = exports.ICONS = exports.SEPARATORS = exports.CURRENCY_SYMBOLS = exports.UNITS = exports.NEGATIVE_FORMATS = exports.NUMBER_FORMATS = exports.TABLE_DISPLAYS = exports.STACKINGS = exports.CHART_TYPES = exports.AGGREGATIONS = exports.HIERARCHY_DISPLAYS = exports.DATE_PARTS = exports.TOTAL_PLACEMENTS = void 0;
    exports.TOTAL_PLACEMENTS = ['first', 'last'];
    exports.DATE_PARTS = ['year', 'quarter', 'month', 'day', 'dayOfWeek', 'date'];
    exports.HIERARCHY_DISPLAYS = ['levels', 'path'];
    exports.AGGREGATIONS = ['sum', 'average', 'median', 'count', 'countDistinct', 'min', 'max'];
    exports.CHART_TYPES = ['column', 'bar', 'line', 'area'];
    exports.STACKINGS = ['none', 'normal', 'percent'];
    exports.TABLE_DISPLAYS = ['name', 'id', 'path'];
    exports.NUMBER_FORMATS = ['integer', 'decimal', 'percent', 'scientific', 'currency', 'currencyHighPrecision'];
    exports.NEGATIVE_FORMATS = ['minus', 'minusRed', 'parentheses', 'parenthesesRed'];
    exports.UNITS = ['none', 'thousands', 'millions', 'billions'];
    exports.CURRENCY_SYMBOLS = ['default', 'before', 'after', 'none'];
    exports.SEPARATORS = ['comma', 'period', 'space', 'apostrophe', 'none'];
    exports.ICONS = [
        'ARROW_DIAGONAL_DOWN', 'ARROW_DIAGONAL_UP', 'MOVE_DOWN', 'MOVE_UP', 'MOVE_RIGHT', 'INDICATOR_DOWN', 'INDICATOR_UP', 'MINUS', 'STATUS_SUCCESS',
        'STATUS_WARNING', 'FAILED', 'FLAG', 'AVAILABLE', 'BLOCKED', 'SHAPE_DIAMOND', 'NULL_VALUE',
    ];
    exports.ICON_COLORS = ['black', 'green', 'yellow', 'red'];
    const linkOf = (tab) => (tab.type === 'pivot' || tab.type === 'chart' ? tab.link : undefined);
    exports.linkOf = linkOf;
    const itemsOf = (dimension) => ('group' in dimension ? dimension.group : [dimension]);
    exports.itemsOf = itemsOf;
    const conditionsOf = (set) => {
        if ('all' in set)
            return { match: 'all', conditions: set.all };
        return 'any' in set ? { match: 'any', conditions: set.any } : { match: 'all', conditions: [set] };
    };
    exports.conditionsOf = conditionsOf;
    const WORKBOOK_KEYS = ['id', 'name', 'description', 'sharedWithAll', 'owner', 'links', 'tabs'];
    const USE_KEYS = ['column', 'date', 'weekBased', 'hierarchy', 'consolidate', 'convertTo'];
    const CONDITION_SET_KEYS = ['operator', 'values', 'all', 'any'];
    const SORT_KEYS = ['by', 'descending', 'caseSensitive', 'blanksLast'];
    const AXIS_TAB_KEYS = ['type', 'id', 'name', 'dataset', 'link', 'measures', 'filters', 'measureFilter'];
    const workbookFromJson = (body, where = 'workbook') => {
        const raw = (0, validation_js_1.objectWith)(body, WORKBOOK_KEYS, where);
        const tabs = (0, validation_js_1.listOf)(raw.tabs, `${where}.tabs`, exports.tabFromJson);
        if (tabs.length === 0)
            throw new validation_js_1.ValidationError(`${where}.tabs needs at least one table, pivot or chart`);
        const links = (0, validation_js_1.listOf)(raw.links, `${where}.links`, readLink);
        tabs.forEach((tab, index) => {
            const wanted = (0, exports.linkOf)(tab);
            if (wanted !== undefined && !links.some((link) => link.id === wanted)) {
                throw new validation_js_1.ValidationError(`${where}.tabs[${index}].link ${JSON.stringify(wanted)} is not the id of one of the workbook's links`);
            }
        });
        rejectRepeats([...tabs.map((tab) => tab.id), ...links.map((link) => link.id)], `${where}: the tab or link id`);
        return (0, validation_js_1.compact)({
            id: readScriptId(raw.id, 'custworkbook', `${where}.id`),
            name: (0, validation_js_1.requiredText)(raw.name, `${where}.name`, validation_js_1.LONGEST.name),
            description: (0, validation_js_1.optionalText)(raw.description, `${where}.description`, validation_js_1.LONGEST.description),
            sharedWithAll: (0, validation_js_1.optionalFlag)(raw.sharedWithAll, `${where}.sharedWithAll`),
            owner: (0, validation_js_1.optionalInteger)(raw.owner, `${where}.owner`, -100, Number.MAX_SAFE_INTEGER),
            links,
            tabs,
        });
    };
    exports.workbookFromJson = workbookFromJson;
    const tabFromJson = (value, where) => {
        switch ((0, validation_js_1.oneOf)((0, validation_js_1.isObject)(value) ? value.type : undefined, ['table', 'pivot', 'chart', 'stored'], `${where}.type`)) {
            case 'table':
                return readTable(value, where);
            case 'pivot':
                return readPivot(value, where);
            case 'chart':
                return readChart(value, where);
            case 'stored':
                return readStoredTab(value, where);
        }
    };
    exports.tabFromJson = tabFromJson;
    const readStoredTab = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['type', 'id', 'name'], where);
        return { type: 'stored', id: (0, validation_js_1.requiredText)(raw.id, `${where}.id`), name: (0, validation_js_1.requiredText)(raw.name, `${where}.name`, validation_js_1.LONGEST.tabName) };
    };
    const readTable = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['type', 'id', 'name', 'dataset', 'columns'], where);
        const columns = (0, validation_js_1.listOf)(raw.columns, `${where}.columns`, readTableColumn);
        if (columns.length === 0)
            throw new validation_js_1.ValidationError(`${where}.columns needs at least one column`);
        return (0, validation_js_1.compact)({
            type: 'table',
            id: readScriptId(raw.id, 'custview', `${where}.id`),
            name: (0, validation_js_1.requiredText)(raw.name, `${where}.name`, validation_js_1.LONGEST.tabName),
            dataset: readDatasetReference(raw.dataset, `${where}.dataset`),
            columns,
        });
    };
    const readPivot = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, [...AXIS_TAB_KEYS, 'rows', 'columns', 'compact', 'freezeHeaders'], where);
        const freeze = (0, validation_js_1.isMissing)(raw.freezeHeaders) ? {} : (0, validation_js_1.objectWith)(raw.freezeHeaders, ['rows', 'columns'], `${where}.freezeHeaders`);
        const freezes = ['rows', 'columns'].filter((axis) => (0, validation_js_1.optionalFlag)(freeze[axis], `${where}.freezeHeaders.${axis}`));
        const pivot = (0, validation_js_1.compact)({
            type: 'pivot',
            ...readAxisTab(raw, 'custpivot', where),
            rows: (0, validation_js_1.listOf)(raw.rows, `${where}.rows`, readDimension),
            columns: (0, validation_js_1.listOf)(raw.columns, `${where}.columns`, readDimension),
            compact: (0, validation_js_1.optionalFlag)(raw.compact, `${where}.compact`),
            freezeHeaders: freezes.length > 0 ? Object.fromEntries(freezes.map((axis) => [axis, true])) : undefined,
        });
        checkMeasureReferences(pivot, [...pivot.rows, ...pivot.columns], where);
        return pivot;
    };
    const readChart = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, [...AXIS_TAB_KEYS, 'chartType', 'stacking', 'title', 'subtitle', 'category', 'categoryTitle', 'legend'], where);
        const chart = (0, validation_js_1.compact)({
            type: 'chart',
            ...readAxisTab(raw, 'custchart', where),
            chartType: (0, validation_js_1.oneOf)(raw.chartType, exports.CHART_TYPES, `${where}.chartType`),
            stacking: (0, validation_js_1.optionalOneOf)(raw.stacking, exports.STACKINGS, `${where}.stacking`),
            title: (0, validation_js_1.optionalText)(raw.title, `${where}.title`, validation_js_1.LONGEST.chartTitle),
            subtitle: (0, validation_js_1.optionalText)(raw.subtitle, `${where}.subtitle`, validation_js_1.LONGEST.chartTitle),
            category: (0, validation_js_1.listOf)(raw.category, `${where}.category`, readDimension),
            categoryTitle: (0, validation_js_1.optionalText)(raw.categoryTitle, `${where}.categoryTitle`),
            legend: (0, validation_js_1.listOf)(raw.legend, `${where}.legend`, readDimension),
        });
        if ([...chart.category, ...chart.legend].some((dimension) => 'group' in dimension)) {
            throw new validation_js_1.ValidationError(`${where}: the workbook editor cannot open a chart with a "group"; list its columns one by one instead, and the chart shows them together`);
        }
        const totalled = [...chart.category, ...chart.legend].find((dimension) => dimension.total);
        if (totalled)
            throw new validation_js_1.ValidationError(`${where}: a chart has no total lines; remove "total" from ${(0, exports.itemsOf)(totalled)[0].column}`);
        checkMeasureReferences(chart, [...chart.category, ...chart.legend], where);
        return chart;
    };
    const readAxisTab = (raw, idPrefix, where) => {
        const link = (0, validation_js_1.optionalText)(raw.link, `${where}.link`);
        if (link !== undefined && !(0, validation_js_1.isMissing)(raw.dataset))
            throw new validation_js_1.ValidationError(`${where} needs either a dataset or a link, not both`);
        const measures = (0, validation_js_1.listOf)(raw.measures, `${where}.measures`, readMeasure);
        if (!measures.some((measure) => !measure.hidden))
            throw new validation_js_1.ValidationError(`${where}.measures needs at least one measure that is not hidden`);
        rejectRepeats(measures.map((measure) => measure.id), `${where}.measures: the measure id`);
        return {
            id: readScriptId(raw.id, idPrefix, `${where}.id`),
            name: (0, validation_js_1.requiredText)(raw.name, `${where}.name`, validation_js_1.LONGEST.tabName),
            dataset: link === undefined ? readDatasetReference(raw.dataset, `${where}.dataset`) : undefined,
            link,
            measures,
            filters: (0, validation_js_1.listOf)(raw.filters, `${where}.filters`, readTabFilter),
            measureFilter: (0, validation_js_1.isMissing)(raw.measureFilter) ? undefined : readMeasureFilter(raw.measureFilter, `${where}.measureFilter`),
        };
    };
    const readDimension = (value, where) => {
        if ((0, validation_js_1.isObject)(value) && 'group' in value)
            return readGroup(value, where);
        const { total, totalEachLevel, ...item } = (0, validation_js_1.objectWith)(value, [...USE_KEYS, 'label', 'sort', 'total', 'totalEachLevel'], where);
        const dimension = (0, validation_js_1.compact)({
            ...readDimensionItem(item, where),
            total: (0, validation_js_1.optionalOneOf)(total, exports.TOTAL_PLACEMENTS, `${where}.total`),
            totalEachLevel: (0, validation_js_1.optionalFlag)(totalEachLevel, `${where}.totalEachLevel`) || undefined,
        });
        if (dimension.totalEachLevel && (!dimension.total || dimension.hierarchy !== 'levels')) {
            throw new validation_js_1.ValidationError(`${where}.totalEachLevel needs "hierarchy": "levels" and a "total"`);
        }
        return dimension;
    };
    const readGroup = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['group', 'total', 'sort'], where);
        const group = (0, validation_js_1.listOf)(raw.group, `${where}.group`, readDimensionItem);
        if (group.length < 2)
            throw new validation_js_1.ValidationError(`${where}.group needs at least two columns; write a single column without "group"`);
        if (group.some((item) => item.sort !== undefined && item.sort !== 'none' && item.sort.by !== undefined)) {
            throw new validation_js_1.ValidationError(`${where}: to sort a group by a measure, put the sort on the group itself, not on a column inside it`);
        }
        const sort = (0, validation_js_1.isMissing)(raw.sort) ? undefined : readSort(raw.sort, `${where}.sort`);
        if (sort && sort.by === undefined) {
            throw new validation_js_1.ValidationError(`${where}.sort of a group sorts by a measure, so it needs "by"; sort by a label on the columns inside the group`);
        }
        return (0, validation_js_1.compact)({ group, total: (0, validation_js_1.optionalOneOf)(raw.total, exports.TOTAL_PLACEMENTS, `${where}.total`), sort });
    };
    const readDimensionItem = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, [...USE_KEYS, 'label', 'sort'], where);
        return (0, validation_js_1.compact)({
            ...readColumnUse(raw, where),
            label: (0, validation_js_1.optionalText)(raw.label, `${where}.label`),
            sort: raw.sort === 'none' ? 'none' : (0, validation_js_1.isMissing)(raw.sort) ? undefined : readSort(raw.sort, `${where}.sort`),
        });
    };
    const readColumnUse = (raw, where) => {
        const use = (0, validation_js_1.compact)({
            column: (0, validation_js_1.requiredText)(raw.column, `${where}.column`),
            date: (0, validation_js_1.optionalOneOf)(raw.date, exports.DATE_PARTS, `${where}.date`),
            weekBased: (0, validation_js_1.optionalFlag)(raw.weekBased, `${where}.weekBased`) || undefined,
            hierarchy: (0, validation_js_1.optionalOneOf)(raw.hierarchy, exports.HIERARCHY_DISPLAYS, `${where}.hierarchy`),
            consolidate: (0, validation_js_1.optionalFlag)(raw.consolidate, `${where}.consolidate`) || undefined,
            convertTo: readConversion(raw.convertTo, `${where}.convertTo`),
        });
        if (use.weekBased && use.date !== 'year' && use.date !== 'dayOfWeek' && use.date !== 'date') {
            throw new validation_js_1.ValidationError(`${where}.weekBased goes with "date": "year", "dayOfWeek" or "date"; NetSuite has no other week-based parts`);
        }
        if (use.consolidate && use.convertTo)
            throw new validation_js_1.ValidationError(`${where} can be consolidated or converted, not both`);
        return use;
    };
    const readConversion = (value, where) => {
        if ((0, validation_js_1.isMissing)(value))
            return undefined;
        const raw = (0, validation_js_1.objectWith)(value, ['currency', 'date'], where);
        if (!(0, validation_js_1.isMissing)(raw.date) && !(0, dates_js_1.isIsoDate)(raw.date))
            throw new validation_js_1.ValidationError(`${where}.date must be written like 2026-01-31`);
        return (0, validation_js_1.compact)({ currency: (0, validation_js_1.optionalInteger)(raw.currency, `${where}.currency`, 1, Number.MAX_SAFE_INTEGER), date: (0, dates_js_1.isIsoDate)(raw.date) ? raw.date : undefined });
    };
    const readSort = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, SORT_KEYS, where);
        return sortRule(raw, where);
    };
    const sortRule = (raw, where) => (0, validation_js_1.compact)({
        by: (0, validation_js_1.optionalText)(raw.by, `${where}.by`),
        descending: (0, validation_js_1.optionalFlag)(raw.descending, `${where}.descending`) || undefined,
        caseSensitive: (0, validation_js_1.optionalFlag)(raw.caseSensitive, `${where}.caseSensitive`) || undefined,
        blanksLast: (0, validation_js_1.optionalFlag)(raw.blanksLast, `${where}.blanksLast`) || undefined,
    });
    const readMeasure = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['id', 'label', 'hidden', 'column', 'aggregation', 'consolidate', 'convertTo', 'formula', 'format', 'conditionalFormat', 'axisTitle'], where);
        const formula = (0, validation_js_1.optionalText)(raw.formula, `${where}.formula`);
        const column = (0, validation_js_1.optionalText)(raw.column, `${where}.column`);
        if ((formula === undefined) === (column === undefined))
            throw new validation_js_1.ValidationError(`${where} needs either a column with an aggregation, or a formula over other measures`);
        const { convertTo, consolidate } = readColumnUse({ column: 'measure', consolidate: raw.consolidate, convertTo: raw.convertTo }, where);
        if (column === undefined && (!(0, validation_js_1.isMissing)(raw.aggregation) || consolidate || convertTo)) {
            throw new validation_js_1.ValidationError(`${where}: aggregation, consolidate and convertTo only go with a column`);
        }
        const id = (0, validation_js_1.optionalText)(raw.id, `${where}.id`) ?? column?.split('.').pop();
        if (!id || !MEASURE_ID.test(id))
            throw new validation_js_1.ValidationError(`${where} needs an id of letters, digits and underscores`);
        return (0, validation_js_1.compact)({
            id,
            label: (0, validation_js_1.optionalText)(raw.label, `${where}.label`),
            hidden: (0, validation_js_1.optionalFlag)(raw.hidden, `${where}.hidden`) || undefined,
            column,
            aggregation: column === undefined ? undefined : (0, validation_js_1.oneOf)(raw.aggregation, exports.AGGREGATIONS, `${where}.aggregation`),
            consolidate,
            convertTo,
            formula,
            format: (0, validation_js_1.isMissing)(raw.format) ? undefined : readFormat(raw.format, `${where}.format`),
            conditionalFormat: (0, validation_js_1.isMissing)(raw.conditionalFormat) ? undefined : readConditionalFormat(raw.conditionalFormat, `${where}.conditionalFormat`, ['rules', 'totals']),
            axisTitle: (0, validation_js_1.optionalText)(raw.axisTitle, `${where}.axisTitle`),
        });
    };
    const readFormat = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['type', 'decimals', 'negative', 'unit', 'thousandsSeparator', 'decimalSeparator', 'symbol', 'prefix', 'suffix'], where);
        const type = (0, validation_js_1.oneOf)(raw.type, exports.NUMBER_FORMATS, `${where}.type`);
        if (type === 'integer' && !(0, validation_js_1.isMissing)(raw.decimals))
            throw new validation_js_1.ValidationError(`${where}.decimals does not go with "integer"; use "decimal"`);
        if (!type.startsWith('currency') && !(0, validation_js_1.isMissing)(raw.symbol))
            throw new validation_js_1.ValidationError(`${where}.symbol only goes with "currency" and "currencyHighPrecision"`);
        return (0, validation_js_1.compact)({
            type,
            decimals: (0, validation_js_1.optionalInteger)(raw.decimals, `${where}.decimals`, 0, 8),
            negative: (0, validation_js_1.optionalOneOf)(raw.negative, exports.NEGATIVE_FORMATS, `${where}.negative`),
            unit: (0, validation_js_1.optionalOneOf)(raw.unit, exports.UNITS, `${where}.unit`),
            thousandsSeparator: (0, validation_js_1.optionalOneOf)(raw.thousandsSeparator, exports.SEPARATORS, `${where}.thousandsSeparator`),
            decimalSeparator: (0, validation_js_1.optionalOneOf)(raw.decimalSeparator, ['comma', 'period'], `${where}.decimalSeparator`),
            symbol: (0, validation_js_1.optionalOneOf)(raw.symbol, exports.CURRENCY_SYMBOLS, `${where}.symbol`),
            prefix: (0, validation_js_1.optionalText)(raw.prefix, `${where}.prefix`),
            suffix: (0, validation_js_1.optionalText)(raw.suffix, `${where}.suffix`),
        });
    };
    const readConditionalFormat = (value, where, keys) => {
        const raw = (0, validation_js_1.objectWith)(value, keys, where);
        const rules = (0, validation_js_1.listOf)(raw.rules, `${where}.rules`, readFormatRule);
        if (rules.length === 0)
            throw new validation_js_1.ValidationError(`${where}.rules needs at least one rule`);
        return (0, validation_js_1.compact)({ rules, totals: (0, validation_js_1.optionalFlag)(raw.totals, `${where}.totals`) || undefined });
    };
    const readFormatRule = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['operator', 'values', 'background', 'icon'], where);
        const background = (0, validation_js_1.optionalText)(raw.background, `${where}.background`);
        if (background !== undefined && !HEX_COLOR.test(background)) {
            throw new validation_js_1.ValidationError(`${where}.background must be a colour like #A1CAB0; named colours break the workbook editor`);
        }
        const icon = (0, validation_js_1.isMissing)(raw.icon) ? undefined : (0, validation_js_1.objectWith)(raw.icon, ['image', 'color'], `${where}.icon`);
        if (!background && !icon)
            throw new validation_js_1.ValidationError(`${where} needs a background or an icon`);
        return (0, validation_js_1.compact)({
            ...(0, conditions_js_1.readCondition)(raw.operator, raw.values, where),
            background: background?.toUpperCase(),
            icon: icon && { image: (0, validation_js_1.oneOf)(icon.image, exports.ICONS, `${where}.icon.image`), color: (0, validation_js_1.oneOf)(icon.color ?? 'black', exports.ICON_COLORS, `${where}.icon.color`) },
        });
    };
    const readTabFilter = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['column', 'date', 'weekBased', 'includeChildren', ...CONDITION_SET_KEYS], where);
        return (0, validation_js_1.compact)({
            ...readColumnUse({ column: raw.column, date: raw.date, weekBased: raw.weekBased }, where),
            ...readConditionSet(raw, where),
            includeChildren: (0, validation_js_1.optionalFlag)(raw.includeChildren, `${where}.includeChildren`) || undefined,
        });
    };
    const readTableFilter = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['caseSensitive', 'compare', 'includeChildren', ...CONDITION_SET_KEYS], where);
        (0, conditions_js_1.refuseChildren)(raw.includeChildren, where);
        const set = readConditionSet(raw, where);
        const { conditions } = (0, exports.conditionsOf)(set);
        const compare = (0, conditions_js_1.readCompared)(raw.compare, ['name', 'path'], conditions, where);
        if (compare !== undefined && conditions.some(({ operator }) => !conditions_js_1.LIST_OPERATORS.includes(operator))) {
            throw new validation_js_1.ValidationError(`${where}: the filter of a table compares a ${compare} only with ANY_OF and ANY_OF_NOT; the criteria of the dataset take the other operators for texts too`);
        }
        return (0, validation_js_1.compact)({ ...set, caseSensitive: (0, validation_js_1.optionalFlag)(raw.caseSensitive, `${where}.caseSensitive`) || undefined, compare });
    };
    const readConditionSet = (raw, where) => {
        const given = ['operator', 'all', 'any'].filter((key) => !(0, validation_js_1.isMissing)(raw[key]));
        if (given.length !== 1 || (given[0] !== 'operator' && !(0, validation_js_1.isMissing)(raw.values))) {
            throw new validation_js_1.ValidationError(`${where} needs one of: operator and values, "all", or "any"`);
        }
        if (given[0] === 'operator')
            return (0, conditions_js_1.readCondition)(raw.operator, raw.values, where);
        const conditions = (0, validation_js_1.listOf)(raw[given[0]], `${where}.${given[0]}`, (item, itemWhere) => {
            const condition = (0, validation_js_1.objectWith)(item, ['operator', 'values'], itemWhere);
            return (0, conditions_js_1.readCondition)(condition.operator, condition.values, itemWhere);
        });
        if (conditions.length < 2)
            throw new validation_js_1.ValidationError(`${where}.${given[0]} needs at least two conditions`);
        return given[0] === 'all' ? { all: conditions } : { any: conditions };
    };
    const readMeasureFilter = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['column', 'date', 'weekBased', 'measure', 'top', 'bottom', 'operator', 'values'], where);
        const target = {
            ...readColumnUse({ column: raw.column, date: raw.date, weekBased: raw.weekBased }, where),
            measure: (0, validation_js_1.requiredText)(raw.measure, `${where}.measure`),
        };
        const top = (0, validation_js_1.optionalInteger)(raw.top, `${where}.top`, 1, 10000);
        const bottom = (0, validation_js_1.optionalInteger)(raw.bottom, `${where}.bottom`, 1, 10000);
        if ([raw.top, raw.bottom, raw.operator].filter((limit) => !(0, validation_js_1.isMissing)(limit)).length !== 1) {
            throw new validation_js_1.ValidationError(`${where} needs one of: top, bottom, or operator and values`);
        }
        if (top !== undefined)
            return { ...target, top };
        return bottom !== undefined ? { ...target, bottom } : { ...target, ...(0, conditions_js_1.readCondition)(raw.operator, raw.values, where) };
    };
    const readTableColumn = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['column', 'label', 'width', 'show', 'consolidate', 'convertTo', 'sort', 'filter', 'conditionalFormat'], where);
        const { column, consolidate, convertTo } = readColumnUse({ column: raw.column, consolidate: raw.consolidate, convertTo: raw.convertTo }, where);
        const show = (0, validation_js_1.optionalOneOf)(raw.show, exports.TABLE_DISPLAYS, `${where}.show`);
        if (show && (consolidate || convertTo))
            throw new validation_js_1.ValidationError(`${where}.show does not go with consolidate or convertTo`);
        return (0, validation_js_1.compact)({
            column,
            label: (0, validation_js_1.optionalText)(raw.label, `${where}.label`),
            width: (0, validation_js_1.optionalInteger)(raw.width, `${where}.width`, 1, 5000),
            show,
            consolidate,
            convertTo,
            sort: (0, validation_js_1.isMissing)(raw.sort) ? undefined : readTableSort(raw.sort, `${where}.sort`),
            filter: (0, validation_js_1.isMissing)(raw.filter) ? undefined : readTableFilter(raw.filter, `${where}.filter`),
            conditionalFormat: (0, validation_js_1.isMissing)(raw.conditionalFormat) ? undefined : readConditionalFormat(raw.conditionalFormat, `${where}.conditionalFormat`, ['rules']),
        });
    };
    const readTableSort = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['descending', 'caseSensitive', 'blanksLast', 'priority'], where);
        return (0, validation_js_1.compact)({ ...sortRule(raw, where), priority: (0, validation_js_1.optionalInteger)(raw.priority, `${where}.priority`, 1, 1000) });
    };
    const readLink = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, ['id', 'datasets', 'on'], where);
        const id = readScriptId(raw.id, 'custdslink', `${where}.id`);
        if (!id)
            throw new validation_js_1.ValidationError(`${where}.id is required, such as custdslink_hours_to_gl`);
        const datasets = (0, validation_js_1.listOf)(raw.datasets, `${where}.datasets`, readDatasetReference);
        if (datasets.length !== 2 || datasets[0] === datasets[1])
            throw new validation_js_1.ValidationError(`${where}.datasets needs two different dataset ids`);
        const pairs = (0, validation_js_1.listOf)(raw.on, `${where}.on`, (pair, pairWhere) => (0, validation_js_1.listOf)(pair, pairWhere, validation_js_1.requiredText));
        if (pairs.length === 0 || pairs.some((pair) => pair.length !== 2)) {
            throw new validation_js_1.ValidationError(`${where}.on needs pairs of matching columns, one alias from each dataset in order: [["class","class"],["trandate","trandate"]]`);
        }
        return { id, datasets, on: pairs };
    };
    const readDatasetReference = (value, where) => {
        const id = (0, validation_js_1.requiredText)(value, where);
        if (id.startsWith('stddataset')) {
            throw new validation_js_1.ValidationError(`${where}: a workbook on ${id}, a dataset of NetSuite itself, cannot be saved. Describe that dataset, save its definition under an id of your own, and use that one`);
        }
        if (!dataset_definition_js_1.DATASET_ID.test(id))
            throw new validation_js_1.ValidationError(`${where} must be a dataset id such as custdataset_time, got ${JSON.stringify(value)}`);
        return id;
    };
    const readScriptId = (value, prefix, where) => {
        const id = (0, validation_js_1.optionalText)(value, where);
        if (id !== undefined && (!new RegExp(`^${prefix}[a-z0-9_]+$`).test(id) || id.length > validation_js_1.LONGEST.scriptId)) {
            throw new validation_js_1.ValidationError(`${where} must start with ${prefix}, use only lowercase letters, digits and underscores, and be at most ${validation_js_1.LONGEST.scriptId} characters; got ${JSON.stringify(value)}`);
        }
        return id;
    };
    const checkMeasureReferences = (tab, dimensions, where) => {
        const known = tab.measures.filter((measure) => !measure.hidden).map((measure) => measure.id);
        const sorts = dimensions.flatMap((dimension) => [dimension.sort, ...(0, exports.itemsOf)(dimension).map((item) => item.sort)]);
        const used = [...sorts.map((sort) => (sort === undefined || sort === 'none' ? undefined : sort.by)), tab.measureFilter?.measure];
        const wrong = used.find((id) => id !== undefined && !known.includes(id));
        if (wrong !== undefined)
            throw new validation_js_1.ValidationError(`${where}: ${JSON.stringify(wrong)} is not the id of a visible measure (there are: ${known.join(', ')})`);
    };
    const rejectRepeats = (ids, what) => {
        const repeated = ids.find((id, index) => id !== undefined && ids.indexOf(id) !== index);
        if (repeated !== undefined)
            throw new validation_js_1.ValidationError(`${what} ${JSON.stringify(repeated)} is used twice`);
    };
    const MEASURE_ID = /^[A-Za-z_][A-Za-z0-9_]*$/;
    const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
});
