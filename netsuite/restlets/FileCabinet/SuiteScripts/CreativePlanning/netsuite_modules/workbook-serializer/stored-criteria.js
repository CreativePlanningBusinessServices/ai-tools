/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Conditions the way datasets and tables store them: a "filter" node with an operator and
 *   typed values per condition. Used for the criteria of datasets and for the filters and conditional
 *   formats of tables. Pivots and charts store theirs as expressions instead; see tab-filters.ts.
 */
define(["require", "exports", "./conditions.js", "./dataset-definition.js", "./dates.js", "./losses.js", "./native.js", "./validation.js"], function (require, exports, conditions_js_1, dataset_definition_js_1, dates_js_1, losses_js_1, native_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.knownName = exports.checkTimes = exports.readStoredField = exports.storedBaseRecord = exports.storedField = exports.readStoredValues = exports.readOperator = exports.readStoredFilter = exports.isPicked = exports.storedValues = exports.checkCondition = exports.storedFilter = exports.nameState = exports.plainState = void 0;
    // How a column shows its plain value: the internal id of a record, the amount in its own currency.
    const plainState = (kind, isFormula) => ({ state: 'raw', context: { name: kind === 'currency' || isFormula ? 'DEFAULT' : 'IDENTIFIER' } });
    exports.plainState = plainState;
    const nameState = () => ({ state: 'display', context: { name: 'DISPLAY' } });
    exports.nameState = nameState;
    // "meta" tells the page which of its editors shows the filter. With another one, or values in another form, the page
    // filters all the same, but the filter cannot be changed there. In a list it looks up the names of records; anything
    // else shows as an empty line without a label.
    const storedFilter = (given, subject, options, where) => {
        (0, exports.checkCondition)(given, subject, options, where);
        const condition = withPickedBlank(given, subject.kind);
        const isTyped = (0, conditions_js_1.isNaming)(options.compare);
        const { subType, values } = isTyped ? { subType: CHOICES, values: condition.values.map((value) => typedName(value, where)) } : (0, exports.storedValues)(condition, subject, where);
        const { state, context } = options.compare ? COMPARED_STATES[options.compare] : { state: subject.state, context: filterContext(subject.context, subType) };
        return (0, native_js_1.node)('filter', {
            operator: { code: condition.operator },
            meta: { subType, selectorType: subType !== CHOICES ? null : isTyped ? 'custom-values' : 'field-values' },
            expressions: values.map((value) => ({ value, label: subType === CHOICES && (isTyped || value.type !== 'KEY') ? value.value ?? null : null, subType: null, uiData: [] })),
            field: subject.field,
            targetFieldContext: context,
            fieldStateName: state,
            caseSensitive: options.caseSensitive === true,
        });
    };
    exports.storedFilter = storedFilter;
    // Finds what NetSuite would only answer with an unexpected error, or save and then fail to show.
    const checkCondition = (condition, type, options, where) => {
        if ((0, conditions_js_1.isNaming)(options.compare)) {
            if (type.kind === 'record' || type.kind === 'period')
                return;
            throw new validation_js_1.ValidationError(`${where}: "compare":"${options.compare}" only goes with a field that points to a record, such as class`);
        }
        (0, exports.storedValues)(condition, type, where);
        (0, conditions_js_1.refusePeriodEnd)(condition, where);
        if (options.caseSensitive && type.kind !== 'text' && type.kind !== 'longText')
            throw new validation_js_1.ValidationError(`${where}: caseSensitive only goes with text`);
    };
    exports.checkCondition = checkCondition;
    // The values with their stored types; conditional formats use them without the filter around them.
    const storedValues = (condition, type, where) => {
        const { kind } = type;
        const { operator, values } = condition;
        const subType = KINDS[kind].editor;
        checkOperatorFits(operator, kind, where);
        if (values.some(conditions_js_1.isGroup))
            return { subType: CHOICES, values: values.map((value) => groupValue(value, where)) };
        if (EMPTINESS.includes(operator))
            return { subType, values: [] };
        if ((0, conditions_js_1.isListOperator)(operator))
            return { subType: CHOICES, values: values.map((value) => choiceValue(value, type, where)) };
        if (conditions_js_1.DATE_OPERATORS.includes(operator))
            return dateValues(condition, kind, where);
        if (conditions_js_1.NUMBER_OPERATORS.includes(operator))
            return { subType, values: values.map((value) => numberValue(value, kind, where)) };
        if (kind === 'boolean')
            return { subType, values: values.map((value) => booleanValue(value, where)) };
        return { subType, values: values.map((value) => ({ type: kind === 'longText' ? 'CLOBTEXT' : 'STRING', value: textValue(value, where) })) };
    };
    exports.storedValues = storedValues;
    // What is picked from a list, a calendar of ranges or yes/no, rather than compared with values of its own.
    const isPicked = (filter) => PICKED.includes((0, native_js_1.textOf)((0, native_js_1.childObject)(filter, 'meta')?.subType) ?? '');
    exports.isPicked = isPicked;
    // To the page a record without a value is one more choice in its list; it has no "is empty" there.
    const withPickedBlank = (condition, kind) => {
        if (KINDS[kind].editor !== CHOICES || !EMPTINESS.includes(condition.operator))
            return condition;
        return { operator: condition.operator === 'EMPTY' ? 'ANY_OF' : 'ANY_OF_NOT', values: [null] };
    };
    // The page keeps a name that was typed in as both the key and the label.
    const typedName = (value, where) => {
        if (value === null)
            throw new validation_js_1.ValidationError(`${where}: the page takes no blank among names; filter by internal ids, with null for a blank, or use the criteria of the dataset`);
        return { type: 'KEY', value: String(value) };
    };
    // Names the operators that do work, because NetSuite only says "An unexpected SuiteScript error has occurred".
    const checkOperatorFits = (operator, kind, where) => {
        const { name, operators } = KINDS[kind];
        if (operators.includes(operator))
            return;
        const isForNames = kind === 'record' && (operator === 'IS' || operator === 'IS_NOT' || conditions_js_1.TEXT_OPERATORS.includes(operator));
        const hint = isForNames ? '; the criteria of a dataset compare names with it when you add "compare":"name", or "path" for the names of all levels' : '';
        throw new validation_js_1.ValidationError(`${where}: ${operator} does not go with a ${name} column; use one of ${operators.join(', ')}${hint}`);
    };
    // The filter of a table compares a converted amount when it converts it like its column does, so that says it.
    const readStoredFilter = (filter, columnContext) => {
        const operator = (0, exports.readOperator)(filter);
        const unsaid = (0, dataset_definition_js_1.unsaidContext)(contextOf(filter), operator);
        const isAsInColumn = contextOf(filter) === 'CONVERTED' && (0, validation_js_1.stableText)(filter.targetFieldContext) === (0, validation_js_1.stableText)(columnContext);
        if (unsaid !== undefined && !isAsInColumn)
            throw new losses_js_1.NotCovered(unsaid);
        const compare = (0, conditions_js_1.comparedIn)(contextOf(filter), operator);
        const stored = (0, native_js_1.childObjects)(filter, 'expressions').map((expression) => (0, native_js_1.childObject)(expression, 'value'));
        const isText = (0, conditions_js_1.isNaming)(compare) || stored.some((value) => value?.type === 'STRING' || value?.type === 'CLOBTEXT');
        const condition = (0, conditions_js_1.isNaming)(compare) ? { operator, values: stored.map((name) => plainValue(name?.value, false)) } : (0, conditions_js_1.withPlainEmptiness)({ operator, values: (0, exports.readStoredValues)(operator, stored) });
        return (0, validation_js_1.compact)({ condition, caseSensitive: (isText && filter.caseSensitive === true) || undefined, compare });
    };
    exports.readStoredFilter = readStoredFilter;
    const contextOf = (filter) => (0, native_js_1.childObject)(filter, 'targetFieldContext')?.name;
    const readOperator = (holder) => {
        const code = (0, native_js_1.childObject)(holder, 'operator')?.code;
        const operator = conditions_js_1.OPERATORS.find((candidate) => candidate === code);
        if (!operator)
            throw new losses_js_1.NotCovered(`the operator ${String(code)}`);
        return operator;
    };
    exports.readOperator = readOperator;
    const readStoredValues = (operator, stored) => {
        const [first, second] = stored;
        if ((0, conditions_js_1.isWithin)(operator) && (first?.type === 'DATE_RANGE' || first?.type === 'PERIOD')) {
            if (!second || (first.dateId ?? first.code) !== (second.dateId ?? second.code))
                throw new losses_js_1.NotCovered('it runs from one range to another');
            return [readValue(first, operator)];
        }
        return stored.map((value) => readValue(value, operator));
    };
    exports.readStoredValues = readStoredValues;
    // A field the way datasets, table filters and criteria store it. NetSuite corrects targetRecordType and
    // the fields of a formula when it saves, but refuses a join without one.
    const storedField = ({ field, formula, type }, uniqueId, baseType, label) => {
        if (field === undefined)
            return (0, native_js_1.node)('dataSetFormula', { formula: (0, native_js_1.node)('formula', { id: uniqueId, uniqueId, label: label ?? 'Formula', formulaSQL: formula ?? '', dataType: type ?? 'STRING' }), fields: [] });
        const { fieldId } = (0, dataset_definition_js_1.splitFieldPath)(field);
        return (0, native_js_1.node)('fieldReference', {
            id: fieldId,
            label: label ?? fieldId,
            joinTrail: { baseRecord: (0, exports.storedBaseRecord)(baseType), joins: field.split('.').slice(0, -1).map((id) => ({ id, targetRecordType: 'record' })) },
            uniqueId: field,
            fieldValidityState: 'VALID',
        });
    };
    exports.storedField = storedField;
    const storedBaseRecord = (baseType) => ({ id: baseType, label: baseType.charAt(0).toUpperCase() + baseType.slice(1) });
    exports.storedBaseRecord = storedBaseRecord;
    const readStoredField = (field) => {
        const reference = (0, native_js_1.childObject)(field);
        const formula = (0, native_js_1.childObject)(reference, 'formula');
        if (formula)
            return { formula: (0, native_js_1.textOf)(formula.formulaSQL) ?? '', type: readFormulaType(formula.dataType) };
        const path = (0, native_js_1.textOf)(reference?.uniqueId);
        if (!path)
            throw new losses_js_1.NotCovered('it has no field');
        return { field: path };
    };
    exports.readStoredField = readStoredField;
    const readFormulaType = (stored) => {
        const type = dataset_definition_js_1.FORMULA_TYPES.find((candidate) => candidate === stored);
        if (!type)
            throw new losses_js_1.NotCovered(`the formula type ${String(stored)}`);
        return type;
    };
    // A list is picked by id whatever the column shows; anything else compares with what the column shows.
    const filterContext = (context, subType) => {
        if (subType === 'date-periods')
            return { name: 'IDENTIFIER' };
        const name = subType === CHOICES ? PICKED_BY[String(context.name)] : undefined;
        return name ? { name } : context;
    };
    const groupValue = (value, where) => {
        if (!(0, conditions_js_1.isGroup)(value))
            throw new validation_js_1.ValidationError(`${where}: {"group":…} cannot be mixed with other values`);
        return { type: 'NAMED_GROUP', id: value.group, recordIdentifier: value.recordType, label: `{${value.group}}` };
    };
    const choiceValue = (value, { kind, hasTextKeys }, where) => {
        if (value === null)
            return { type: kind === 'text' ? 'STRING' : 'KEY', value };
        if (kind === 'text')
            return { type: 'STRING', value: textValue(value, where) };
        if (kind === 'integer' || kind === 'decimal' || kind === 'id')
            return numberValue(value, kind, where);
        const isPlain = typeof value === 'string' || typeof value === 'number';
        if (!isPlain || (hasTextKeys === false && !WHOLE_NUMBER.test(String(value)))) {
            throw new validation_js_1.ValidationError(`${where}: expected an internal id such as ${hasTextKeys ? '"CustInvc"' : '5'}, got ${JSON.stringify(value)}; to compare names add "compare":"name"`);
        }
        return { type: 'KEY', value: String(value) };
    };
    // Durations are given in hours, as N/dataset and N/query take them, and stored in milliseconds.
    const numberValue = (value, kind, where) => {
        if (typeof value !== 'number')
            throw new validation_js_1.ValidationError(`${where}: expected a number, got ${JSON.stringify(value)}`);
        if (kind === 'duration')
            return { type: 'DURATION', value: Math.round(value * MS_PER_HOUR) };
        if (kind === 'currency')
            return { type: 'CURRENCY_HIGH_PRECISION_AMOUNT', value };
        if (kind === 'percent')
            return { type: 'PERCENT', value };
        return { type: kind !== 'decimal' && Number.isInteger(value) ? 'INTEGER' : 'FLOAT', value };
    };
    const booleanValue = (value, where) => {
        if (typeof value !== 'boolean')
            throw new validation_js_1.ValidationError(`${where}: expected true or false, got ${JSON.stringify(value)}`);
        return { type: 'BOOLEAN', value };
    };
    const textValue = (value, where) => {
        if (typeof value === 'string')
            return value;
        throw new validation_js_1.ValidationError(`${where}: expected text, got ${JSON.stringify(value)}${typeof value === 'number' ? `; write it as "${value}"` : ''}`);
    };
    const dateValues = ({ operator, values }, kind, where) => {
        const [first] = values;
        if (kind === 'period' || (0, conditions_js_1.isPeriod)(first)) {
            if (kind !== 'period')
                throw new validation_js_1.ValidationError(`${where}: {"period":…} only goes with an accounting period; use {"range":…} or dates`);
            if (!(0, conditions_js_1.isPeriod)(first))
                throw new validation_js_1.ValidationError(`${where}: compare an accounting period with {"period":"LAST_PERIOD"}, or pick periods by internal id with ANY_OF`);
            const code = (0, dates_js_1.periodCode)(first.period, where);
            const adjustmentperiodtype = first.adjustments ? 'ALL' : 'NOT_LAST';
            return { subType: 'date-periods', values: storedEdges(operator, first).map((periodType) => ({ type: 'PERIOD', code, periodType, adjustmentperiodtype })) };
        }
        if ((0, conditions_js_1.isRange)(first)) {
            const dateId = (0, dates_js_1.rangeCode)(first.range, where);
            return { subType: 'date-ranges', values: storedEdges(operator, first).map((dateType) => ({ type: 'DATE_RANGE', dateId, dateType })) };
        }
        if ((0, conditions_js_1.isRelative)(first)) {
            return {
                subType: 'date-relative-conditions',
                values: values.filter(conditions_js_1.isRelative).map(({ relative, value }) => ({ type: 'DATE_RELATIVE', amount: value, code: (0, dates_js_1.relativeUnitCode)(relative, where), label: '' })),
            };
        }
        (0, exports.checkTimes)(operator, values, kind, where);
        if (kind === 'date')
            return { subType: 'date-conditions', values: values.map((value) => ({ type: 'DATE', value: String(value) })) };
        return { subType: 'date-time-conditions', values: values.map((value) => ({ type: 'DATETIME', value: `${withSeconds(String(value))}.000` })) };
    };
    // NetSuite refuses a plain day on a field with a time, and guessing the time would drop part of a day.
    const checkTimes = (operator, values, kind, where) => {
        const plainDay = values.find(dates_js_1.isIsoDate);
        if (kind === 'datetime' && plainDay !== undefined) {
            throw new validation_js_1.ValidationError(`${where}: this field has a time, so write ${plainDay}T00:00; for whole days combine {"operator":"ON_OR_AFTER"} the first day at T00:00 with {"operator":"BEFORE"} the day after the last at T00:00`);
        }
        const timed = values.find((value) => typeof value === 'string' && !(0, dates_js_1.isIsoDate)(value));
        if (kind === 'date' && timed !== undefined)
            throw new validation_js_1.ValidationError(`${where}: this field has no time, so write ${String(timed).slice(0, 10)}`);
    };
    exports.checkTimes = checkTimes;
    const storedEdges = (operator, value) => ((0, conditions_js_1.isWithin)(operator) ? ['START', 'END'] : [(0, conditions_js_1.edgeOf)(operator, value).toUpperCase()]);
    const withSeconds = (iso) => (iso.length === 16 ? `${iso}:00` : iso);
    const readValue = (stored, operator) => {
        switch (stored?.type) {
            case 'DATE_RANGE':
                return (0, validation_js_1.compact)({ range: (0, exports.knownName)(stored.dateId, dates_js_1.rangeNameForCode), edge: (0, conditions_js_1.unusualEdge)(operator, stored.dateType) });
            case 'PERIOD': {
                const period = (0, validation_js_1.compact)({ period: (0, exports.knownName)(stored.code, dates_js_1.periodNameForCode), adjustments: stored.adjustmentperiodtype === 'ALL' || undefined });
                return (0, conditions_js_1.isOnePeriod)(period) ? period : (0, validation_js_1.compact)({ ...period, edge: (0, conditions_js_1.unusualEdge)(operator, stored.periodType) });
            }
            case 'DATE_RELATIVE':
                return { relative: (0, exports.knownName)(stored.code, dates_js_1.relativeUnitForCode), value: (0, native_js_1.numberOf)(stored.amount) ?? 0 };
            case 'NAMED_GROUP':
                return { group: (0, native_js_1.textOf)(stored.id) ?? '', recordType: (0, native_js_1.textOf)(stored.recordIdentifier) ?? 'employee' };
            case 'DATETIME':
                return String(stored.value).replace(/\.\d+$/, '');
            case 'DURATION':
                return Number(stored.value) / MS_PER_HOUR;
            case undefined:
                throw new losses_js_1.NotCovered('one of its values is not a plain value');
            default:
                return plainValue(stored?.value, conditions_js_1.NUMBER_OPERATORS.includes(operator) || stored?.type === 'KEY');
        }
    };
    const knownName = (code, nameForCode) => {
        const name = nameForCode((0, native_js_1.textOf)(code) ?? '');
        if (name === undefined)
            throw new losses_js_1.NotCovered(`it uses ${JSON.stringify(code)}, which is no relative date or period that this format knows`);
        return name;
    };
    exports.knownName = knownName;
    // Numbers and internal ids are sometimes stored as text. Only null is a blank.
    const plainValue = (value, isNumeric) => {
        if (isNumeric && typeof value === 'string' && PLAIN_NUMBER.test(value))
            return Number(value);
        if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')
            return value;
        throw new losses_js_1.NotCovered('it compares with a value this format does not cover');
    };
    const CHOICES = 'values';
    const PICKED = [CHOICES, 'date-ranges', 'date-periods', 'boolean'];
    const COMPARED_STATES = {
        name: (0, exports.nameState)(),
        path: { state: 'hierarchy', context: { name: 'HIERARCHY' } },
        consolidated: { state: 'consolidated', context: { name: 'CONSOLIDATED' } },
    };
    const PICKED_BY = { DISPLAY: 'IDENTIFIER', HIERARCHY: 'HIERARCHY_IDENTIFIER' };
    const MS_PER_HOUR = 3600000;
    const WHOLE_NUMBER = /^-?\d+$/;
    const PLAIN_NUMBER = /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/;
    const EMPTINESS = ['EMPTY', 'EMPTY_NOT'];
    const LISTS = ['ANY_OF', 'ANY_OF_NOT'];
    const COMPARISONS = ['EQUAL', 'EQUAL_NOT', 'GREATER', 'GREATER_OR_EQUAL', 'LESS', 'LESS_OR_EQUAL', 'BETWEEN', 'BETWEEN_NOT'];
    const DAYS = ['ON', 'ON_NOT', 'BEFORE', 'ON_OR_BEFORE', 'AFTER', 'ON_OR_AFTER', 'WITHIN', 'WITHIN_NOT'];
    const TEXTS = ['IS', 'IS_NOT', 'CONTAIN', 'CONTAIN_NOT', 'START_WITH', 'START_WITH_NOT'];
    const MULTIPLE_SELECT = ['MN_INCLUDE', 'MN_INCLUDE_ALL', 'MN_INCLUDE_EXACTLY', 'MN_EXCLUDE', 'MN_EXCLUDE_ALL', 'MN_EXCLUDE_EXACTLY'];
    // What the editors of the page offer, and the one that compares with values (ranges and lists have their own). To
    // NetSuite a multiple select is never empty, not even without a choice.
    const KINDS = {
        id: { name: 'internal id', editor: 'numeric-conditions', operators: [...LISTS, ...COMPARISONS, ...EMPTINESS] },
        record: { name: 'record', editor: CHOICES, operators: [...LISTS, ...EMPTINESS] },
        multiSelect: { name: 'multiple select', editor: CHOICES, operators: MULTIPLE_SELECT },
        period: { name: 'accounting period', editor: CHOICES, operators: [...LISTS, ...DAYS, ...EMPTINESS] },
        text: { name: 'text', editor: 'string-conditions', operators: [...TEXTS, 'ENDWITH', 'ENDWITH_NOT', ...LISTS, ...EMPTINESS] },
        longText: { name: 'long text', editor: 'string-conditions', operators: [...TEXTS, ...EMPTINESS] },
        integer: { name: 'whole number', editor: 'numeric-conditions', operators: [...COMPARISONS, ...LISTS, ...EMPTINESS] },
        decimal: { name: 'number', editor: 'numeric-conditions', operators: [...COMPARISONS, ...LISTS, ...EMPTINESS] },
        percent: { name: 'percent', editor: 'numeric-conditions', operators: [...COMPARISONS, ...EMPTINESS] },
        currency: { name: 'currency', editor: 'numeric-conditions', operators: [...COMPARISONS, ...EMPTINESS] },
        date: { name: 'date', editor: 'date-conditions', operators: [...DAYS, ...EMPTINESS] },
        datetime: { name: 'date-time', editor: 'date-time-conditions', operators: [...DAYS, ...EMPTINESS] },
        duration: { name: 'duration', editor: 'duration-conditions', operators: [...COMPARISONS, 'GREATER_NOT', 'GREATER_OR_EQUAL_NOT', 'LESS_NOT', 'LESS_OR_EQUAL_NOT', ...EMPTINESS] },
        boolean: { name: 'true/false', editor: 'boolean', operators: ['IS'] },
    };
});
