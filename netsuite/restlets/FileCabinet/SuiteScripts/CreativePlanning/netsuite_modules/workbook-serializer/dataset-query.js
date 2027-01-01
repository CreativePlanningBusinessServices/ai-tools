/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Runs datasets and table tabs through N/query, because N/workbook cannot run a table and
 *   N/dataset returns internal ids without the names behind them.
 */
define(["require", "exports", "N/query", "./conditions.js", "./dataset-info.js", "./dates.js", "./draft-query.js", "./validation.js", "./workbook-definition.js"], function (require, exports, query, conditions_js_1, dataset_info_js_1, dates_js_1, draft_query_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.uniqueNames = exports.runTable = exports.runWorkingColumns = exports.runDataset = void 0;
    const runDataset = (info, paging) => (0, exports.runWorkingColumns)(info, info.columns.map(({ alias }) => ({ column: alias })), paging);
    exports.runDataset = runDataset;
    // In what is saved, a field may have gone since. The other columns still have something to show.
    const runWorkingColumns = (info, columns, paging) => {
        const wanted = columns.map((definition) => {
            const column = info.columns.find(({ alias }) => alias === definition.column);
            return { definition, column, problem: column ? column.problem : 'the dataset no longer has this column' };
        });
        const broken = wanted.filter(({ problem }) => problem !== undefined);
        const notes = broken.map(({ definition, problem }) => `left out ${definition.column}: ${problem}`);
        if (broken.length === wanted.length || broken.some(({ definition }) => definition.filter))
            throw new validation_js_1.ValidationError(`scripts cannot run this: ${notes.join('; ').replace(/left out /g, '')}`);
        const working = wanted.flatMap(({ definition, column, problem }) => (column && problem === undefined ? [{ definition, column }] : []));
        try {
            return { ...run(info, working, paging), ...(notes.length > 0 ? { notes } : {}) };
        }
        catch (error) {
            if (info.origin !== 'saved' || !(0, validation_js_1.isUnexpected)(error))
                throw error;
            throw new validation_js_1.ValidationError(`NetSuite's scripts cannot run ${info.id} as it is saved (${(0, validation_js_1.messageOf)(error)}); describe it and run that definition instead`);
        }
    };
    exports.runWorkingColumns = runWorkingColumns;
    const runTable = (tab, info, paging, where) => run(info, tab.columns.map((definition, index) => ({ column: (0, dataset_info_js_1.columnNamed)(info, definition.column, `${where}.columns[${index}]`), definition })), paging);
    exports.runTable = runTable;
    const run = (info, wanted, paging) => {
        const source = openQuery(info);
        try {
            return runPage(info, source, wanted, paging);
        }
        catch (error) {
            if (!(0, draft_query_js_1.isInvalidSearch)(error) && !(0, validation_js_1.isUnexpected)(error))
                throw error;
            const filters = wanted.flatMap(({ column: { source }, definition: { filter } }) => (filter ? (0, workbook_definition_js_1.conditionsOf)(filter).conditions.map((condition) => ({ ...source, ...condition })) : []));
            const obstacle = (0, draft_query_js_1.missingPeriodsHint)([info.definition], filters);
            if (obstacle !== undefined)
                throw new validation_js_1.ValidationError(`NetSuite cannot run this for now: ${obstacle}`);
            const hint = (0, draft_query_js_1.isInvalidSearch)(error) ? (0, dataset_info_js_1.failedFormulaHint)([info], wanted.map(({ column }) => column)) : undefined;
            throw hint === undefined ? error : new validation_js_1.ValidationError(`${(0, validation_js_1.messageOf)(error)}; ${hint}`);
        }
    };
    const runPage = (info, { target, sourceOf }, wanted, { pageIndex, pageSize }) => {
        const sources = wanted.map((entry) => inCurrency(sourceOf(entry.column.alias), entry, info));
        const cells = wanted.map(({ column, definition }, index) => cellColumns(sources[index], column, definition));
        const conditions = wanted.flatMap(({ definition: { filter } }, index) => (filter ? [filterCondition(target, sources[index], filter)] : []));
        target.columns = cells.flatMap(({ value, text }) => (text ? [value, text] : [value]));
        target.sort = sortedColumns(wanted).map((index) => sortOf(target, cells[index].text ?? cells[index].value, wanted[index].definition));
        if (conditions.length > 0)
            target.condition = target.and(...(target.condition ? [target.condition] : []), ...conditions);
        const names = (0, exports.uniqueNames)(wanted.map(({ column }) => column.alias));
        const paged = target.runPaged({ pageSize });
        const totalPages = paged.pageRanges.length;
        if (pageIndex > 0 && pageIndex >= totalPages)
            throw new validation_js_1.ValidationError(`pageIndex ${pageIndex} is past the last page (${totalPages} pages of ${pageSize})`);
        const results = totalPages === 0 ? [] : paged.fetch({ index: pageIndex }).data.results;
        const items = results.map(({ values }) => {
            let position = 0;
            return Object.fromEntries(cells.map(({ text }, index) => {
                const value = values[position++];
                return [names[index], text ? { value, text: values[position++] } : value];
            }));
        });
        return {
            columns: wanted.map(({ column, definition }, index) => (0, validation_js_1.compact)({ name: names[index], label: definition.label ?? column.label })),
            items,
            count: items.length,
            totalRecords: paged.count,
            totalPages,
            pageIndex,
            hasMore: pageIndex + 1 < totalPages,
            ...(totalPages === MOST_PAGES ? { isTotalCapped: true } : {}),
        };
    };
    const openQuery = (info) => (info.origin === 'saved' ? openSaved(info) : openDraft(info));
    const openSaved = (info) => {
        const target = loadQuery(info);
        const loaded = [...target.columns];
        return {
            target,
            sourceOf: (alias) => {
                const column = loaded.find((candidate) => candidate.alias === alias);
                if (!column)
                    throw new Error(`N/query has no column ${alias} in ${info.id}`);
                const options = column.formula ? { formula: column.formula, type: String(column.type) } : { fieldId: column.fieldId };
                return { holder: column.component ?? target, options };
            },
        };
    };
    // One column that no longer works keeps scripts from running the whole dataset.
    const loadQuery = ({ id, columns }) => {
        try {
            return query.load({ id });
        }
        catch (error) {
            const problems = columns.flatMap(({ alias, problem }) => (problem === undefined ? [] : `its column ${alias} does not work: ${problem}`));
            throw new validation_js_1.ValidationError(`scripts cannot run ${id}: ${problems.length > 0 ? `${problems.join('; ')}. Run its definition without that instead` : (0, validation_js_1.messageOf)(error)}`);
        }
    };
    const openDraft = (info) => {
        (0, dataset_info_js_1.refuseUnsaid)(info);
        const { target, sourceFrom } = (0, draft_query_js_1.draftQuery)(info.baseType, info.definition.criteria);
        return { target, sourceOf: (alias) => sourceFrom((0, dataset_info_js_1.columnNamed)(info, alias, info.id).source) };
    };
    const filterCondition = (target, source, filter) => {
        const { match, conditions } = (0, workbook_definition_js_1.conditionsOf)(filter);
        const compared = filter.compare ? { ...source, options: { ...source.options, context: filter.compare === 'path' ? 'HIERARCHY' : 'DISPLAY' } } : source;
        const built = conditions.map((condition) => (0, draft_query_js_1.queryCondition)(compared, condition, (0, conditions_js_1.isExact)(condition, filter)));
        if (built.length === 1)
            return built[0];
        return match === 'all' ? target.and(...built) : target.or(...built);
    };
    // An amount at another exchange rate, which its filter compares too.
    const inCurrency = (source, { column, definition: { consolidate, convertTo } }, { baseType }) => {
        if (!consolidate && !convertTo)
            return source;
        const converted = (date) => ({ name: 'CONVERTED', params: { currencyId: convertTo?.currency, date } });
        const context = consolidate ? 'CURRENCY_CONSOLIDATED' : converted(rateDate(convertTo?.date, (date) => (0, draft_query_js_1.columnSql)(baseType, column.source, converted(date))));
        return { ...source, options: { ...source.options, context } };
    };
    // N/query takes the rate of the day before the date it gets, so it gets the day after the wanted one. The SQL tells
    // whether that is still needed.
    const rateDate = (wanted, sqlWith) => {
        if (wanted === undefined)
            return (0, dates_js_1.rangeByName)('TODAY', 'convertTo').end;
        const date = (0, dates_js_1.isoToAccountText)(wanted);
        return sqlWith(date).includes(`'${wanted}'`) ? date : (0, dates_js_1.isoToAccountText)((0, dates_js_1.dayAfter)(wanted));
    };
    // A record shows its name next to its internal id, unless the tab asks for one of them.
    const cellColumns = ({ holder, options }, column, definition) => {
        const create = (context = options.context) => holder.createColumn((0, draft_query_js_1.columnOptions)((0, validation_js_1.compact)({ ...options, context })));
        if (!(0, dataset_info_js_1.isLookup)(column) || definition.show === 'id')
            return { value: create() };
        return { value: create(), text: create(definition.show === 'path' ? 'HIERARCHY' : 'DISPLAY') };
    };
    const sortOf = (target, column, { sort }) => target.createSort({ column, ascending: !sort?.descending, nullsLast: sort?.blanksLast === true, caseSensitive: sort?.caseSensitive === true });
    const sortedColumns = (wanted) => wanted
        .map(({ definition }, index) => ({ index, sort: definition.sort }))
        .filter(({ sort }) => sort !== undefined)
        .sort((one, other) => (one.sort?.priority ?? Infinity) - (other.sort?.priority ?? Infinity) || one.index - other.index)
        .map(({ index }) => index);
    const uniqueNames = (names) => names.map((name, index) => {
        const earlier = names.slice(0, index).filter((candidate) => candidate === name).length;
        return earlier === 0 ? name : `${name}_${earlier + 1}`;
    });
    exports.uniqueNames = uniqueNames;
    const MOST_PAGES = 1000;
});
