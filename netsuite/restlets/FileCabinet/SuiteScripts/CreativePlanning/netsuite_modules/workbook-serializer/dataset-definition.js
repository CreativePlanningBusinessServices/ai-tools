/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: The JSON definition of a dataset, and its way to and from N/dataset. Fields are written as
 *   a path from the base record, the same way NetSuite identifies them itself:
 *   "trandate", "transactionlines.accountingimpact.debit", "entity^customer.email", "customer<timebill.hours".
 */
define(["require", "exports", "N/dataset", "N/runtime", "./conditions.js", "./dates.js", "./validation.js"], function (require, exports, dataset, runtime, conditions_js_1, dates_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.valueFromLoaded = exports.columnFromLoaded = exports.decimalText = exports.suiteScriptValues = exports.withNamesAsFormula = exports.comparedSource = exports.buildCondition = exports.readDatasetId = exports.sourceKey = exports.splitFieldPath = exports.unsaidContext = exports.datasetToJson = exports.buildColumn = exports.buildDatasetToSave = exports.buildDataset = exports.withEachCondition = exports.fieldConditions = exports.datasetFromJson = exports.DATASET_ID = exports.FORMULA_TYPES = void 0;
    // The ones the dataset editor offers.
    exports.FORMULA_TYPES = ['BOOLEAN', 'CLOBTEXT', 'DATE', 'DATETIME', 'DURATION', 'FLOAT', 'INTEGER', 'PERCENT', 'STRING'];
    exports.DATASET_ID = /^custdataset[a-z0-9_]+$/;
    const DEFINITION_KEYS = ['id', 'name', 'description', 'type', 'columns', 'criteria', 'sharedWithAll', 'owner'];
    const COLUMN_KEYS = ['field', 'formula', 'type', 'alias', 'label'];
    const CONDITION_KEYS = ['field', 'formula', 'type', 'operator', 'values', 'includeChildren', 'caseSensitive', 'compare'];
    const datasetFromJson = (body, where = 'dataset') => {
        const raw = (0, validation_js_1.objectWith)(body, DEFINITION_KEYS, where);
        const columns = (0, validation_js_1.listOf)(raw.columns, `${where}.columns`, readColumn);
        if (columns.length === 0)
            throw new validation_js_1.ValidationError(`${where}.columns needs at least one column`);
        rejectRepeats(columns, where);
        return (0, validation_js_1.compact)({
            id: (0, exports.readDatasetId)(raw.id, `${where}.id`),
            name: (0, validation_js_1.requiredText)(raw.name, `${where}.name`, validation_js_1.LONGEST.name),
            description: (0, validation_js_1.optionalText)(raw.description, `${where}.description`, validation_js_1.LONGEST.description),
            // NetSuite's own datasets write TimeBill, but it stores and compares types in lowercase.
            type: (0, validation_js_1.requiredText)(raw.type, `${where}.type`).toLowerCase(),
            columns,
            criteria: readCriteria(raw.criteria, `${where}.criteria`),
            sharedWithAll: (0, validation_js_1.optionalFlag)(raw.sharedWithAll, `${where}.sharedWithAll`),
            owner: (0, validation_js_1.optionalInteger)(raw.owner, `${where}.owner`, -100, Number.MAX_SAFE_INTEGER),
        });
    };
    exports.datasetFromJson = datasetFromJson;
    const fieldConditions = (condition) => {
        if ('all' in condition)
            return condition.all.flatMap(exports.fieldConditions);
        if ('any' in condition)
            return condition.any.flatMap(exports.fieldConditions);
        return [condition];
    };
    exports.fieldConditions = fieldConditions;
    const withEachCondition = (condition, change) => {
        if ('all' in condition)
            return { all: condition.all.map((child) => (0, exports.withEachCondition)(child, change)) };
        if ('any' in condition)
            return { any: condition.any.map((child) => (0, exports.withEachCondition)(child, change)) };
        return change(condition);
    };
    exports.withEachCondition = withEachCondition;
    const buildDataset = (definition) => createFrom(definition, asCompared);
    exports.buildDataset = buildDataset;
    // NetSuite keeps the setting for upper and lower case as it is given, so what is saved has the one of the definition.
    const buildDatasetToSave = (definition) => createFrom(definition, ({ caseSensitive }) => caseSensitive === true);
    exports.buildDatasetToSave = buildDatasetToSave;
    const createFrom = ({ type, columns, criteria }, caseOf) => dataset.create({ type, columns: columns.map(exports.buildColumn), ...(criteria ? { condition: (0, exports.buildCondition)(criteria, caseOf) } : {}) });
    // Without a label, NetSuite would call a formula by the first ten characters of its text.
    const buildColumn = (column) => {
        const label = column.label ?? (column.formula === undefined ? undefined : column.alias);
        return dataset.createColumn({ ...columnSource(column), alias: column.alias, ...(label ? { label } : {}) });
    };
    exports.buildColumn = buildColumn;
    // What N/dataset reports about a saved dataset. It leaves out what the conditions compare, so "contexts" adds that, one
    // for each of them. It also gives internal ids as texts, so only the field tells which ones are texts.
    const datasetToJson = (loaded, isTextField, contexts = []) => {
        const raw = JSON.parse(JSON.stringify(loaded));
        if (!(0, validation_js_1.isObject)(raw))
            throw new Error('N/dataset returned no JSON for the dataset');
        const remaining = [...contexts];
        return (0, validation_js_1.compact)({
            id: (0, validation_js_1.optionalText)(raw.id, 'id'),
            name: String(raw.name ?? ''),
            description: (0, validation_js_1.optionalText)(raw.description, 'description'),
            type: String(raw.type),
            columns: (Array.isArray(raw.columns) ? raw.columns : []).filter(validation_js_1.isObject).map(exports.columnFromLoaded),
            criteria: (0, validation_js_1.isObject)(raw.condition) ? conditionFromLoaded(raw.condition, () => remaining.shift(), isTextField) : undefined,
        });
    };
    exports.datasetToJson = datasetToJson;
    // Why a definition has no words for what a condition compares, if so. Names typed in on the page are always in a list.
    const unsaidContext = (context, operator) => {
        if (context === 'CONVERTED' || context === 'SIGN_CONSOLIDATED')
            return `it compares the amount as ${context}`;
        const isOfNames = context === 'DISPLAY' || context === 'HIERARCHY';
        return isOfNames && !conditions_js_1.LIST_OPERATORS.includes(operator) && !operator.startsWith('EMPTY') ? `it compares names with ${operator}` : undefined;
    };
    exports.unsaidContext = unsaidContext;
    const splitFieldPath = (path) => {
        const parts = path.split('.');
        return { fieldId: parts[parts.length - 1], steps: parts.slice(0, -1).map(joinStep) };
    };
    exports.splitFieldPath = splitFieldPath;
    const joinStep = (text) => {
        if (text.includes('^'))
            return { fieldId: text.split('^')[0], target: text.split('^')[1] };
        if (text.includes('<'))
            return { fieldId: text.split('<')[0], source: text.split('<')[1] };
        return { fieldId: text };
    };
    const readColumn = (value, where) => {
        const raw = (0, validation_js_1.objectWith)(value, COLUMN_KEYS, where);
        const source = readSource(raw, where);
        const defaultAlias = source.field === undefined ? undefined : (0, exports.splitFieldPath)(source.field).fieldId;
        const alias = (0, validation_js_1.optionalText)(raw.alias, `${where}.alias`) ?? defaultAlias;
        if (!alias)
            throw new validation_js_1.ValidationError(`${where} is a formula, so it needs an alias`);
        if (!ALIAS.test(alias))
            throw new validation_js_1.ValidationError(`${where}.alias ${JSON.stringify(alias)} may only hold letters, digits and underscores`);
        return (0, validation_js_1.compact)({ ...source, alias, label: (0, validation_js_1.optionalText)(raw.label, `${where}.label`) });
    };
    const readSource = (raw, where) => {
        const field = (0, validation_js_1.optionalText)(raw.field, `${where}.field`);
        const formula = (0, validation_js_1.optionalText)(raw.formula, `${where}.formula`);
        if ((field === undefined) === (formula === undefined))
            throw new validation_js_1.ValidationError(`${where} needs either a field or a formula`);
        if (field !== undefined) {
            if (!(0, validation_js_1.isMissing)(raw.type))
                throw new validation_js_1.ValidationError(`${where}.type only goes with a formula; a field already has its type`);
            if (!FIELD_PATH.test(field)) {
                throw new validation_js_1.ValidationError(`${where}.field ${JSON.stringify(field)} is not a field path such as trandate, transactionlines.class or entity^customer.email`);
            }
            return { field };
        }
        if ((0, validation_js_1.isMissing)(raw.type))
            throw new validation_js_1.ValidationError(`${where} is a formula, so it needs a type (${exports.FORMULA_TYPES.join(', ')})`);
        if (raw.type === 'CURRENCY')
            throw new validation_js_1.ValidationError(`${where}.type CURRENCY is not offered by NetSuite's editor, and its calculations fail; use FLOAT`);
        return { formula, type: (0, validation_js_1.oneOf)(raw.type, exports.FORMULA_TYPES, `${where}.type`) };
    };
    const readCriteria = (value, where) => {
        if ((0, validation_js_1.isMissing)(value))
            return undefined;
        const criteria = Array.isArray(value) ? { all: value.map((item, index) => readDatasetCondition(item, `${where}[${index}]`)) } : readDatasetCondition(value, where);
        return (0, exports.fieldConditions)(criteria).length === 0 ? undefined : criteria;
    };
    const readDatasetCondition = (value, where) => {
        if ((0, validation_js_1.isObject)(value) && 'all' in value)
            return { all: (0, validation_js_1.listOf)((0, validation_js_1.objectWith)(value, ['all'], where).all, `${where}.all`, readDatasetCondition) };
        if ((0, validation_js_1.isObject)(value) && 'any' in value)
            return { any: (0, validation_js_1.listOf)((0, validation_js_1.objectWith)(value, ['any'], where).any, `${where}.any`, readDatasetCondition) };
        const raw = (0, validation_js_1.objectWith)(value, CONDITION_KEYS, where);
        (0, conditions_js_1.refuseChildren)(raw.includeChildren, where);
        const source = readSource(raw, where);
        const condition = (0, conditions_js_1.readCondition)(raw.operator, raw.values, where);
        const compare = (0, conditions_js_1.readCompared)(raw.compare, conditions_js_1.COMPARED, [condition], where);
        if (compare !== undefined && source.field === undefined)
            throw new validation_js_1.ValidationError(`${where}.compare only goes with a field`);
        return (0, validation_js_1.compact)({ ...source, ...condition, caseSensitive: (0, validation_js_1.optionalFlag)(raw.caseSensitive, `${where}.caseSensitive`) || undefined, compare });
    };
    const rejectRepeats = (columns, where) => {
        const firstRepeat = (keyOf) => columns.find((column, index) => columns.findIndex((other) => keyOf(other) === keyOf(column)) !== index);
        const sameAlias = firstRepeat(({ alias }) => alias);
        if (sameAlias)
            throw new validation_js_1.ValidationError(`${where}.columns has two columns with the alias ${sameAlias.alias}; give one an alias of its own`);
        const sameSource = firstRepeat(exports.sourceKey);
        if (sameSource)
            throw new validation_js_1.ValidationError(`${where}.columns has ${sameSource.field ?? sameSource.formula} twice, which NetSuite does not allow; a tab can show one column more than once`);
    };
    // NetSuite takes two columns with the same key for the same one.
    const sourceKey = ({ field, formula, type }) => field ?? `${type} ${formula}`;
    exports.sourceKey = sourceKey;
    const readDatasetId = (value, where) => {
        const id = (0, validation_js_1.optionalText)(value, where);
        if (id !== undefined && (!exports.DATASET_ID.test(id) || id.length > validation_js_1.LONGEST.scriptId)) {
            throw new validation_js_1.ValidationError(`${where} must start with custdataset, use lowercase letters, digits and underscores, and be at most ${validation_js_1.LONGEST.scriptId} characters`);
        }
        return id;
    };
    exports.readDatasetId = readDatasetId;
    const asCompared = (condition) => (0, conditions_js_1.isExact)(condition, condition);
    const buildCondition = (condition, caseOf = asCompared) => {
        const build = (child) => (0, exports.buildCondition)(child, caseOf);
        if ('all' in condition)
            return dataset.createCondition({ operator: 'AND', children: condition.all.map(build) });
        if ('any' in condition)
            return dataset.createCondition({ operator: 'OR', children: condition.any.map(build) });
        return dataset.createCondition({
            column: dataset.createColumn(columnSource((0, exports.comparedSource)(condition))),
            operator: condition.operator,
            values: (0, exports.suiteScriptValues)(condition),
            ...(caseOf(condition) ? { caseSensitive: true } : {}),
        });
    };
    exports.buildCondition = buildCondition;
    // What the condition compares, in the way that all scripts can run: as a formula, which becomes the same SQL.
    const comparedSource = ({ field, formula, type, compare }) => {
        switch (compare) {
            case 'name':
                return { formula: `{${field}#display}`, type: 'STRING' };
            case 'path':
                return { formula: `{${field}#hierarchy}`, type: 'STRING' };
            case 'consolidated':
                return { formula: `TO_NUMBER({${field}#currency_consolidated})`, type: 'FLOAT' };
            default:
                return { field, formula, type };
        }
    };
    exports.comparedSource = comparedSource;
    // Names are saved the way scripts compare them too. NetSuite stores names that were typed in on the page in a way of
    // its own, with which neither the page nor scripts can show a pivot or chart.
    const withNamesAsFormula = (condition) => {
        if (!(0, conditions_js_1.isNaming)(condition.compare))
            return condition;
        const { field: _field, compare: _compare, ...comparison } = condition;
        return { ...(0, exports.comparedSource)(condition), ...comparison };
    };
    exports.withNamesAsFormula = withNamesAsFormula;
    const columnSource = ({ field, formula, type }) => {
        if (field === undefined)
            return { formula, type };
        const { fieldId, steps } = (0, exports.splitFieldPath)(field);
        const join = steps.reduce((outer, step) => dataset.createJoin({ ...step, ...(outer ? { join: outer } : {}) }), undefined);
        return { fieldId, ...(join ? { join } : {}) };
    };
    const suiteScriptValues = ({ operator, values }) => {
        const isDate = conditions_js_1.DATE_OPERATORS.includes(operator);
        const converted = values.map((value) => {
            if ((0, conditions_js_1.isRange)(value)) {
                const range = (0, dates_js_1.rangeByName)(value.range, 'values');
                return (0, conditions_js_1.isWithin)(operator) ? range : range[(0, conditions_js_1.edgeOf)(operator, value)];
            }
            if ((0, conditions_js_1.isPeriod)(value))
                return (0, dates_js_1.createPeriod)(value.period, (0, conditions_js_1.edgeOf)(operator, value), value.adjustments === true);
            if ((0, conditions_js_1.isRelative)(value))
                return (0, dates_js_1.createRelativeDate)(value.relative, value.value);
            if ((0, conditions_js_1.isUnknown)(value))
                throw new validation_js_1.ValidationError(`scripts cannot run a condition on ${JSON.stringify(value.unknown)}, a value this format does not cover`);
            if ((0, conditions_js_1.isUnknownGroup)(value))
                throw new validation_js_1.ValidationError(`scripts cannot run a condition on ${JSON.stringify(value)}, only on {"group":"me"}`);
            // A saved "me" is whoever looks; scripts cannot run that, but they know who runs them.
            if ((0, conditions_js_1.isGroup)(value))
                return runtime.getCurrentUser().id;
            if (typeof value === 'number' && !Number.isInteger(value))
                return (0, exports.decimalText)(value);
            return isDate && typeof value === 'string' ? (0, dates_js_1.isoToAccountText)(value) : value;
        });
        // The typings only allow lists of one kind; N/dataset itself takes any mix.
        return converted;
    };
    exports.suiteScriptValues = suiteScriptValues;
    // N/dataset rounds a decimal number to one digit (123.45 becomes 100); as text it stays exact. 100 decimals are all that toFixed can write.
    const decimalText = (value) => {
        const text = String(value);
        const [digits, exponent] = text.split('e-');
        return exponent === undefined ? text : value.toFixed(Math.min(100, Number(exponent) + (digits.split('.')[1]?.length ?? 0)));
    };
    exports.decimalText = decimalText;
    const columnFromLoaded = (raw) => (0, validation_js_1.compact)({ ...sourceFromLoaded(raw), alias: String(raw.alias), label: typeof raw.label === 'string' && raw.label !== raw.alias ? raw.label : undefined });
    exports.columnFromLoaded = columnFromLoaded;
    const sourceFromLoaded = (raw) => {
        if (typeof raw.formula === 'string' && raw.formula !== '') {
            return { formula: raw.formula, type: String(raw.type) };
        }
        return { field: [...stepsFromLoaded(raw.join), String(raw.fieldId)].join('.') };
    };
    const stepsFromLoaded = (join) => {
        if (!(0, validation_js_1.isObject)(join))
            return [];
        const step = `${String(join.fieldId)}${join.target ? `^${String(join.target)}` : ''}${join.source ? `<${String(join.source)}` : ''}`;
        return [...stepsFromLoaded(join.join), step];
    };
    const conditionFromLoaded = (raw, nextContext, isTextField) => {
        const children = (Array.isArray(raw.children) ? raw.children : []).filter(validation_js_1.isObject).map((child) => conditionFromLoaded(child, nextContext, isTextField));
        if (raw.operator === 'AND')
            return { all: children };
        if (raw.operator === 'OR')
            return { any: children };
        const operator = String(raw.operator);
        const compare = (0, conditions_js_1.comparedIn)(nextContext(), operator);
        const source = sourceFromLoaded((0, validation_js_1.isObject)(raw.column) ? raw.column : {});
        const given = Array.isArray(raw.values) ? raw.values : [];
        const isUnclear = conditions_js_1.LIST_OPERATORS.includes(operator) && given.some(isTextOfNumber);
        const isText = (0, conditions_js_1.isNaming)(compare) || source.type === 'STRING' || source.type === 'CLOBTEXT' || (isUnclear && source.field !== undefined && isTextField(source));
        const condition = (0, conditions_js_1.withPlainEmptiness)({ operator, values: given.map((value) => (isText && !(0, validation_js_1.isMissing)(value) ? String(value) : (0, exports.valueFromLoaded)(value, operator))) });
        // Scripts report the setting for every list of texts, whether it is saved or not.
        const caseSensitive = (raw.caseSensitive === true && !conditions_js_1.LIST_OPERATORS.includes(operator) && (0, conditions_js_1.comparesText)(condition)) || undefined;
        return (0, validation_js_1.compact)({ ...source, ...condition, caseSensitive, compare });
    };
    const valueFromLoaded = (value, operator) => {
        if ((0, validation_js_1.isObject)(value))
            return stretchFromLoaded(value, operator);
        if (typeof value === 'string' && conditions_js_1.DATE_OPERATORS.includes(operator) && !(0, dates_js_1.isIsoDate)(value) && !(0, dates_js_1.isIsoDateTime)(value))
            return (0, dates_js_1.accountTextToIso)(value);
        if (value === 'me' && conditions_js_1.LIST_OPERATORS.includes(operator))
            return { group: 'me', recordType: 'employee' };
        const isNumber = conditions_js_1.NUMBER_OPERATORS.includes(operator) ? typeof value === 'string' && PLAIN_NUMBER.test(value) : (0, conditions_js_1.isListOperator)(operator) && isTextOfNumber(value);
        if (isNumber)
            return Number(value);
        if ((0, validation_js_1.isMissing)(value))
            return null;
        return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : { unknown: value };
    };
    exports.valueFromLoaded = valueFromLoaded;
    const stretchFromLoaded = (value, operator) => {
        const unit = typeof value.value === 'number' ? (0, dates_js_1.relativeUnitForCode)(String(value.dateId)) : undefined;
        if (unit !== undefined)
            return { relative: unit, value: Number(value.value) };
        const range = (0, dates_js_1.rangeNameForCode)(String(value.dateId));
        if (range !== undefined)
            return (0, validation_js_1.compact)({ range, edge: (0, conditions_js_1.unusualEdge)(operator, value.type) });
        const name = (0, dates_js_1.periodNameForCode)(String(value.code));
        if (name === undefined)
            return { unknown: value };
        const period = (0, validation_js_1.compact)({ period: name, adjustments: value.adjustment === 'ALL' || undefined });
        return (0, conditions_js_1.isOnePeriod)(period) ? period : (0, validation_js_1.compact)({ ...period, edge: (0, conditions_js_1.unusualEdge)(operator, value.type) });
    };
    // Written as a number, this text stays the same. "10.50" does not, so it is no internal id.
    const isTextOfNumber = (value) => typeof value === 'string' && PLAIN_NUMBER.test(value) && String(Number(value)) === value;
    const PLAIN_NUMBER = /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/;
    const ALIAS = /^[A-Za-z_][A-Za-z0-9_]*$/;
    const FIELD_PATH = /^[A-Za-z0-9_]+(?:[\^<][A-Za-z0-9_]+)?(?:\.[A-Za-z0-9_]+(?:[\^<][A-Za-z0-9_]+)?)*$/;
});
