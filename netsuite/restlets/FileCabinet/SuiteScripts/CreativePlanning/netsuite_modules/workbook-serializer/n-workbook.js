/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Calls whose typings do not match what NetSuite takes. N/workbook's list text values as
 *   numeric enums, and several options have other names or are missing; N/query's lack its delete.
 */
define(["require", "exports", "N/query", "N/workbook", "./validation.js"], function (require, exports, query, workbook, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.deleteSavedQuery = exports.pivotCells = exports.runPivot = exports.build = exports.createExpression = void 0;
    const createExpression = (functionId, parameters = {}) => {
        const options = { functionId, parameters };
        if (!isExpressionOptions(options))
            throw new Error('unreachable');
        return workbook.createExpression(options);
    };
    exports.createExpression = createExpression;
    const build = (name, options) => {
        const builder = workbook[name];
        if (typeof builder !== 'function')
            throw new Error(`N/workbook has no ${name}`);
        return builder(options);
    };
    exports.build = build;
    // Pivots are all N/workbook can run. The hint is for when it fails without saying why.
    const runPivot = (pivotOptions, hint) => {
        const id = 'preview';
        const book = (0, exports.build)('create', { name: id, pivots: [(0, exports.build)('createPivot', { ...pivotOptions, id, name: id })] });
        if (!hasPivots(book))
            throw new Error('N/workbook built nothing to run');
        return (0, exports.pivotCells)(() => book.runPivot({ id }), hint);
    };
    exports.runPivot = runPivot;
    // Now and then NetSuite stops with an unexpected error on a pivot that runs fine right after, so that gets a second try.
    const pivotCells = (run, hint) => {
        const plainCells = () => JSON.parse(JSON.stringify(run()));
        try {
            return plainCells();
        }
        catch (error) {
            if (!(0, validation_js_1.isUnexpected)(error))
                throw pivotProblem(error, hint);
        }
        try {
            return plainCells();
        }
        catch (error) {
            throw pivotProblem(error, hint);
        }
    };
    exports.pivotCells = pivotCells;
    const pivotProblem = (error, hint) => {
        const message = (0, validation_js_1.messageOf)(error);
        if ((0, validation_js_1.isObject)(error) && error.name === 'PIVOT_DATA_TOO_BIG_FOR_AD_HOC_EXECUTION') {
            return new validation_js_1.ValidationError(`the tab is too large for a script (${message}); run it with a filter or with fewer rows and columns, or open it in the UI`);
        }
        return new validation_js_1.ValidationError(`NetSuite's scripts cannot run this tab (${message})${(0, validation_js_1.isUnexpected)(error) ? `; ${hint()}` : ''}`);
    };
    // Datasets and workbooks are kept as queries, so N/query deletes both.
    const deleteSavedQuery = (id) => {
        const remove = Reflect.get(query, 'delete');
        if (typeof remove !== 'function')
            throw new Error('N/query has no delete');
        remove({ id });
    };
    exports.deleteSavedQuery = deleteSavedQuery;
    const isExpressionOptions = (value) => (0, validation_js_1.isObject)(value) && typeof value.functionId === 'string';
    const hasPivots = (value) => (0, validation_js_1.isObject)(value) && 'runPivot' in value;
});
