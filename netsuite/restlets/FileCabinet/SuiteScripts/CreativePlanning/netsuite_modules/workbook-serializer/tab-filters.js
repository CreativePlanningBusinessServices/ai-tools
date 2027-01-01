/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Filters of pivots and charts, and the limits of measure filters, to and from the stored
 *   form. Only filters the workbook editor can show are written; for the rest the error names what to
 *   use instead, usually a condition or a formula column in the dataset.
 */
define(["require", "exports", "./column-use.js", "./conditions.js", "./dates.js", "./losses.js", "./native.js", "./stored-criteria.js", "./validation.js", "./workbook-definition.js"], function (require, exports, column_use_js_1, conditions_js_1, dates_js_1, losses_js_1, native_js_1, stored_criteria_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.readNumberCondition = exports.numberCondition = exports.readLimit = exports.limitExpression = exports.withoutRepeats = exports.readFilter = exports.filterExpression = void 0;
    const filterExpression = (filter, datasets, where) => {
        const column = (0, column_use_js_1.tabColumn)(datasets, filter.column, where);
        if (column.kind === 'duration') {
            throw new validation_js_1.ValidationError(`${where}: NetSuite's editor cannot filter pivots and charts by a duration; add a formula column such as TO_NUMBER({hours}) to the dataset and filter by that`);
        }
        if (filter.date && !(0, column_use_js_1.isDateColumn)(column))
            throw new validation_js_1.ValidationError(`${where}: ${filter.column} is not a date, so "date" does not apply`);
        if (filter.includeChildren && column.kind !== 'record')
            throw new validation_js_1.ValidationError(`${where}: includeChildren only goes with a record field`);
        const { match, conditions } = (0, workbook_definition_js_1.conditionsOf)(filter);
        if (conditions.length > 1 && !COMBINED_KINDS.includes(column.kind)) {
            throw new validation_js_1.ValidationError(`${where}: "all" and "any" only go with numbers, amounts and dates; use one ANY_OF with all the values, or two filters`);
        }
        const expressions = conditions.map((condition) => conditionExpression(condition, filter, column, where));
        return expressions.length === 1 ? expressions[0] : (0, native_js_1.call)(match === 'all' ? 'and' : 'or', { expressions });
    };
    exports.filterExpression = filterExpression;
    const readFilter = (expression, datasets) => {
        if (!(0, native_js_1.isNativeObject)(expression))
            throw new losses_js_1.NotCovered('it has no expression');
        const single = readConditionExpression(expression, datasets);
        if (single)
            return (0, validation_js_1.compact)({ ...single.target, ...single.condition, includeChildren: single.includeChildren });
        if (expression.function !== 'and' && expression.function !== 'or')
            throw new losses_js_1.NotCovered(`it uses ${String(expression.function)}, which this format does not cover`);
        const parts = (0, native_js_1.childObjects)(expression.args, 'expressions').map((part) => readConditionExpression(part, datasets));
        const read = parts.flatMap((part) => part ?? []);
        // A date is empty as a whole, so only the other conditions say which part of it they look at.
        const main = read.find((part) => !isEmptiness(part)) ?? read[0];
        const subjectOf = ({ target, includeChildren }) => (0, validation_js_1.stableText)({ ...target, includeChildren });
        const isAlike = (part) => (isEmptiness(part) ? part.target.column === main.target.column : subjectOf(part) === subjectOf(main));
        if (!main || read.length < parts.length || !read.every(isAlike))
            throw new losses_js_1.NotCovered('it combines conditions on more than one field, or with and without children');
        const conditions = read.map(({ condition }) => condition);
        const set = expression.function === 'and' ? { all: conditions } : { any: conditions };
        return (0, validation_js_1.compact)({ ...main.target, ...(conditions.length === 1 ? conditions[0] : set), includeChildren: main.includeChildren });
    };
    exports.readFilter = readFilter;
    // NetSuite repeats the first of several alternatives or conditions every time it saves or exports a tab, so they pile up
    // in a tab that stays as it is stored.
    const withoutRepeats = (value) => {
        if (Array.isArray(value))
            return value.map((item) => (0, exports.withoutRepeats)(item) ?? null);
        if (!(0, native_js_1.isNativeObject)(value))
            return value;
        const cleaned = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, (0, exports.withoutRepeats)(entry)]));
        if (value.function !== 'and' && value.function !== 'or')
            return cleaned;
        const expressions = [...new Map((0, native_js_1.childObjects)(cleaned.args, 'expressions').map((expression) => [(0, validation_js_1.stableText)(expression), expression])).values()];
        return expressions.length === 1 ? expressions[0] : (0, native_js_1.call)(value.function, { expressions });
    };
    exports.withoutRepeats = withoutRepeats;
    // The limit of a measure filter, on the value of the measure in each row or column.
    const limitExpression = ({ operator, values }, kind, where) => {
        const value = (0, native_js_1.call)('lambdaArgument');
        const limits = values.map((limit) => {
            if (typeof limit !== 'number')
                throw new validation_js_1.ValidationError(`${where}: ${operator} needs a number`);
            if (kind === 'currency')
                return (0, native_js_1.node)('currency', { id: '?', amount: limit });
            return kind === 'duration' ? (0, native_js_1.node)('duration', { ms: Math.round(limit * MS_PER_HOUR) }) : limit;
        });
        return (0, exports.numberCondition)(operator, value, limits, where);
    };
    exports.limitExpression = limitExpression;
    const readLimit = (predicate) => {
        const read = (0, native_js_1.isNativeObject)(predicate) ? (0, exports.readNumberCondition)(predicate) : null;
        if (!read)
            throw new losses_js_1.NotCovered('its limit is not a plain comparison');
        return read.condition;
    };
    exports.readLimit = readLimit;
    // Shared with conditional formats, whose expressions compare the value of a measure.
    const numberCondition = (operator, subject, limits, where) => {
        const plain = operator.replace(/_NOT$/, '');
        const comparison = plainComparison(plain, subject, limits);
        if (!comparison || (operator !== plain && !NEGATED_NUMBER_OPERATORS.includes(operator))) {
            throw new validation_js_1.ValidationError(`${where}: ${operator} does not go with a number here; use one of ${NUMBER_OPERATORS.join(', ')}`);
        }
        return operator === plain ? comparison : (0, native_js_1.call)('not', { a: comparison });
    };
    exports.numberCondition = numberCondition;
    const plainComparison = (operator, subject, limits) => {
        if (operator === 'EMPTY')
            return (0, native_js_1.call)('isNull', { a: subject });
        if (operator === 'BETWEEN')
            return (0, native_js_1.call)('between', { expression: subject, min: limits[0], max: limits[1] });
        return COMPARISONS.includes(operator) ? (0, native_js_1.call)('compare', { comparisonType: operator, a: subject, b: limits[0] }) : null;
    };
    const readNumberCondition = (expression) => {
        const isNegated = expression.function === 'not';
        const inner = isNegated ? (0, native_js_1.childObject)(expression, 'args', 'a') : expression;
        const args = (0, native_js_1.childObject)(inner, 'args');
        if (!inner || !args)
            return null;
        const operatorFor = (plain) => NUMBER_OPERATORS.find((operator) => operator === (isNegated ? `${plain}_NOT` : plain));
        if (inner.function === 'isNull')
            return { subject: args.a, condition: { operator: isNegated ? 'EMPTY_NOT' : 'EMPTY', values: [] } };
        const values = (inner.function === 'between' ? [args.min, args.max] : [args.b]).map(readLimitValue);
        const operator = inner.function === 'between' ? operatorFor('BETWEEN') : operatorFor(String(args.comparisonType));
        if (!operator || (inner.function !== 'between' && inner.function !== 'compare') || values.some((value) => value === null))
            return null;
        return { subject: inner.function === 'between' ? args.expression : args.a, condition: { operator, values } };
    };
    exports.readNumberCondition = readNumberCondition;
    const conditionExpression = (condition, filter, column, where) => {
        const { operator } = condition;
        if (operator === 'EMPTY' || operator === 'EMPTY_NOT') {
            const isNull = (0, native_js_1.call)('isNull', { a: (0, column_use_js_1.fieldExpression)(column) });
            return operator === 'EMPTY' ? isNull : (0, native_js_1.call)('not', { a: isNull });
        }
        if ((0, column_use_js_1.isDateColumn)(column) && (filter.date === undefined || filter.date === 'date'))
            return dateCondition(condition, column, where);
        if (operator === 'ANY_OF' || operator === 'ANY_OF_NOT')
            return listCondition(condition, filter, column, where);
        if (NUMBER_KINDS.includes(column.kind)) {
            const limits = condition.values.map((value) => numberValue(value, operator, where));
            return (0, exports.numberCondition)(operator, (0, column_use_js_1.fieldExpression)(column), limits, where);
        }
        if (column.kind === 'boolean')
            return booleanCondition(condition, column, where);
        throw new validation_js_1.ValidationError(`${where}: ${operator} does not work on ${filter.column} in a pivot or chart; use ${filter.date ? 'ANY_OF with numbers, ' : 'ANY_OF, '}ANY_OF_NOT, EMPTY or EMPTY_NOT, or put the condition in the dataset`);
    };
    const listCondition = ({ operator, values }, filter, column, where) => {
        if (column.kind === 'currency' || column.kind === 'boolean') {
            throw new validation_js_1.ValidationError(`${where}: ${operator} does not work on ${filter.column}; use ${column.kind === 'boolean' ? 'IS with true or false' : 'EQUAL, BETWEEN or another comparison'}`);
        }
        const given = values.filter((value) => value !== null);
        const wantsBlanks = given.length < values.length;
        if (filter.includeChildren && wantsBlanks && given.length > 0) {
            const instead = operator === 'ANY_OF' ? 'put the condition in the dataset, with "compare":"path" for the children' : 'use two filters, this one without null and one with EMPTY_NOT';
            throw new validation_js_1.ValidationError(`${where}: NetSuite finds nothing when one filter takes both children and blanks; ${instead}`);
        }
        const alternatives = [
            ...(given.length === 0 ? [] : filter.includeChildren ? given.map((value) => childOf(value, column, where)) : [anyOf(given, filter, column, where)]),
            ...(wantsBlanks ? [(0, native_js_1.call)('isNull', { a: listSubject(filter, column, where) })] : []),
        ];
        const matches = alternatives.length === 1 ? alternatives[0] : (0, native_js_1.call)('or', { expressions: alternatives });
        return operator === 'ANY_OF' ? matches : (0, native_js_1.call)('not', { a: matches });
    };
    const anyOf = (values, filter, column, where) => {
        const isRecord = column.kind === 'record' || column.kind === 'period';
        const set = values.map((value) => {
            if (isRecord || column.kind === 'id')
                return recordKey(value, column, where);
            if (column.kind === 'text' || column.kind === 'multiSelect')
                return textValue(value, where);
            return numberValue(value, 'ANY_OF', where);
        });
        return (0, native_js_1.call)('anyOf', { set, expression: isRecord ? (0, native_js_1.call)('recordKey', { record: (0, column_use_js_1.fieldExpression)(column) }) : listSubject(filter, column, where) });
    };
    const listSubject = (filter, column, where) => (0, column_use_js_1.isDateColumn)(column) ? (0, column_use_js_1.useExpression)({ column: filter.column, date: filter.date, weekBased: filter.weekBased }, column, where) : (0, column_use_js_1.fieldExpression)(column);
    const childOf = (value, column, where) => (0, native_js_1.call)('childOf', { parent: recordKey(value, column, where), hierarchy: column_use_js_1.PARENT_HIERARCHY, child: (0, native_js_1.call)('recordKey', { record: (0, column_use_js_1.fieldExpression)(column) }) });
    const recordKey = (value, column, where) => {
        if (column.hasTextKeys && typeof value === 'string')
            return (0, native_js_1.node)('simpleRecordKey', { value });
        const id = Number(value);
        if (column.hasTextKeys || !['string', 'number'].includes(typeof value) || !Number.isInteger(id)) {
            throw new validation_js_1.ValidationError(`${where}: ${column.alias} is filtered by internal ids${column.hasTextKeys ? ' such as "CustInvc"' : ', such as 5'}; got ${JSON.stringify(value)}`);
        }
        return (0, native_js_1.node)('simpleRecordKey', { value: id });
    };
    const textValue = (value, where) => {
        if (typeof value !== 'string' && typeof value !== 'number')
            throw new validation_js_1.ValidationError(`${where}: expected text, got ${JSON.stringify(value)}`);
        return String(value);
    };
    const numberValue = (value, operator, where) => {
        if (typeof value !== 'number')
            throw new validation_js_1.ValidationError(`${where}: ${operator} needs a number, got ${JSON.stringify(value)}`);
        return value;
    };
    // The editor shows "is false" as false or empty.
    const booleanCondition = ({ operator, values }, column, where) => {
        if (operator !== 'IS' || typeof values[0] !== 'boolean')
            throw new validation_js_1.ValidationError(`${where}: use {"operator":"IS","values":[true]} or [false] on ${column.alias}`);
        const field = (0, column_use_js_1.fieldExpression)(column);
        const equals = (0, native_js_1.call)('equals', { b: values[0], a: field });
        return values[0] ? equals : (0, native_js_1.call)('or', { expressions: [equals, (0, native_js_1.call)('isNull', { a: field })] });
    };
    const dateCondition = ({ operator, values }, column, where) => {
        const subject = column.kind === 'datetime'
            ? (0, native_js_1.call)('truncateDateTime', { unit: 'minutes', dateTime: (0, column_use_js_1.fieldExpression)(column) })
            : (0, column_use_js_1.useExpression)({ column: column.alias }, column, where);
        const plain = operator.replace(/_NOT$/, '');
        const comparison = plain === 'WITHIN' ? within(values, subject, column, where) : compareDate(plain, values[0], subject, column, where);
        if (operator !== plain && !NEGATED_DATE_OPERATORS.includes(operator))
            throw new validation_js_1.ValidationError(`${where}: use one of ${DATE_FILTER_OPERATORS.join(', ')}`);
        return operator === plain ? comparison : (0, native_js_1.call)('not', { a: comparison });
    };
    const within = (values, subject, column, where) => {
        const [first, second] = values;
        if ((0, conditions_js_1.isRange)(first))
            return (0, native_js_1.call)('inRange', { value: subject, range: (0, native_js_1.call)('dateRangeSelectorId', { selectorId: (0, dates_js_1.rangeCode)(first.range, where) }) });
        return (0, native_js_1.call)('between', { max: dateLimit(second, column, 'end', where), expression: subject, min: dateLimit(first, column, 'start', where) });
    };
    const compareDate = (plain, value, subject, column, where) => {
        const comparisonType = DATE_COMPARISONS[plain];
        if (!comparisonType)
            throw new validation_js_1.ValidationError(`${where}: ${plain} does not work on a date here; use one of ${DATE_FILTER_OPERATORS.join(', ')}`);
        if (!(0, conditions_js_1.isRange)(value)) {
            if (plain === 'ON' && column.kind === 'datetime' && (0, dates_js_1.isIsoDate)(value)) {
                throw new validation_js_1.ValidationError(`${where}: ${column.alias} has a time, so ON needs one too; for a whole day use WITHIN with that day twice`);
            }
            return (0, native_js_1.call)('compare', { comparisonType, a: subject, b: dateLimit(value, column, plain === 'AFTER' || plain === 'ON_OR_BEFORE' ? 'end' : 'start', where) });
        }
        if ((0, conditions_js_1.edgeOf)(plain, value) !== 'end') {
            throw new validation_js_1.ValidationError(`${where}: pivots and charts always compare with the last day of a range, so ${plain} the start of ${value.range} is not possible; use WITHIN, a fixed date, AFTER with the range before it, or "edge":"end" if you do mean the last day`);
        }
        return (0, native_js_1.call)('compare', { comparisonType, a: subject, b: (0, native_js_1.call)('dateSelectorId', { selectorId: (0, dates_js_1.rangeCode)(value.range, where), startExpected: false }) });
    };
    // A plain day compared with a date and time stands for its first or last minute.
    const dateLimit = (value, column, edge, where) => {
        if (typeof value !== 'string') {
            throw new validation_js_1.ValidationError(`${where}: pivots and charts compare with a date or a range such as {"range":"LAST_ROLLING_YEAR"}, got ${JSON.stringify(value)}; put a relative date or an accounting period in the criteria of the dataset`);
        }
        if (column.kind === 'datetime')
            return (0, native_js_1.node)('localDateTime', { ms: (0, dates_js_1.isoToStoredMs)((0, dates_js_1.isIsoDate)(value) ? `${value}T${edge === 'end' ? '23:59' : '00:00'}` : value) });
        if (!(0, dates_js_1.isIsoDate)(value))
            throw new validation_js_1.ValidationError(`${where}: ${column.alias} has no time, so write the date as 2026-01-31`);
        return (0, native_js_1.node)('localDate', { ms: (0, dates_js_1.isoToStoredMs)(value) });
    };
    const isEmptiness = ({ condition: { operator } }) => operator === 'EMPTY' || operator === 'EMPTY_NOT';
    const readConditionExpression = (expression, datasets) => readBoolean(expression, datasets) ?? readList(expression, datasets) ?? readDate(expression, datasets) ?? readNumber(expression, datasets);
    const readNumber = (expression, datasets) => {
        const read = (0, exports.readNumberCondition)(expression);
        if (!read || !(0, native_js_1.isNativeObject)(read.subject) || read.subject.function !== 'field')
            return null;
        return { target: { column: (0, column_use_js_1.columnName)(read.subject, datasets) }, condition: read.condition };
    };
    const readBoolean = (expression, datasets) => {
        const parts = alternatives(expression);
        const equals = parts.filter((part) => part.function === 'equals');
        const blanks = parts.filter((part) => part.function === 'isNull');
        const args = (0, native_js_1.childObject)(equals[0], 'args');
        if (typeof args?.b !== 'boolean' || equals.length + blanks.length !== parts.length || new Set(equals.map(validation_js_1.stableText)).size !== 1)
            return null;
        if (args.b && blanks.length > 0)
            return null;
        const column = (0, column_use_js_1.columnName)(args.a, datasets);
        if (blanks.some((part) => (0, column_use_js_1.readUse)((0, native_js_1.childObject)(part, 'args')?.a, datasets).column !== column))
            return null;
        return { target: { column }, condition: { operator: 'IS', values: [args.b] } };
    };
    // The editor sometimes wraps "false or empty" in itself again.
    const alternatives = (expression) => expression.function === 'or' ? (0, native_js_1.childObjects)(expression.args, 'expressions').flatMap(alternatives) : [expression];
    // anyOf and childOf, with an "or … is empty" when blanks are wanted too, and a "not" around it all.
    const readList = (expression, datasets) => {
        const isNegated = expression.function === 'not';
        const inner = isNegated ? (0, native_js_1.childObject)(expression, 'args', 'a') : expression;
        if (!inner)
            return null;
        const parts = inner.function === 'or' ? (0, native_js_1.childObjects)(inner.args, 'expressions') : [inner];
        const lists = parts.filter((part) => part.function === 'anyOf' || part.function === 'childOf');
        const blanks = parts.filter((part) => part.function === 'isNull');
        if (lists.length === 0 || lists.length + blanks.length !== parts.length)
            return null;
        const targets = lists.map((part) => readListTarget(part, datasets));
        if (blanks.some((part) => (0, column_use_js_1.readUse)((0, native_js_1.childObject)(part, 'args')?.a, datasets).column !== targets[0].column))
            return null;
        if (new Set(targets.map((target) => JSON.stringify(target))).size !== 1 || new Set(lists.map((part) => part.function)).size !== 1)
            return null;
        const values = lists.flatMap((part) => (part.function === 'childOf' ? [(0, native_js_1.childObject)(part, 'args')?.parent ?? null] : (0, native_js_1.childList)(part.args, 'set'))).map(readSetValue);
        // The page can have the blank among the values, too.
        const wantsBlanks = blanks.length > 0 || values.includes(null);
        return {
            target: targets[0],
            condition: { operator: isNegated ? 'ANY_OF_NOT' : 'ANY_OF', values: [...values.filter((value) => value !== null), ...(wantsBlanks ? [null] : [])] },
            ...(lists[0].function === 'childOf' ? { includeChildren: true } : {}),
        };
    };
    const readListTarget = (part, datasets) => {
        const subject = (0, native_js_1.childObject)(part, 'args', part.function === 'childOf' ? 'child' : 'expression');
        if (subject?.function === 'recordKey')
            return { column: (0, column_use_js_1.columnName)((0, native_js_1.childObject)(subject, 'args')?.record, datasets) };
        const { column, date, weekBased, ...rest } = (0, column_use_js_1.readUse)(subject ?? undefined, datasets);
        if (Object.keys(rest).length > 0)
            throw new losses_js_1.NotCovered('it filters on a converted or hierarchical value');
        return (0, validation_js_1.compact)({ column, date: subject?.function === 'dateTimeProperty' ? date ?? 'date' : undefined, weekBased });
    };
    const readSetValue = (value) => {
        const plain = (0, native_js_1.isNativeObject)(value) ? (value._T_ === 'simpleRecordKey' ? value.value : value.amount) : value;
        if (plain === undefined || (0, native_js_1.isNativeObject)(plain) || Array.isArray(plain))
            throw new losses_js_1.NotCovered('it compares with a value this format does not cover');
        return plain;
    };
    const readDate = (expression, datasets) => {
        const isNegated = expression.function === 'not';
        const inner = isNegated ? (0, native_js_1.childObject)(expression, 'args', 'a') : expression;
        const args = (0, native_js_1.childObject)(inner, 'args');
        if (!inner || !args)
            return null;
        const subject = inner.function === 'inRange' ? args.value : inner.function === 'between' ? args.expression : args.a;
        const target = readDateTarget(subject, datasets);
        if (!target)
            return null;
        if (inner.function === 'inRange') {
            const range = (0, stored_criteria_js_1.knownName)((0, native_js_1.childObject)(args, 'range', 'args')?.selectorId, dates_js_1.rangeNameForCode);
            return { target, condition: { operator: isNegated ? 'WITHIN_NOT' : 'WITHIN', values: [{ range }] } };
        }
        if (inner.function === 'between') {
            return { target, condition: { operator: isNegated ? 'WITHIN_NOT' : 'WITHIN', values: [readDateLimit(args.min), readDateLimit(args.max)] } };
        }
        const plain = Object.keys(DATE_COMPARISONS).find((name) => DATE_COMPARISONS[name] === args.comparisonType);
        const operator = DATE_FILTER_OPERATORS.find((candidate) => candidate === (isNegated ? `${plain}_NOT` : plain));
        return inner.function === 'compare' && operator ? { target, condition: { operator, values: [readDateLimit(args.b, operator)] } } : null;
    };
    const readDateTarget = (subject, datasets) => {
        const args = (0, native_js_1.childObject)(subject, 'args');
        if (!args || !(0, native_js_1.isNativeObject)(subject))
            return null;
        if (subject.function === 'truncateDateTime')
            return { column: (0, column_use_js_1.columnName)(args.dateTime, datasets) };
        if (subject.function !== 'dateTimeProperty' || ![undefined, 'date'].includes((0, column_use_js_1.readDatePart)(args).date))
            return null;
        return { column: (0, column_use_js_1.columnName)(args.dateTime, datasets) };
    };
    const readDateLimit = (value, operator) => {
        const ms = (0, native_js_1.numberOf)((0, native_js_1.childObject)(value)?.ms);
        if ((0, native_js_1.isNativeObject)(value) && ms !== undefined)
            return value._T_ === 'localDateTime' ? (0, dates_js_1.storedMsToIsoDateTime)(ms) : (0, dates_js_1.storedMsToIsoDate)(ms);
        const selector = (0, native_js_1.childObject)(value, 'args');
        if (!(0, native_js_1.isNativeObject)(value) || value.function !== 'dateSelectorId' || !selector || !operator)
            throw new losses_js_1.NotCovered('its date is not in a form this format covers');
        const range = (0, stored_criteria_js_1.knownName)(selector.selectorId, dates_js_1.rangeNameForCode);
        const edge = selector.startExpected === true ? 'start' : 'end';
        return edge === (0, conditions_js_1.edgeOf)(operator, { range }) ? { range } : { range, edge };
    };
    const readLimitValue = (value) => {
        if (typeof value === 'number')
            return value;
        if (!(0, native_js_1.isNativeObject)(value))
            return null;
        if (value._T_ === 'duration')
            return ((0, native_js_1.numberOf)(value.ms) ?? 0) / MS_PER_HOUR;
        return (0, native_js_1.numberOf)(value.amount) ?? null;
    };
    const MS_PER_HOUR = 3600000;
    const NUMBER_KINDS = ['integer', 'decimal', 'percent', 'currency'];
    const COMBINED_KINDS = [...NUMBER_KINDS, 'date', 'datetime'];
    const COMPARISONS = ['EQUAL', 'GREATER', 'GREATER_OR_EQUAL', 'LESS', 'LESS_OR_EQUAL'];
    const NEGATED_NUMBER_OPERATORS = ['EQUAL_NOT', 'BETWEEN_NOT', 'EMPTY_NOT'];
    const NUMBER_OPERATORS = ['EQUAL', 'GREATER', 'GREATER_OR_EQUAL', 'LESS', 'LESS_OR_EQUAL', 'BETWEEN', 'EMPTY', ...NEGATED_NUMBER_OPERATORS];
    const DATE_COMPARISONS = { ON: 'EQUAL', AFTER: 'GREATER', ON_OR_AFTER: 'GREATER_OR_EQUAL', BEFORE: 'LESS', ON_OR_BEFORE: 'LESS_OR_EQUAL' };
    const NEGATED_DATE_OPERATORS = ['ON_NOT', 'WITHIN_NOT'];
    const DATE_FILTER_OPERATORS = ['ON', 'ON_NOT', 'BEFORE', 'ON_OR_BEFORE', 'AFTER', 'ON_OR_AFTER', 'WITHIN', 'WITHIN_NOT', 'EMPTY', 'EMPTY_NOT'];
});
