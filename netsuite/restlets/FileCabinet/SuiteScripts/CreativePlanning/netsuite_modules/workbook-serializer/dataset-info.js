/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: What a workbook has to know about the columns of a dataset: how stored workbooks refer to
 *   each column, and its type. N/dataset only tells the type of a formula, so the types come from a
 *   small pivot over the columns, whose result names the type of everything it can count.
 */
define(["require", "exports", "N/dataset", "N/query", "N/workbook", "./conditions.js", "./dataset-definition.js", "./draft-query.js", "./n-workbook.js", "./native.js", "./validation.js"], function (require, exports, dataset, query, workbook, conditions_js_1, dataset_definition_js_1, draft_query_js_1, n_workbook_js_1, native_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.datasetNumber = exports.typesOf = exports.isLookup = exports.failedFormulaHint = exports.columnNamed = exports.loadDataset = exports.datasetInfo = exports.draftDatasetInfo = exports.refuseTypedNames = exports.refuseUnsaid = exports.withReadableCriteria = exports.savedDefinition = exports.loadDatasetInfo = void 0;
    const loadDatasetInfo = (id) => {
        const loaded = (0, exports.loadDataset)(id);
        const saved = (0, exports.savedDefinition)(loaded);
        const source = (0, validation_js_1.once)(() => (0, exports.withReadableCriteria)(loaded, saved));
        return (0, exports.datasetInfo)({ id, origin: isMisread(saved.definition) ? 'xml' : 'saved', source, ...saved }, idsFromSource(loaded, saved.definition));
    };
    exports.loadDatasetInfo = loadDatasetInfo;
    // N/dataset does not say when a condition compares names, or amounts in another currency. N/query does.
    const savedDefinition = (loaded) => {
        const isTextField = (source) => holdsText(loaded.type, source);
        const definition = { ...(0, dataset_definition_js_1.datasetToJson)(loaded, isTextField), id: loaded.id };
        const conditions = definition.criteria ? (0, dataset_definition_js_1.fieldConditions)(definition.criteria) : [];
        if (conditions.length === 0)
            return { definition, unsaid: [] };
        const contexts = definition.criteria ? contextsOf(definition.criteria, queriedCondition(loaded.id)) : [];
        if (contexts.length !== conditions.length)
            return { definition, unsaid: ['NetSuite does not tell whether its conditions compare names or other amounts'] };
        return {
            definition: { ...(0, dataset_definition_js_1.datasetToJson)(loaded, isTextField, contexts), id: loaded.id },
            unsaid: conditions.flatMap(({ field, operator }, index) => {
                const reason = (0, dataset_definition_js_1.unsaidContext)(contexts[index], operator);
                return reason === undefined ? [] : [`the condition on ${field}: ${reason}`];
            }),
        };
    };
    exports.savedDefinition = savedDefinition;
    // Also true for lists whose internal ids are texts.
    const holdsText = (baseType, source) => {
        try {
            return (0, draft_query_js_1.typeInSql)(baseType, source) === 'STRING';
        }
        catch {
            return false;
        }
    };
    // Scripts cannot load a dataset as a query when one of its columns no longer works.
    const queriedCondition = (id) => {
        try {
            return JSON.parse(JSON.stringify(query.load({ id }).condition));
        }
        catch {
            return undefined;
        }
    };
    // What each condition compares, in the order of N/dataset. N/query puts the groups in a group before its conditions.
    const contextsOf = (criteria, queried) => {
        if (!(0, validation_js_1.isObject)(queried))
            return [];
        const members = 'all' in criteria ? criteria.all : 'any' in criteria ? criteria.any : undefined;
        if (!members)
            return [(0, validation_js_1.isObject)(queried.context) ? queried.context.name : queried.context];
        const children = Array.isArray(queried.children) ? queried.children.filter(validation_js_1.isObject) : [];
        const groups = children.filter(({ operator }) => operator === 'AND' || operator === 'OR');
        const conditions = children.filter((child) => !groups.includes(child));
        return members.flatMap((member) => contextsOf(member, ('operator' in member ? conditions : groups).shift()));
    };
    // Scripts misread three things in the saved criteria of a dataset: they round a limit such as 7.5 to its first digit, or
    // to a whole amount, and they cannot run a condition on "me" or, in a pivot, on names. The same criteria made
    // anew work.
    const withReadableCriteria = (loaded, { definition, unsaid } = (0, exports.savedDefinition)(loaded)) => {
        if (!definition.criteria || !isMisread(definition))
            return loaded;
        (0, exports.refuseUnsaid)({ id: loaded.id, unsaid });
        loaded.condition = (0, dataset_definition_js_1.buildCondition)(definition.criteria);
        return loaded;
    };
    exports.withReadableCriteria = withReadableCriteria;
    const isMisread = ({ criteria }) => criteria !== undefined && (0, dataset_definition_js_1.fieldConditions)(criteria).some(({ compare, values }) => (0, conditions_js_1.isNaming)(compare) || values.some(isMisreadValue));
    const isMisreadValue = (value) => (0, conditions_js_1.isGroup)(value) || (typeof value === 'number' && !Number.isInteger(value));
    const refuseUnsaid = ({ id, unsaid }) => {
        if (unsaid.length > 0)
            throw new validation_js_1.ValidationError(`scripts cannot run ${id} with all of its criteria (${unsaid.join('; ')}), so open it in NetSuite instead`);
    };
    exports.refuseUnsaid = refuseUnsaid;
    // Names that were typed in on the page of a dataset work in lists, but then NetSuite shows no pivot or chart.
    const refuseTypedNames = ({ id, definition: { criteria } }, where) => {
        const typed = criteria && (0, dataset_definition_js_1.fieldConditions)(criteria).find(({ compare }) => (0, conditions_js_1.isNaming)(compare));
        if (!typed)
            return;
        const { formula, type } = (0, dataset_definition_js_1.comparedSource)(typed);
        throw new validation_js_1.ValidationError(`${where}: NetSuite shows no pivot or chart on ${id}, because its criteria compare names that were typed in on the page of the dataset; in the definition of ${id}, replace "field":"${typed.field}" and "compare":"${typed.compare}" by "formula":"${formula}","type":"${type}"`);
    };
    exports.refuseTypedNames = refuseTypedNames;
    // Its columns can be used in a preview, but not be saved in a workbook. It compares names the way it will once it is saved.
    const draftDatasetInfo = (given, where) => {
        const definition = { ...given, criteria: given.criteria && (0, dataset_definition_js_1.withEachCondition)(given.criteria, dataset_definition_js_1.withNamesAsFormula) };
        (0, exports.typesOf)(definition.type, definition.columns, `${where}.columns`);
        const source = (0, dataset_definition_js_1.buildDataset)(definition);
        return (0, exports.datasetInfo)({ id: definition.id ?? 'custdataset_draft', origin: 'draft', source: () => source, definition, unsaid: [] }, idsFromSource(source, definition));
    };
    exports.draftDatasetInfo = draftDatasetInfo;
    // A column that does not work only matters to a tab that uses it.
    const datasetInfo = (known, ids) => {
        const { definition } = known;
        const types = typesOrProblems(definition.type, definition.columns);
        return {
            ...known,
            baseType: definition.type,
            columns: definition.columns.map((column, index) => ({
                ...types[index],
                ...ids[index],
                alias: column.alias,
                label: column.label,
                source: { field: column.field, formula: column.formula, type: column.type },
            })),
        };
    };
    exports.datasetInfo = datasetInfo;
    const loadDataset = (id) => {
        try {
            return dataset.load({ id });
        }
        catch (error) {
            if ((0, validation_js_1.isObject)(error) && error.name === 'UNABLE_TO_LOAD_DATASET') {
                throw new validation_js_1.ValidationError(`there is no dataset ${id}, or this role cannot see it`);
            }
            throw new validation_js_1.ValidationError(`NetSuite's scripts cannot load the dataset ${id} (${(0, validation_js_1.messageOf)(error)}); its SDF export still works`);
        }
    };
    exports.loadDataset = loadDataset;
    const columnNamed = (info, alias, where) => {
        const column = info.columns.find((candidate) => candidate.alias === alias);
        if (!column) {
            throw new validation_js_1.ValidationError(`${where}: ${info.id} has no column ${JSON.stringify(alias)} (it has: ${info.columns.map((candidate) => candidate.alias).join(', ')})`);
        }
        if (column.problem !== undefined)
            throw new validation_js_1.ValidationError(`${where}: the column ${alias} of ${info.id} does not work: ${column.problem}`);
        return column;
    };
    exports.columnNamed = columnNamed;
    // A formula can be valid and still fail on some of the rows. NetSuite neither says so nor tells which one it was.
    const failedFormulaHint = (datasets, columns) => {
        const conditions = datasets.flatMap(({ definition: { criteria } }) => (criteria ? (0, dataset_definition_js_1.fieldConditions)(criteria) : []));
        const canFail = (formula) => formula !== undefined && !/^\{[^{}]*\}$/.test(formula);
        const formulas = [
            ...columns.flatMap(({ alias, source: { formula } }) => (canFail(formula) ? [`${alias} = ${formula}`] : [])),
            ...conditions.flatMap(({ formula }) => (canFail(formula) ? [`${formula} in the criteria`] : [])),
        ];
        if (formulas.length === 0)
            return undefined;
        return `that happens when a formula fails on some of the rows, as with a division by zero (NULLIF(TO_NUMBER({…}), 0) avoids it) or TO_NUMBER of a text that is no number. Formulas here: ${formulas.join(', ')}`;
    };
    exports.failedFormulaHint = failedFormulaHint;
    // Whether the column holds internal ids that NetSuite can show the names of.
    const isLookup = ({ kind, source }) => source.field !== undefined && (kind === 'record' || kind === 'multiSelect' || kind === 'period');
    exports.isLookup = isLookup;
    // The type of each source, in the same order. This also proves that every field path and formula is valid.
    const typesOf = (baseType, sources, where) => {
        const types = typesOrProblems(baseType, sources);
        const wrong = types.find(({ problem }) => problem !== undefined);
        if (wrong)
            throw new validation_js_1.ValidationError(`${where}: ${wrong.problem}`);
        return types;
    };
    exports.typesOf = typesOf;
    const typesOrProblems = (baseType, sources) => {
        if (sources.length === 0)
            return [];
        const distinct = [...new Map(sources.map((source) => [(0, dataset_definition_js_1.sourceKey)(source), source])).values()];
        const inPivots = typesInPivots(baseType, distinct);
        const types = new Map(distinct.map((source) => [(0, dataset_definition_js_1.sourceKey)(source), inPivots.get((0, dataset_definition_js_1.sourceKey)(source)) ?? typeOutsidePivots(baseType, source)]));
        return sources.flatMap((source) => types.get((0, dataset_definition_js_1.sourceKey)(source)) ?? []);
    };
    const typesInPivots = (baseType, sources, isSecondTry = false) => {
        const columns = sources.map((source, index) => ({ ...source, alias: `column${index}` }));
        try {
            const fields = readFields((0, dataset_definition_js_1.buildDataset)({ name: 'types', type: baseType, columns }), columns.map(({ alias }) => alias));
            return new Map(columns.flatMap((column) => {
                const type = fieldType(fields.get(column.alias) ?? {});
                if (!type)
                    return [];
                // To pivots a multiple select is the text of its internal ids.
                const isMultiSelect = type.kind === 'text' && column.field !== undefined && (0, draft_query_js_1.hasNames)(baseType, column);
                return [[(0, dataset_definition_js_1.sourceKey)(column), isMultiSelect ? { ...type, kind: 'multiSelect' } : type]];
            }));
        }
        catch {
            // On some records one wrong field makes the whole pivot fail, and on a few no pivot works at all. It also fails at random.
            const valid = sources.filter((source) => problemWith(baseType, source) === undefined);
            return valid.length === 0 || isSecondTry ? new Map() : typesInPivots(baseType, valid, valid.length === sources.length);
        }
    };
    // Pivots do not know long texts and calculated percentages, so for those they give no type, just as for a wrong field.
    const typeOutsidePivots = (baseType, source) => {
        const problem = problemWith(baseType, source);
        return problem === undefined ? { kind: kindInSql(baseType, source), stored: null } : { kind: 'text', stored: null, problem };
    };
    const kindInSql = (baseType, source) => {
        const kind = SQL_KINDS[(0, draft_query_js_1.typeInSql)(baseType, source) ?? ''] ?? 'text';
        // The "name" of a long text is that same text.
        if (kind === 'longText' || source.field === undefined || !(0, draft_query_js_1.hasNames)(baseType, source))
            return kind;
        return (0, draft_query_js_1.typeInSql)(baseType, source, 'DISPLAY') === undefined ? 'id' : 'record';
    };
    const problemWith = (baseType, source) => {
        try {
            (0, draft_query_js_1.proveQuery)(baseType, source);
            return undefined;
        }
        catch (error) {
            const reason = (0, validation_js_1.isUnexpected)(error) ? '' : ` (${(0, validation_js_1.messageOf)(error)})`;
            return `${source.field ?? source.formula} is not valid on ${baseType}${reason}; ${hintFor(source, (0, validation_js_1.messageOf)(error))}`;
        }
    };
    const hintFor = ({ field, type }, reason) => {
        if (/invalid search type/i.test(reason))
            return 'check the type of the dataset, such as transaction or timebill';
        if (/field context: (?:display|hierarchy)/i.test(reason))
            return 'only a field that points to a record has a name (#display), and only one with a tree of records a path (#hierarchy)';
        if (field === undefined)
            return type === 'CLOBTEXT' ? 'check the formula; one of the type CLOBTEXT has to be a long text, such as TO_CLOB({memo})' : 'check the formula and its type';
        if (!field.includes('.') || !/join/i.test(reason))
            return 'check the field path';
        return 'check the path: a field that can point to several kinds of records needs the kind, such as entity^customer.email or employee^employee.title, and a join from the other side is written customer<timebill.hours';
    };
    // Saved workbooks refer to a dataset by this number, which only shows in what one of its pivots returns. That needs no
    // more than one column that works, and not the criteria, which scripts cannot always run.
    const datasetNumber = (id) => {
        const loaded = (0, exports.loadDataset)(id);
        loaded.condition = (0, dataset_definition_js_1.buildCondition)(NEVER);
        for (const { alias } of loaded.columns.slice(0, MOST_TRIES)) {
            try {
                return String(readFields(loaded, [alias]).get(alias)?.datasetId);
            }
            catch {
                // The next column may work.
            }
        }
        return undefined;
    };
    exports.datasetNumber = datasetNumber;
    const idsFromSource = (source, definition) => {
        const columns = JSON.parse(JSON.stringify(source.columns));
        return definition.columns.map(({ alias, field }, index) => {
            const column = Array.isArray(columns) ? columns[index] : undefined;
            const { id, fieldId } = (0, validation_js_1.isObject)(column) ? column : {};
            return { columnId: typeof id === 'number' ? id : index + 1, uniqueId: field ?? (typeof fieldId === 'string' ? fieldId : `:draft_${alias}`) };
        });
    };
    // What NetSuite makes of each column, taken from a pivot that counts them. A constant is never empty, so
    // it counts zero rows, but the types come back all the same.
    const readFields = (source, aliases) => {
        const measures = aliases.map((alias) => workbook.createDataMeasure({ label: alias, aggregation: 'COUNT', expression: source.getExpressionFromColumn({ alias }) }));
        const pivot = workbook.createPivot({
            id: 'types',
            name: 'types',
            dataset: source,
            rowAxis: workbook.createPivotAxis({ root: workbook.createSection({ children: [] }) }),
            columnAxis: workbook.createPivotAxis({ root: workbook.createSection({ children: measures }) }),
            filterExpressions: [(0, n_workbook_js_1.createExpression)('IS_NULL', { expression: (0, n_workbook_js_1.build)('createConstant', { constant: 1, type: 'INTEGER' }) })],
        });
        const cells = JSON.parse(JSON.stringify(workbook.create({ name: 'types', pivots: [pivot] }).runPivot({ id: 'types' })));
        return fieldsFromCells(cells);
    };
    const fieldsFromCells = (cells) => {
        const fields = new Map();
        const values = Array.isArray(cells) && (0, validation_js_1.isObject)(cells[0]) && Array.isArray(cells[0].measureValues) ? cells[0].measureValues : [];
        values.filter(validation_js_1.isObject).forEach(({ measure }) => {
            const parameters = (0, validation_js_1.isObject)(measure) && (0, validation_js_1.isObject)(measure.expression) ? measure.expression.parameters : null;
            if ((0, validation_js_1.isObject)(measure) && (0, validation_js_1.isObject)(parameters))
                fields.set(String(measure.label), parameters);
        });
        return fields;
    };
    const fieldType = ({ type, fieldId }) => {
        const details = (0, validation_js_1.isObject)(type) ? type : { id: type };
        switch (details.id) {
            case 'RECORD_KEY':
                return { kind: 'id', stored: (0, native_js_1.node)('recordKeyType', { valueType: (0, native_js_1.node)(hasTextKey(details.properties) ? 'textType' : 'integerType') }), hasTextKeys: hasTextKey(details.properties) };
            case 'RECORD':
                return { kind: 'record', stored: (0, native_js_1.node)('recordType', { id: String(details.recordTypeId) }), hasTextKeys: hasTextKey(details.recordKeyType) };
            case 'ACCOUNTING_PERIOD_RECORD_TYPE':
                return { kind: 'period', stored: (0, native_js_1.node)('accountingPeriodRecordType', { id: `accountingPeriodRecord_${String(fieldId)}` }), hasTextKeys: false };
            case 'CURRENCY':
                return { kind: 'currency', stored: (0, native_js_1.node)('currencyType', { ...(details.convertible ? { convertible: true } : {}), ...(details.consolidable ? { consolidable: true } : {}) }) };
            case 'TEXT':
                return { kind: 'text', stored: (0, native_js_1.node)('textType') };
            case 'INTEGER':
                return { kind: 'integer', stored: (0, native_js_1.node)('integerType') };
            case 'DECIMAL':
                return { kind: details.format === 'PERCENT' ? 'percent' : 'decimal', stored: (0, native_js_1.node)('decimalType') };
            case 'DATE':
                return { kind: 'date', stored: (0, native_js_1.node)('dateType') };
            case 'DATE_TIME':
                return { kind: 'datetime', stored: (0, native_js_1.node)('dateTimeType') };
            case 'DURATION':
                return { kind: 'duration', stored: (0, native_js_1.node)('durationType') };
            case 'BOOLEAN':
                return { kind: 'boolean', stored: (0, native_js_1.node)('booleanType') };
            default:
                return null;
        }
    };
    const NEVER = { formula: '1', type: 'INTEGER', operator: 'EQUAL', values: [2] };
    const MOST_TRIES = 5;
    const hasTextKey = (keyType) => Array.isArray(keyType) && (0, validation_js_1.isObject)(keyType[0]) && keyType[0].type === 'TEXT';
    const SQL_KINDS = {
        BOOLEAN: 'boolean', CLOBTEXT: 'longText', CURRENCY: 'currency', CURRENCY_HIGH_PRECISION: 'currency', DATE: 'date', DATETIME: 'datetime', DURATION: 'duration', FLOAT: 'decimal', INTEGER: 'integer',
        PERCENT: 'percent', STRING: 'text',
    };
});
