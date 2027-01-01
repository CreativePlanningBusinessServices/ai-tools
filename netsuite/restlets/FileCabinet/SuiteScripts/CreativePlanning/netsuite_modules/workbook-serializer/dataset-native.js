/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: The definition of a dataset to and from the form SDF stores. N/dataset can only create
 *   datasets, and cannot save everything one can hold; this is how the rest is set, and how an existing
 *   dataset is changed in place, so the workbooks on it keep working.
 */
define(["require", "exports", "./dataset-definition.js", "./dataset-info.js", "./losses.js", "./native.js", "./stored-criteria.js", "./validation.js", "./xml.js"], function (require, exports, dataset_definition_js_1, dataset_info_js_1, losses_js_1, native_js_1, stored_criteria_js_1, validation_js_1, xml_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.storedDatasetInfo = exports.readDataset = exports.writeDataset = void 0;
    const writeDataset = (definition, current, options, where = 'dataset') => {
        const stored = current?.native ?? {};
        const translations = current?.translations ?? {};
        const before = current ? readParts(current) : null;
        const baseType = (0, native_js_1.textOf)((0, native_js_1.childObject)(stored, 'baseRecord')?.id);
        if (baseType !== undefined && baseType !== definition.type) {
            throw new validation_js_1.ValidationError(`${where}.type cannot change: ${current?.scriptId} is built on ${baseType}. Create a new dataset instead`);
        }
        const formulas = formulaWriter(stored, definition.type);
        const columns = writeColumns(definition, before?.columns ?? [], formulas, options, where);
        return (0, native_js_1.node)('dataSet', {
            ...stored,
            id: null,
            scriptId: null,
            applicationId: null,
            version: stored.version ?? '1.2021.2',
            name: (0, xml_js_1.keepText)(definition.name, stored.name, translations),
            audience: { AudienceItems: [], ...(0, native_js_1.childObject)(stored, 'audience'), isPublic: definition.sharedWithAll === true },
            ownerId: definition.owner ?? stored.ownerId ?? options.currentUser,
            description: (0, xml_js_1.keepText)(definition.description, stored.description, translations),
            baseRecord: (0, native_js_1.childObject)(stored, 'baseRecord') ?? (0, stored_criteria_js_1.storedBaseRecord)(definition.type),
            columns,
            criteria: writeCriteria(definition, stored.criteria, before, formulas, options, where),
            formulas: formulas.all(),
        });
    };
    exports.writeDataset = writeDataset;
    const readDataset = (stored) => {
        const { native, translations } = stored;
        const { columns, criteria, criteriaLosses } = readParts(stored);
        const definition = (0, validation_js_1.compact)({
            id: stored.scriptId,
            name: (0, xml_js_1.translatedText)(native.name, translations) ?? '',
            description: (0, xml_js_1.translatedText)(native.description, translations) || undefined,
            type: (0, native_js_1.textOf)((0, native_js_1.childObject)(native, 'baseRecord')?.id) ?? '',
            columns: columns.flatMap(({ definition: column }) => column ?? []),
            criteria,
            sharedWithAll: (0, native_js_1.childObject)(native, 'audience')?.isPublic === true || undefined,
            owner: (0, native_js_1.numberOf)(native.ownerId),
        });
        return { definition, losses: [...columns.flatMap(({ losses }) => losses), ...criteriaLosses], criteriaLosses };
    };
    exports.readDataset = readDataset;
    const storedDatasetInfo = (stored) => {
        const { definition, criteriaLosses } = (0, exports.readDataset)(stored);
        const columns = (0, native_js_1.childObjects)(stored.native, 'columns');
        const ids = definition.columns.map(({ alias }) => {
            const column = columns.find((candidate) => candidate.alias === alias);
            const field = (0, native_js_1.childObject)(column, 'field') ?? {};
            return { columnId: (0, native_js_1.numberOf)(column?.columnId) ?? 0, uniqueId: (0, native_js_1.textOf)(field.uniqueId) ?? formulaId(field) };
        });
        const known = { id: stored.scriptId, definition, unsaid: criteriaLosses };
        const source = (0, validation_js_1.once)(() => {
            (0, dataset_info_js_1.refuseUnsaid)(known);
            return (0, dataset_definition_js_1.buildDataset)(definition);
        });
        return (0, dataset_info_js_1.datasetInfo)({ ...known, origin: 'xml', source }, ids);
    };
    exports.storedDatasetInfo = storedDatasetInfo;
    const readParts = ({ native, translations }) => {
        const conditions = [];
        const criteriaLosses = (0, losses_js_1.noLosses)();
        return {
            columns: (0, native_js_1.childObjects)(native, 'columns').map((stored) => {
                const losses = (0, losses_js_1.noLosses)();
                return { stored, definition: (0, losses_js_1.noteLoss)(losses, `column ${String(stored.alias)}`, () => readColumn(stored, translations)), losses: losses.texts };
            }),
            criteria: readCriteria((0, native_js_1.childObject)(native, 'criteria'), conditions, criteriaLosses),
            conditions,
            criteriaLosses: criteriaLosses.texts,
        };
    };
    // The columns of the current dataset keep their ids, because tables refer to them by id and pivots by formula id.
    const writeColumns = (definition, before, formulas, options, where) => {
        (0, dataset_info_js_1.typesOf)(definition.type, definition.columns, `${where}.columns`);
        let lastId = before.map(({ stored }) => (0, native_js_1.numberOf)(stored.columnId) ?? 0).filter((id) => id < LARGEST_OWN_ID).reduce((largest, id) => Math.max(largest, id), 0);
        const written = definition.columns.map((column) => {
            const old = before.find(({ stored }) => stored.alias === column.alias);
            if (old)
                (0, losses_js_1.refuseLosses)(`replacing the column ${column.alias}`, old.losses, options);
            lastId += old ? 0 : 1;
            return { ...old?.stored, columnId: old?.stored.columnId ?? lastId, ...writeColumn(column, old, definition.type, formulas), alias: column.alias };
        });
        // The caller never saw a column that could not be read, so leaving it out does not mean it should go.
        const unread = before.filter((old) => !old.definition && !written.some(({ alias }) => alias === old.stored.alias)).map(({ stored }) => stored);
        if (!options.acceptLosses)
            return [...written, ...unread];
        options.dropped.push(...unread.map(({ alias }) => `the column ${String(alias)}`));
        return written;
    };
    // A formula is named by its own label, a field by the label of the column.
    const writeColumn = (column, old, baseType, formulas) => {
        const read = old?.definition;
        const isFormula = column.formula !== undefined;
        const isSameLabel = old && read?.label === column.label && (read?.formula !== undefined) === isFormula;
        const label = isSameLabel ? old.stored.label : isFormula ? null : column.label;
        if (isFormula)
            return { label: label ?? null, field: formulas.write(column, read?.formula === undefined ? undefined : (0, native_js_1.childObject)(old?.stored, 'field') ?? undefined, read) };
        return { label: label ?? null, field: old && read?.field === column.field ? old.stored.field ?? null : (0, stored_criteria_js_1.storedField)(column, column.field ?? '', baseType) };
    };
    const readColumn = (column, translations) => {
        const alias = (0, native_js_1.textOf)(column.alias) ?? '';
        const label = (0, xml_js_1.translatedText)(column.label, translations) || (0, xml_js_1.translatedText)((0, native_js_1.childObject)(column, 'field', 'formula')?.label, translations);
        return (0, validation_js_1.compact)({ ...(0, stored_criteria_js_1.readStoredField)(column.field), alias, label: label === '' || label === alias ? undefined : label });
    };
    const writeCriteria = (definition, stored, before, formulas, options, where) => {
        const isSame = before !== null && (0, validation_js_1.stableText)(before.criteria) === (0, validation_js_1.stableText)(definition.criteria);
        const unchanged = isSame ? formulas.kept((0, native_js_1.childObject)(stored)) : null;
        if (unchanged)
            return unchanged;
        if (before)
            (0, losses_js_1.refuseLosses)(`changing the criteria of ${where}`, before.criteriaLosses, options);
        const conditions = definition.criteria ? (0, dataset_definition_js_1.fieldConditions)(definition.criteria) : [];
        const types = (0, dataset_info_js_1.typesOf)(definition.type, conditions.map(dataset_definition_js_1.withNamesAsFormula), `${where}.criteria`);
        const write = (given) => {
            if ('all' in given)
                return group('AND', given.all.map(write));
            if ('any' in given)
                return group('OR', given.any.map(write));
            // The editor keeps more about a condition than it means, such as how it lists the values.
            const same = before?.conditions.find(({ definition: old }) => (0, validation_js_1.stableText)(old) === (0, validation_js_1.stableText)(given));
            const kept = formulas.kept(same?.stored ?? null);
            if (kept)
                return kept;
            const { kind, hasTextKeys } = types[conditions.indexOf(given)];
            const condition = (0, dataset_definition_js_1.withNamesAsFormula)(given);
            const isFormula = condition.formula !== undefined;
            const subject = {
                field: isFormula ? formulas.write(condition) : (0, stored_criteria_js_1.storedField)(condition, condition.field ?? '', definition.type),
                kind,
                hasTextKeys,
                ...((0, dataset_info_js_1.isLookup)({ kind, source: condition }) ? (0, stored_criteria_js_1.nameState)() : (0, stored_criteria_js_1.plainState)(kind, isFormula)),
            };
            return (0, stored_criteria_js_1.storedFilter)(condition, subject, condition, `${where}.criteria: ${condition.field ?? condition.formula}`);
        };
        const root = definition.criteria ? write(definition.criteria) : group('AND', []);
        return root._T_ === 'filter' ? group('AND', [root]) : root;
    };
    const readCriteria = (root, conditions, losses) => {
        const read = (stored) => {
            if (stored._T_ === 'filter') {
                const definition = (0, losses_js_1.noteLoss)(losses, `the condition on ${String((0, native_js_1.childObject)(stored, 'field')?.uniqueId ?? 'a formula')}`, () => readFieldCondition(stored));
                if (definition)
                    conditions.push({ stored, definition });
                return definition ? [definition] : [];
            }
            const join = (0, losses_js_1.noteLoss)(losses, 'a group of conditions', () => readJoin(stored));
            const children = join ? (0, native_js_1.childObjects)(stored, 'children').flatMap(read) : [];
            return children.length === 0 ? [] : [join === 'OR' ? { any: children } : { all: children }];
        };
        return root ? read(root)[0] : undefined;
    };
    const readJoin = (stored) => {
        const code = (0, native_js_1.childObject)(stored, 'operator')?.code;
        if (code !== 'AND' && code !== 'OR')
            throw new losses_js_1.NotCovered(`it joins them with ${String(code)}`);
        return code;
    };
    const readFieldCondition = (stored) => {
        const { condition, ...options } = (0, stored_criteria_js_1.readStoredFilter)(stored);
        return (0, validation_js_1.compact)({ ...(0, stored_criteria_js_1.readStoredField)(stored.field), ...condition, ...options });
    };
    const group = (code, children) => (0, native_js_1.node)('condition', { operator: { code }, children, meta: null, field: null, targetFieldContext: { name: 'DEFAULT' }, fieldStateName: null });
    // The dataset also lists its formulas on their own, including ones no column uses at the moment.
    const formulaWriter = (dataset, baseType) => {
        const known = new Map((0, native_js_1.childObjects)(dataset, 'formulas').map((formula) => [formulaId(formula), formula]));
        const rewritten = new Set();
        let last = Math.max(0, ...[...known.keys()].map((id) => Number(/_(\d+)$/.exec(id)?.[1] ?? 0)).filter((number) => number < LARGEST_OWN_ID));
        const formulaIds = (part) => {
            if (Array.isArray(part))
                return part.flatMap(formulaIds);
            if (!(0, native_js_1.isNativeObject)(part))
                return [];
            return part._T_ === 'dataSetFormula' ? [formulaId(part)] : Object.values(part).flatMap((child) => formulaIds(child ?? null));
        };
        const relabelled = (part) => {
            if (Array.isArray(part))
                return part.map(relabelled);
            return (0, native_js_1.isNativeObject)(part) ? relabelledIn(part) : part;
        };
        const relabelledIn = (part) => {
            if (part._T_ === 'dataSetFormula')
                return known.get(formulaId(part)) ?? part;
            return Object.fromEntries(Object.entries(part).map(([key, child]) => [key, relabelled(child ?? null)]));
        };
        return {
            write: (source, stored, read) => {
                if (stored && read && read.formula === source.formula && read.type === source.type && read.label === source.label)
                    return stored;
                const sameFormula = source.alias === undefined && [...known.values()].find((formula) => (0, native_js_1.childObject)(formula, 'formula')?.formulaSQL === source.formula && (0, native_js_1.childObject)(formula, 'formula')?.dataType === source.type);
                if (sameFormula)
                    return sameFormula;
                last += stored ? 0 : 1;
                const id = stored ? formulaId(stored) : `:data.formula_${last}`;
                const fresh = (0, stored_criteria_js_1.storedField)(source, id, baseType, source.label ?? source.alias);
                const storedFormula = (0, native_js_1.childObject)(stored, 'formula');
                const formula = storedFormula
                    ? { ...fresh, formula: { ...(0, native_js_1.childObject)(fresh, 'formula'), id: storedFormula.id, ...(read?.label === source.label ? { label: storedFormula.label } : {}) } }
                    : fresh;
                if (stored && (read?.formula !== source.formula || read?.type !== source.type))
                    rewritten.add(id);
                known.set(id, formula);
                return formula;
            },
            kept: (part) => (!part || formulaIds(part).some((id) => rewritten.has(id)) ? null : relabelledIn(part)),
            all: () => [...known.values()],
        };
    };
    const formulaId = (formula) => (0, native_js_1.textOf)((0, native_js_1.childObject)(formula, 'formula')?.uniqueId) ?? '';
    // N/dataset gives columns ids of nine or ten digits, made from the alias; the UI counts up from 1.
    const LARGEST_OWN_ID = 1000000;
});
