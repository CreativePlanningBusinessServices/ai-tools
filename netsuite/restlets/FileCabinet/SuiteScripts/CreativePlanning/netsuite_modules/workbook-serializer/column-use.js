/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: How pivots and charts use a dataset column: the field itself, a part of its date, its
 *   hierarchy, or its amount in another currency. Every use can be written to the stored form and read back.
 */
define(["require", "exports", "./dataset-info.js", "./dates.js", "./losses.js", "./native.js", "./validation.js"], function (require, exports, dataset_info_js_1, dates_js_1, losses_js_1, native_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.usesOtherColumns = exports.columnName = exports.readDatePart = exports.readUse = exports.PARENT_HIERARCHY = exports.amountExpression = exports.useExpression = exports.isDateColumn = exports.fieldExpression = exports.tabColumn = void 0;
    // A tab on one dataset names columns by alias; a tab on linked datasets writes "<dataset id>.<alias>".
    const tabColumn = (datasets, name, where) => {
        if (datasets.length === 1)
            return usableColumn(datasets[0], name, where);
        const dataset = datasets.find((candidate) => name.startsWith(`${candidate.id}.`));
        if (!dataset) {
            throw new validation_js_1.ValidationError(`${where}: this tab uses linked datasets, so write the column as <dataset id>.<alias> with one of ${datasets.map(({ id }) => id).join(', ')}`);
        }
        return usableColumn(dataset, name.slice(dataset.id.length + 1), where);
    };
    exports.tabColumn = tabColumn;
    const usableColumn = (dataset, alias, where) => {
        const column = (0, dataset_info_js_1.columnNamed)(dataset, alias, where);
        const { kind, stored } = column;
        if (!stored)
            throw new validation_js_1.ValidationError(`${where}: pivots and charts cannot use ${alias}, ${NOT_IN_PIVOTS[kind] ?? `because NetSuite has no pivots on ${dataset.baseType}; show it in a table instead`}`);
        return { ...column, stored, datasetId: dataset.id };
    };
    const fieldExpression = (column) => (0, native_js_1.call)('field', { type: column.stored, dataSourceId: column.datasetId, fieldId: column.uniqueId });
    exports.fieldExpression = fieldExpression;
    const isDateColumn = (column) => column.kind === 'date' || column.kind === 'datetime';
    exports.isDateColumn = isDateColumn;
    const useExpression = (use, column, where) => {
        const field = (0, exports.fieldExpression)(column);
        if (use.hierarchy)
            return hierarchyExpression(use, column, where);
        if ((0, exports.isDateColumn)(column))
            return dateProperty(field, use);
        if (use.date)
            throw new validation_js_1.ValidationError(`${where}: ${use.column} is not a date, so "date" does not apply`);
        return (0, exports.amountExpression)(use, column, where);
    };
    exports.useExpression = useExpression;
    const amountExpression = (use, column, where) => {
        const field = (0, exports.fieldExpression)(column);
        if ((use.consolidate || use.convertTo) && column.kind !== 'currency') {
            throw new validation_js_1.ValidationError(`${where}: ${column.alias} is not a currency amount, so it cannot be consolidated or converted`);
        }
        if (use.consolidate) {
            if (!column.stored.consolidable)
                throw new validation_js_1.ValidationError(`${where}: NetSuite cannot consolidate ${column.alias}; use convertTo`);
            return (0, native_js_1.call)('simpleConsolidate', { expression: field });
        }
        if (use.convertTo) {
            if (!column.stored.convertible)
                throw new validation_js_1.ValidationError(`${where}: NetSuite cannot convert ${column.alias}; ${column.stored.consolidable ? 'use consolidate' : 'a formula column has one currency only'}`);
            const { currency, date } = use.convertTo;
            return (0, native_js_1.call)('currencyConversion', (0, validation_js_1.compact)({ expression: field, targetCurrency: currency, date: date && (0, native_js_1.node)('localDate', { ms: (0, dates_js_1.isoToStoredMs)(date) }) }));
        }
        return field;
    };
    exports.amountExpression = amountExpression;
    // The columns N/workbook and the editor can break a date into. Only the week hierarchy has a day of the week.
    const dateProperty = (field, use) => (0, native_js_1.call)('dateTimeProperty', {
        dateTime: field,
        hierarchy: use.weekBased || use.date === 'dayOfWeek' ? 'week' : 'month',
        property: use.date === undefined || use.date === 'date' ? 'datetime' : use.date,
    });
    const hierarchyExpression = (use, column, where) => {
        if (column.kind !== 'record')
            throw new validation_js_1.ValidationError(`${where}: ${use.column} is not a record field, so "hierarchy" does not apply`);
        const levels = (0, native_js_1.call)('hierarchy', { hierarchy: exports.PARENT_HIERARCHY, expression: (0, exports.fieldExpression)(column) });
        if (use.hierarchy === 'levels')
            return levels;
        return (0, native_js_1.call)('hierarchyToText', { delimiter: ' : ', levelToText: (0, native_js_1.call)('recordDisplayValue', { record: (0, native_js_1.call)('lambdaArgument') }), hierarchy: levels });
    };
    exports.PARENT_HIERARCHY = (0, native_js_1.node)('stringBasedHierarchyIdentifier', { id: 'parent' });
    const readUse = (expression, datasets) => {
        if (!(0, native_js_1.isNativeObject)(expression))
            throw new losses_js_1.NotCovered('it has no expression');
        const args = (0, native_js_1.childObject)(expression, 'args') ?? {};
        switch (expression.function) {
            case 'field':
                return { column: (0, exports.columnName)(expression, datasets) };
            case 'dateTimeProperty':
                return (0, validation_js_1.compact)({ column: (0, exports.columnName)(args.dateTime, datasets), ...(0, exports.readDatePart)(args) });
            case 'hierarchy':
                return { column: (0, exports.columnName)(args.expression, datasets), hierarchy: 'levels' };
            case 'hierarchyToText':
                return { column: (0, exports.columnName)((0, native_js_1.childObject)(args, 'hierarchy', 'args')?.expression, datasets), hierarchy: 'path' };
            case 'simpleConsolidate':
                return { column: (0, exports.columnName)(args.expression, datasets), consolidate: true };
            case 'currencyConversion': {
                const ms = (0, native_js_1.numberOf)((0, native_js_1.childObject)(args, 'date')?.ms);
                if (args.date && ms === undefined)
                    throw new losses_js_1.NotCovered('it converts at the rate of a relative date');
                const convertTo = (0, validation_js_1.compact)({ currency: (0, native_js_1.numberOf)(args.targetCurrency), date: ms === undefined ? undefined : (0, dates_js_1.storedMsToIsoDate)(ms) });
                return { column: (0, exports.columnName)(args.expression, datasets), convertTo };
            }
            default:
                throw new losses_js_1.NotCovered(`it uses ${String(expression.function)}, which this format does not cover; a formula column in the dataset may do the same`);
        }
    };
    exports.readUse = readUse;
    const readDatePart = (args) => {
        const part = DATE_PART_NAMES[(0, native_js_1.textOf)(args.property) ?? ''];
        if (!part)
            throw new losses_js_1.NotCovered(`the date part ${String(args.property)}`);
        // The full date needs no mention, except next to "weekBased", which always goes with a part.
        const isWeekBased = args.hierarchy === 'week' && part !== 'dayOfWeek';
        return (0, validation_js_1.compact)({ date: part === 'date' && !isWeekBased ? undefined : part, weekBased: isWeekBased || undefined });
    };
    exports.readDatePart = readDatePart;
    // The name a stored field has in the definition.
    const columnName = (field, datasets) => {
        const args = (0, native_js_1.childObject)(field, 'args');
        const dataset = datasets.find((candidate) => candidate.id === args?.dataSourceId);
        if (!args || !dataset)
            throw new losses_js_1.NotCovered('it does not refer to a field of the tab\'s dataset');
        const column = dataset.columns.find((candidate) => candidate.uniqueId === args.fieldId);
        if (!column)
            throw new losses_js_1.NotCovered(`${dataset.id} no longer has the column ${String(args.fieldId)}`);
        return datasets.length === 1 ? column.alias : `${dataset.id}.${column.alias}`;
    };
    exports.columnName = columnName;
    // Whether a column that a stored tab or link refers to is gone, or another field, in the dataset as it will be.
    const usesOtherColumns = (stored, before, datasetOf) => {
        const meaningIn = (isMeant, { columns }) => {
            const column = columns.find(isMeant);
            return (0, validation_js_1.stableText)(column && { field: column.source.field, kind: column.kind, stored: column.stored });
        };
        return columnMatches(stored, before.id).some((isMeant) => meaningIn(isMeant, before) !== meaningIn(isMeant, datasetOf(before.id)));
    };
    exports.usesOtherColumns = usesOtherColumns;
    // Tables refer to a column by its number, pivots, charts and links by its field.
    const columnMatches = (part, datasetId) => {
        if (Array.isArray(part))
            return part.flatMap((item) => columnMatches(item, datasetId));
        if (!(0, native_js_1.isNativeObject)(part))
            return [];
        const args = part.function === 'field' ? (0, native_js_1.childObject)(part, 'args') : null;
        return [
            ...(args?.dataSourceId === datasetId ? [({ uniqueId }) => uniqueId === args.fieldId] : []),
            ...(part.datasetScriptId === datasetId ? [({ columnId }) => columnId === part.dataSetColumnId] : []),
            ...Object.values(part).flatMap((child) => columnMatches(child, datasetId)),
        ];
    };
    const NOT_IN_PIVOTS = {
        longText: 'which is a long text; show it in a table instead',
        percent: 'because the formula calculates a PERCENT; give it the type FLOAT and the measure a percent format',
    };
    const DATE_PART_NAMES = { year: 'year', quarter: 'quarter', month: 'month', day: 'day', dayOfWeek: 'dayOfWeek', datetime: 'date' };
});
