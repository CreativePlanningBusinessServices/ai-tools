/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Operators and values of conditions, written the same way in dataset criteria, table
 *   filters, pivot and chart filters, measure filters and conditional formats.
 */
define(["require", "exports", "./dates.js", "./validation.js"], function (require, exports, dates_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.refusePeriodEnd = exports.withPlainEmptiness = exports.comparedIn = exports.readCompared = exports.readCondition = exports.refuseChildren = exports.isExact = exports.comparesText = exports.unusualEdge = exports.edgeOf = exports.isOnePeriod = exports.defaultEdge = exports.isWithin = exports.isUnknownGroup = exports.isUnknown = exports.isGroup = exports.isRelative = exports.isPeriod = exports.isRange = exports.isListOperator = exports.NUMBER_OPERATORS = exports.TEXT_OPERATORS = exports.LIST_OPERATORS = exports.DATE_OPERATORS = exports.OPERATORS = exports.isNaming = exports.COMPARED = void 0;
    // What a condition compares when it is not the internal id of a record or the plain amount.
    exports.COMPARED = ['name', 'path', 'consolidated'];
    const isNaming = (compared) => compared === 'name' || compared === 'path';
    exports.isNaming = isNaming;
    exports.OPERATORS = [
        'AFTER', 'AFTER_NOT', 'ANY_OF', 'ANY_OF_NOT', 'BEFORE', 'BEFORE_NOT', 'BETWEEN', 'BETWEEN_NOT', 'CONTAIN', 'CONTAIN_NOT',
        'EMPTY', 'EMPTY_NOT', 'ENDWITH', 'ENDWITH_NOT', 'EQUAL', 'EQUAL_NOT', 'GREATER', 'GREATER_NOT', 'GREATER_OR_EQUAL',
        'GREATER_OR_EQUAL_NOT', 'IS', 'IS_NOT', 'LESS', 'LESS_NOT', 'LESS_OR_EQUAL', 'LESS_OR_EQUAL_NOT', 'MN_EXCLUDE',
        'MN_EXCLUDE_ALL', 'MN_EXCLUDE_EXACTLY', 'MN_INCLUDE', 'MN_INCLUDE_ALL', 'MN_INCLUDE_EXACTLY', 'ON', 'ON_NOT',
        'ON_OR_AFTER', 'ON_OR_AFTER_NOT', 'ON_OR_BEFORE', 'ON_OR_BEFORE_NOT', 'START_WITH', 'START_WITH_NOT', 'WITHIN', 'WITHIN_NOT',
    ];
    exports.DATE_OPERATORS = [
        'AFTER', 'AFTER_NOT', 'BEFORE', 'BEFORE_NOT', 'ON', 'ON_NOT', 'ON_OR_AFTER', 'ON_OR_AFTER_NOT', 'ON_OR_BEFORE', 'ON_OR_BEFORE_NOT', 'WITHIN', 'WITHIN_NOT',
    ];
    exports.LIST_OPERATORS = ['ANY_OF', 'ANY_OF_NOT'];
    exports.TEXT_OPERATORS = ['CONTAIN', 'CONTAIN_NOT', 'ENDWITH', 'ENDWITH_NOT', 'START_WITH', 'START_WITH_NOT'];
    exports.NUMBER_OPERATORS = [
        'BETWEEN', 'BETWEEN_NOT', 'EQUAL', 'EQUAL_NOT', 'GREATER', 'GREATER_NOT', 'GREATER_OR_EQUAL', 'GREATER_OR_EQUAL_NOT', 'LESS', 'LESS_NOT', 'LESS_OR_EQUAL', 'LESS_OR_EQUAL_NOT',
    ];
    const END_OPERATORS = ['AFTER', 'AFTER_NOT', 'ON_OR_BEFORE', 'ON_OR_BEFORE_NOT'];
    // The ones that take any number of values; those with MN_ are for a multiple select.
    const isListOperator = (operator) => exports.LIST_OPERATORS.some((known) => known === operator) || operator.startsWith('MN_');
    exports.isListOperator = isListOperator;
    const isRange = (value) => (0, validation_js_1.isObject)(value) && 'range' in value;
    exports.isRange = isRange;
    const isPeriod = (value) => (0, validation_js_1.isObject)(value) && 'period' in value;
    exports.isPeriod = isPeriod;
    const isRelative = (value) => (0, validation_js_1.isObject)(value) && 'relative' in value;
    exports.isRelative = isRelative;
    const isGroup = (value) => (0, validation_js_1.isObject)(value) && 'group' in value;
    exports.isGroup = isGroup;
    const isUnknown = (value) => (0, validation_js_1.isObject)(value) && 'unknown' in value;
    exports.isUnknown = isUnknown;
    const isUnknownGroup = (value) => (0, exports.isGroup)(value) && value.group !== 'me';
    exports.isUnknownGroup = isUnknownGroup;
    const isWithin = (operator) => operator === 'WITHIN' || operator === 'WITHIN_NOT';
    exports.isWithin = isWithin;
    // "After" and "on or before" last month mean its last day; "before" and "on or after" mean its first.
    const defaultEdge = (operator) => (END_OPERATORS.includes(operator) ? 'end' : 'start');
    exports.defaultEdge = defaultEdge;
    // Of a single period, the first and the last are the same one.
    const isOnePeriod = (value) => (0, dates_js_1.isSinglePeriod)(value.period) && value.adjustments !== true;
    exports.isOnePeriod = isOnePeriod;
    const edgeOf = (operator, value) => (0, exports.isPeriod)(value) && (0, exports.isOnePeriod)(value) ? 'start' : value.edge ?? (0, exports.defaultEdge)(operator);
    exports.edgeOf = edgeOf;
    // The edge as a definition shows it: only when it is not the usual one.
    const unusualEdge = (operator, stored) => {
        if ((0, exports.isWithin)(operator) || typeof stored !== 'string')
            return undefined;
        const edge = stored.toUpperCase() === 'END' ? 'end' : 'start';
        return edge === (0, exports.defaultEdge)(operator) ? undefined : edge;
    };
    exports.unusualEdge = unusualEdge;
    // A date or an internal id is not compared as text, so case makes no difference there.
    const comparesText = ({ operator, values }) => !exports.DATE_OPERATORS.includes(operator) && values.some((value) => typeof value === 'string');
    exports.comparesText = comparesText;
    // In the criteria of a dataset and the filter of a table, NetSuite's page always compares a list of texts exactly. Only
    // other comparisons of texts, and names that were typed in there, follow the setting. Scripts follow it everywhere.
    const isExact = ({ operator }, { caseSensitive, compare }) => caseSensitive === true || (exports.LIST_OPERATORS.includes(operator) && !(0, exports.isNaming)(compare));
    exports.isExact = isExact;
    const refuseChildren = (value, where) => {
        if (!(0, validation_js_1.isMissing)(value)) {
            throw new validation_js_1.ValidationError(`${where}.includeChildren only works in the filters of pivots and charts; in the criteria of a dataset, add "compare":"path" and use START_WITH with the topmost name, such as ["Services"]`);
        }
    };
    exports.refuseChildren = refuseChildren;
    const readCondition = (operator, values, where) => {
        const chosen = exports.OPERATORS.find((candidate) => candidate === operator);
        if (!chosen)
            throw new validation_js_1.ValidationError(`${where}.operator must be one of ${exports.OPERATORS.join(', ')}, got ${JSON.stringify(operator)}`);
        const list = (0, validation_js_1.isMissing)(values) ? [] : values;
        if (!Array.isArray(list))
            throw new validation_js_1.ValidationError(`${where}.values must be an array`);
        const condition = { operator: chosen, values: list.map((value, index) => readValue(value, `${where}.values[${index}]`)) };
        checkValueCount(condition, where);
        if (exports.DATE_OPERATORS.includes(chosen))
            checkDateValues(condition, where);
        else if (condition.values.some((value) => (0, exports.isRange)(value) || (0, exports.isPeriod)(value) || (0, exports.isRelative)(value))) {
            throw new validation_js_1.ValidationError(`${where}: ${chosen} does not take a range, period or relative date; use WITHIN, or a date operator such as ON_OR_AFTER`);
        }
        return (0, exports.withPlainEmptiness)(condition);
    };
    exports.readCondition = readCondition;
    const readCompared = (value, choices, conditions, where) => {
        const compared = (0, validation_js_1.optionalOneOf)(value, choices, `${where}.compare`);
        if (!(0, exports.isNaming)(compared) || conditions.every(({ values }) => values.every((name) => name === null || typeof name === 'string')))
            return compared;
        throw new validation_js_1.ValidationError(`${where}: a ${compared} is compared with texts, such as ["Services"]`);
    };
    exports.readCompared = readCompared;
    // NetSuite keeps it as the context of the stored filter; scripts have another name for the last one.
    const comparedIn = (context, operator) => {
        if (context === 'CONSOLIDATED' || context === 'CURRENCY_CONSOLIDATED')
            return 'consolidated';
        if (!exports.LIST_OPERATORS.includes(operator))
            return undefined;
        return context === 'DISPLAY' ? 'name' : context === 'HIERARCHY' ? 'path' : undefined;
    };
    exports.comparedIn = comparedIn;
    // "Any of" with only an empty value means "is empty". NetSuite's own datasets say it that way about dates and numbers too,
    // where scripts cannot run it.
    const withPlainEmptiness = (condition) => {
        const { operator, values } = condition;
        if (!exports.LIST_OPERATORS.includes(operator) || values.length === 0 || values.some((value) => value !== null))
            return condition;
        return { operator: operator === 'ANY_OF' ? 'EMPTY' : 'EMPTY_NOT', values: [] };
    };
    exports.withPlainEmptiness = withPlainEmptiness;
    const readValue = (value, where) => {
        if (value === 'null')
            throw new validation_js_1.ValidationError(`${where}: NetSuite saves the word null as a blank; for a blank write null without quotes`);
        if (value === null || typeof value === 'string' || typeof value === 'boolean')
            return value;
        if (typeof value === 'number' && Number.isFinite(value))
            return value;
        if ((0, validation_js_1.isObject)(value) && 'range' in value) {
            const raw = (0, validation_js_1.objectWith)(value, ['range', 'edge'], where);
            const range = (0, validation_js_1.requiredText)(raw.range, `${where}.range`);
            (0, dates_js_1.rangeCode)(range, where);
            return (0, validation_js_1.compact)({ range, edge: (0, validation_js_1.optionalOneOf)(raw.edge, EDGES, `${where}.edge`) });
        }
        if ((0, validation_js_1.isObject)(value) && 'period' in value) {
            const raw = (0, validation_js_1.objectWith)(value, ['period', 'edge', 'adjustments'], where);
            const period = (0, validation_js_1.requiredText)(raw.period, `${where}.period`);
            (0, dates_js_1.periodCode)(period, where);
            return (0, validation_js_1.compact)({
                period,
                edge: (0, validation_js_1.optionalOneOf)(raw.edge, EDGES, `${where}.edge`),
                adjustments: (0, validation_js_1.optionalFlag)(raw.adjustments, `${where}.adjustments`) || undefined,
            });
        }
        if ((0, validation_js_1.isObject)(value) && 'relative' in value) {
            const raw = (0, validation_js_1.objectWith)(value, ['relative', 'value'], where);
            const relative = (0, validation_js_1.requiredText)(raw.relative, `${where}.relative`);
            (0, dates_js_1.relativeUnitCode)(relative, where);
            const count = (0, validation_js_1.optionalInteger)(raw.value, `${where}.value`, 0, 999999);
            if (count === undefined)
                throw new validation_js_1.ValidationError(`${where} needs a value, such as {"relative":"DAYS_AGO","value":30}`);
            return { relative, value: count };
        }
        if ((0, validation_js_1.isObject)(value) && 'group' in value) {
            const { group, recordType } = (0, validation_js_1.objectWith)(value, ['group', 'recordType'], where);
            return { group: (0, validation_js_1.requiredText)(group, `${where}.group`), recordType: (0, validation_js_1.requiredText)(recordType ?? 'employee', `${where}.recordType`) };
        }
        throw new validation_js_1.ValidationError(`${where} must be text, a number, true/false, null, {"range":"THIS_FISCAL_YEAR"}, {"period":"LAST_PERIOD"}, {"relative":"DAYS_AGO","value":30} or {"group":"me"}, got ${JSON.stringify(value)}`);
    };
    const checkValueCount = (condition, where) => {
        const { operator, values } = condition;
        const problem = countProblem(condition);
        if (problem)
            throw new validation_js_1.ValidationError(`${where}: ${operator} ${problem}`);
        if (exports.TEXT_OPERATORS.includes(operator) && typeof values[0] !== 'string')
            throw new validation_js_1.ValidationError(`${where}: ${operator} needs text`);
    };
    const countProblem = ({ operator, values }) => {
        if (operator.startsWith('EMPTY'))
            return values.length > 0 && 'takes no values';
        if ((0, exports.isWithin)(operator))
            return !isStretch(values) && 'needs one range, one period or two dates';
        if (operator.startsWith('BETWEEN'))
            return values.length !== 2 && 'needs exactly two values';
        if ((0, exports.isListOperator)(operator))
            return values.length === 0 && 'needs at least one value';
        return values.length !== 1 && 'needs exactly one value';
    };
    const isStretch = (values) => values.length === 1 ? (0, exports.isRange)(values[0]) || (0, exports.isPeriod)(values[0]) : values.length === 2 && (values.every(exports.isRelative) || values.every((value) => !(0, validation_js_1.isObject)(value)));
    const checkDateValues = ({ operator, values }, where) => {
        const wrong = values.find((value) => ![exports.isRange, exports.isPeriod, exports.isRelative, dates_js_1.isIsoDate, dates_js_1.isIsoDateTime].some((fits) => fits(value)));
        if (wrong !== undefined) {
            throw new validation_js_1.ValidationError(`${where}: ${operator} needs dates written 2026-01-31 (or 2026-01-31T13:00), {"range":"THIS_FISCAL_YEAR"}, {"relative":"DAYS_AGO","value":30} or {"period":"LAST_PERIOD"}; got ${JSON.stringify(wrong)}`);
        }
    };
    // NetSuite saves a comparison with the last period of a quarter or year, but N/dataset and N/query then cannot load the dataset any more.
    const refusePeriodEnd = ({ operator, values: [value] }, where) => {
        if (value === undefined || !(0, exports.isPeriod)(value) || (0, exports.isWithin)(operator) || (0, exports.edgeOf)(operator, value) === 'start')
            return;
        const parts = PERIOD_REPLACEMENTS[operator];
        const instead = parts && `; write it as {"${parts.join}":[{… "operator":"${parts.first}" …},{… "operator":"${parts.second}" …}]} with the same field and period`;
        throw new validation_js_1.ValidationError(`${where}: NetSuite's scripts cannot read back a comparison with the last period of ${value.period}${instead ?? '; use WITHIN'}`);
    };
    exports.refusePeriodEnd = refusePeriodEnd;
    const PERIOD_REPLACEMENTS = {
        ON_OR_BEFORE: { join: 'any', first: 'BEFORE', second: 'WITHIN' },
        AFTER: { join: 'all', first: 'ON_OR_AFTER', second: 'WITHIN_NOT' },
    };
    const EDGES = ['start', 'end'];
});
