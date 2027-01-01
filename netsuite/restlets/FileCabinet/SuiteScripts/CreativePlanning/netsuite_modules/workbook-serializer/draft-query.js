/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: The type, fields and criteria of a dataset definition as an N/query query, which runs
 *   without saving anything. It also checks them: N/query mostly names the field that is wrong, where
 *   N/dataset and N/workbook only say "An unexpected SuiteScript error has occurred".
 */
define(["require", "exports", "N/query", "./conditions.js", "./dataset-definition.js", "./validation.js"], function (require, exports, query, conditions_js_1, dataset_definition_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.conditionOptions = exports.columnOptions = exports.queryCondition = exports.columnSql = exports.typeInSql = exports.hasNames = exports.isInvalidSearch = exports.missingPeriodsHint = exports.proveCriteria = exports.proveQuery = exports.draftQuery = void 0;
    const draftQuery = (type, criteria) => {
        const target = query.create({ type });
        const joined = new Map();
        const holderOf = (path) => (0, dataset_definition_js_1.splitFieldPath)(path).steps.reduce(({ holder, path: done }, step) => {
            const key = `${done}.${step.fieldId}^${step.target ?? ''}<${step.source ?? ''}`;
            const { fieldId } = step;
            const next = joined.get(key) ?? (step.target ? holder.joinTo({ fieldId, target: step.target }) : step.source ? holder.joinFrom({ fieldId, source: step.source }) : holder.autoJoin({ fieldId }));
            joined.set(key, next);
            return { holder: next, path: key };
        }, { holder: target, path: '' }).holder;
        const sourceFrom = (source) => source.field === undefined
            ? { holder: target, options: { formula: source.formula ?? '', type: source.type } }
            : { holder: holderOf(source.field), options: { fieldId: (0, dataset_definition_js_1.splitFieldPath)(source.field).fieldId } };
        const build = (condition) => {
            if ('all' in condition)
                return target.and(...condition.all.map(build));
            if ('any' in condition)
                return target.or(...condition.any.map(build));
            return (0, exports.queryCondition)(sourceFrom((0, dataset_definition_js_1.comparedSource)(condition)), condition, (0, conditions_js_1.isExact)(condition, condition));
        };
        if (criteria)
            target.condition = build(criteria);
        return { target, sourceFrom };
    };
    exports.draftQuery = draftQuery;
    // Runs with a condition that is never true, so NetSuite checks everything but reads nothing.
    const proveQuery = (type, column = ONE, criteria) => {
        const [provable] = criteria ? withoutUnknownGroups(criteria) : [];
        const { target, sourceFrom } = (0, exports.draftQuery)(type, provable);
        const { holder, options } = sourceFrom(column);
        target.columns = [holder.createColumn((0, exports.columnOptions)(options))];
        const never = target.createCondition((0, exports.conditionOptions)({ ...ONE, operator: 'EQUAL', values: [2] }));
        target.condition = target.condition ? target.and(never, target.condition) : never;
        target.run();
    };
    exports.proveQuery = proveQuery;
    // Checks the criteria. Returns why they cannot run for now, if all that is missing are accounting periods: NetSuite saves
    // them all the same, and runs them once the periods are set up.
    const proveCriteria = (type, criteria) => {
        try {
            (0, exports.proveQuery)(type, undefined, criteria);
            return undefined;
        }
        catch (error) {
            const missing = missingPeriods(type, (0, dataset_definition_js_1.fieldConditions)(criteria));
            if (missing.length === 0)
                throw error;
            const canRun = (condition) => !periodsIn(condition).some((period) => missing.includes(period));
            (0, exports.proveQuery)(type, undefined, (0, dataset_definition_js_1.withEachCondition)(criteria, (condition) => (canRun(condition) ? condition : { ...condition, operator: 'EMPTY_NOT', values: [] })));
            return missingPeriodsText(missing);
        }
    };
    exports.proveCriteria = proveCriteria;
    // For when something does not run and NetSuite does not say why.
    const missingPeriodsHint = (definitions, filters = []) => {
        const missing = definitions.flatMap(({ type, criteria }) => missingPeriods(type, [...(criteria ? (0, dataset_definition_js_1.fieldConditions)(criteria) : []), ...filters]));
        return missing.length === 0 ? undefined : missingPeriodsText([...new Set(missing)]);
    };
    exports.missingPeriodsHint = missingPeriodsHint;
    // The relative periods that the account has no accounting period for. Everything that uses one fails, in NetSuite's page too.
    const missingPeriods = (type, conditions) => {
        const isMissing = (source, period) => {
            try {
                (0, exports.proveQuery)(type, undefined, { ...source, operator: 'WITHIN', values: [{ period }] });
                return false;
            }
            catch (error) {
                return (0, exports.isInvalidSearch)(error);
            }
        };
        const missing = conditions.flatMap((condition) => periodsIn(condition).filter((period) => isMissing({ field: condition.field, formula: condition.formula, type: condition.type }, period)));
        return [...new Set(missing)];
    };
    const periodsIn = ({ values }) => values.filter(conditions_js_1.isPeriod).map(({ period }) => period);
    const missingPeriodsText = (periods) => `this account has no accounting period for ${periods.join(', ')}, as happens in January before the new year is set up (Setup > Accounting > Manage Accounting Periods)`;
    // What NetSuite says of a search that cannot work, without the reason.
    const isInvalidSearch = (error) => /invalid or unsupported search/i.test((0, validation_js_1.messageOf)(error));
    exports.isInvalidSearch = isInvalidSearch;
    // N/query only shows the name of a field that holds internal ids or a long text.
    const hasNames = (type, column) => {
        try {
            (0, exports.columnSql)(type, column, 'DISPLAY');
            return true;
        }
        catch {
            return false;
        }
    };
    exports.hasNames = hasNames;
    // Such as FLOAT, from "BUILTIN_RESULT.TYPE_FLOAT(…)". A query itself only tells the types once it has found rows.
    const typeInSql = (type, column, context) => /BUILTIN_RESULT\.TYPE_([A-Z_]+)\(/.exec((0, exports.columnSql)(type, column, context))?.[1];
    exports.typeInSql = typeInSql;
    const columnSql = (type, column, context) => {
        const { target, sourceFrom } = (0, exports.draftQuery)(type);
        const { holder, options } = sourceFrom(column);
        target.columns = [holder.createColumn((0, exports.columnOptions)({ ...options, ...(context === undefined ? {} : { context }) }))];
        return target.toSuiteQL().query;
    };
    exports.columnSql = columnSql;
    const queryCondition = ({ holder, options }, condition, isCaseSensitive = false) => holder.createCondition((0, exports.conditionOptions)({ ...options, operator: condition.operator, values: (0, dataset_definition_js_1.suiteScriptValues)(condition), caseSensitive: isCaseSensitive }));
    exports.queryCondition = queryCondition;
    const columnOptions = (options) => {
        if (!isColumnOptions(options))
            throw new Error('unreachable');
        return options;
    };
    exports.columnOptions = columnOptions;
    const conditionOptions = (options) => {
        if (!isConditionOptions(options))
            throw new Error('unreachable');
        return options;
    };
    exports.conditionOptions = conditionOptions;
    const isColumnOptions = (value) => (0, validation_js_1.isObject)(value) && ('fieldId' in value || 'formula' in value);
    const isConditionOptions = (value) => (0, validation_js_1.isObject)(value) && 'operator' in value;
    // Scripts cannot run a condition on another group than "me", so that part goes unchecked.
    const withoutUnknownGroups = (condition) => {
        if ('all' in condition) {
            const all = condition.all.flatMap(withoutUnknownGroups);
            return all.length > 0 ? [{ all }] : [];
        }
        if ('any' in condition) {
            const any = condition.any.flatMap(withoutUnknownGroups);
            return any.length > 0 ? [{ any }] : [];
        }
        return condition.values.some(conditions_js_1.isUnknownGroup) ? [] : [condition];
    };
    const ONE = { formula: '1', type: 'INTEGER' };
});
