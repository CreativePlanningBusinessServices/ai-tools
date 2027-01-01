/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Makes the result of a pivot readable: one item per cell, with the path of its row and
 *   column. An empty path is the total line.
 */
define(["require", "exports", "./dates.js", "./validation.js"], function (require, exports, dates_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.expressionText = exports.measureName = exports.pivotResult = void 0;
    const pivotResult = (cells, measures, aliasOf, { pageIndex, pageSize }) => {
        const all = (Array.isArray(cells) ? cells : []).filter(validation_js_1.isObject);
        const rows = all.map(({ row }) => ((0, validation_js_1.isObject)(row) ? row : {}));
        const columns = all.map(({ column }) => ((0, validation_js_1.isObject)(column) ? column : {}));
        const rowPaths = axisPaths(rows);
        const columnPaths = axisPaths(columns);
        const hasColumns = columns.some(({ dataDimension }) => (0, validation_js_1.isObject)(dataDimension));
        const items = all.map((cell, index) => (0, validation_js_1.compact)({ row: rowPaths[index], column: hasColumns ? columnPaths[index] : undefined, values: measureValues(cell, measures) }));
        const totalPages = Math.ceil(items.length / pageSize);
        if (pageIndex > 0 && pageIndex >= totalPages)
            throw new validation_js_1.ValidationError(`pageIndex ${pageIndex} is past the last page (${totalPages} pages of ${pageSize})`);
        const page = items.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize);
        const rowDimensions = axisDimensions(rows);
        const columnDimensions = axisDimensions(columns);
        const notes = levelNotes([...rowDimensions, ...columnDimensions], aliasOf);
        return {
            rows: axisLabels(rowDimensions, aliasOf),
            columns: axisLabels(columnDimensions, aliasOf),
            measures: measures.map(({ name }) => name),
            items: page,
            count: page.length,
            totalRecords: items.length,
            totalPages,
            pageIndex,
            hasMore: pageIndex + 1 < totalPages,
            ...(notes.length > 0 ? { notes } : {}),
        };
    };
    exports.pivotResult = pivotResult;
    const measureName = (measure, aliasOf) => {
        if (typeof measure.label === 'string' && measure.label !== '')
            return measure.label;
        if (typeof measure.aggregation !== 'string')
            return (0, exports.expressionText)(measure.expression, aliasOf);
        const expressions = Array.isArray(measure.expressions) && measure.expressions.length > 0 ? measure.expressions : [measure.expression];
        return `${measure.aggregation} of ${expressions.map((expression) => (0, exports.expressionText)(expression, aliasOf)).join(', ')}`;
    };
    exports.measureName = measureName;
    // NetSuite lists a row before the rows below it, but only says what the innermost one is.
    const axisPaths = (sides) => {
        const levels = sides.reduce((most, { dataDimension }) => Math.max(most, nesting(dataDimension)), 0);
        let path = [];
        return sides.map(({ dataDimension, itemValues }) => {
            const values = (Array.isArray(itemValues) ? itemValues : []).filter(validation_js_1.isObject).map(({ value }) => cellValue(value));
            path = (0, validation_js_1.isObject)(dataDimension) ? [...path.slice(0, levels - nesting(dataDimension)), values.length === 1 ? values[0] : values] : [];
            return path;
        });
    };
    // The items of every dimension of an axis, from the outermost in.
    const axisDimensions = (sides) => {
        const widest = sides.map(({ dataDimension }) => dataDimension).reduce((best, candidate) => (nesting(candidate) > nesting(best) ? candidate : best), undefined);
        const dimensions = [];
        for (let dimension = widest; (0, validation_js_1.isObject)(dimension); dimension = innerDimension(dimension))
            dimensions.push((Array.isArray(dimension.items) ? dimension.items : []).filter(validation_js_1.isObject));
        return dimensions;
    };
    const axisLabels = (dimensions, aliasOf) => dimensions.map((items) => {
        const labels = items.map((item) => itemLabel(item, aliasOf));
        return labels.length === 1 ? labels[0] : labels;
    });
    const levelNotes = (dimensions, aliasOf) => dimensions
        .flat()
        .filter(({ expression }) => (0, validation_js_1.isObject)(expression) && expression.functionId === 'HIERARCHY')
        .map((item) => `${itemLabel(item, aliasOf)}: a level that has others below it comes twice, first with the total of them all and then on its own; SuiteScript does not say which level is below which`);
    const itemLabel = ({ label, expression }, aliasOf) => (typeof label === 'string' && label !== '' ? label : (0, exports.expressionText)(expression, aliasOf));
    const nesting = (dimension) => ((0, validation_js_1.isObject)(dimension) && Array.isArray(dimension.items) ? 1 + nesting(innerDimension(dimension)) : 0);
    const innerDimension = (dimension) => (Array.isArray(dimension.children) ? dimension.children : []).find((child) => (0, validation_js_1.isObject)(child) && Array.isArray(child.items));
    const measureValues = (cell, measures) => {
        const found = (Array.isArray(cell.measureValues) ? cell.measureValues : []).filter(validation_js_1.isObject);
        return Object.fromEntries(measures.flatMap(({ name, matches }) => {
            const match = found.find(({ measure }) => (0, validation_js_1.isObject)(measure) && matches(measure));
            return match ? [[name, cellValue(match.value)]] : [];
        }));
    };
    // A record shows its name, an amount its number, and a duration its hours.
    const cellValue = (value) => {
        if (!(0, validation_js_1.isObject)(value))
            return value ?? null;
        if (value.units === 'SECONDS')
            return Number(value.amount) / 3600;
        if (value.amount !== undefined)
            return value.amount;
        if (value.start !== undefined)
            return `${String(value.start)} - ${String(value.end)}`;
        return typeof value.name === 'string' ? value.name : recordKey(value) ?? null;
    };
    const recordKey = (value) => {
        const holder = (0, validation_js_1.isObject)(value.primaryKey) ? value.primaryKey : value;
        return (0, validation_js_1.isObject)(holder.properties) ? holder.properties.__key__ : undefined;
    };
    // ============ Expressions in words ============
    const expressionText = (expression, aliasOf) => {
        if (!(0, validation_js_1.isObject)(expression))
            return JSON.stringify(expression) ?? '';
        const name = String(expression.functionId);
        const parameters = (0, validation_js_1.isObject)(expression.parameters) ? expression.parameters : {};
        const { property, value, measure } = parameters;
        const text = (key, separator = ', ') => listed(parameters[key]).map((item) => (0, exports.expressionText)(item, aliasOf)).join(separator);
        switch (name) {
            case 'FIELD':
                return aliasOf(String(parameters.fieldId), String(parameters.datasetId));
            case 'CONSTANT':
                return (0, validation_js_1.isObject)(value) ? String(recordKey(value) ?? JSON.stringify(value)) : String(value);
            case 'DATE_TIME_PROPERTY':
                return property === 'DATE' ? text('dateTime') : `${text('dateTime')} (${String(property).toLowerCase().replace(/_/g, ' ')})`;
            case 'HIERARCHY_TO_TEXT':
                return text('hierarchy').replace(/ \(levels\)$/, ' (path)');
            case 'DATE_RANGE_SELECTOR_ID':
            case 'DATE_SELECTOR_ID':
                return rangeText(text('selectorId'));
            case 'MEASURE_VALUE':
                return (0, validation_js_1.isObject)(measure) ? (0, exports.measureName)(measure, aliasOf) : 'measure';
            case 'AND':
            case 'OR':
                return `(${text('expressions', ` ${name.toLowerCase()} `)})`;
            case 'COMPARE':
                return `${text('operand1')} ${COMPARISON_SYMBOLS[String(parameters.comparisonType)] ?? String(parameters.comparisonType)} ${text('operand2')}`;
            default:
                return (PHRASES[name] ?? name).replace(/\{(\w+)\}/g, (_whole, key) => text(key));
        }
    };
    exports.expressionText = expressionText;
    const rangeText = (code) => (0, dates_js_1.rangeNameForCode)(code) ?? code;
    const listed = (value) => (Array.isArray(value) ? value : [value]);
    const COMPARISON_SYMBOLS = { EQUAL: '=', GREATER: '>', GREATER_OR_EQUAL: '>=', LESS: '<', LESS_OR_EQUAL: '<=' };
    const PHRASES = {
        HIERARCHY: '{expression} (levels)',
        SIMPLE_CONSOLIDATE: '{expression} (consolidated)',
        CURRENCY_CONVERSION: '{expression} (converted)',
        RECORD_KEY: '{record}',
        TRUNCATE_DATE_TIME: '{dateTime}',
        LAMBDA: 'value',
        NOT: 'not {expression}',
        IS_NULL: '{expression} is empty',
        ANY_OF: '{expression} is any of {set}',
        CHILD_OF: '{child} is {parent} or below it',
        BETWEEN: '{expression} between {min} and {max}',
        IN_RANGE: '{value} within {range}',
        EQUALS: '({operand1} = {operand2})',
        PLUS: '({operand1} + {operand2})',
        MINUS: '({operand1} - {operand2})',
        MULTIPLY: '({operand1} * {operand2})',
        DIVIDE: '({operand1} / {operand2})',
    };
});
