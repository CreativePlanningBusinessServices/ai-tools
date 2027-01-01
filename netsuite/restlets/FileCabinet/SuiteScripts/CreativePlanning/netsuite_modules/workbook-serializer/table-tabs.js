/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Table tabs to and from the stored form: which columns of the dataset they show and how,
 *   with their sorting, filters and conditional formats.
 */
define(["require", "exports", "./measures.js", "./dataset-info.js", "./losses.js", "./native.js", "./stored-criteria.js", "./validation.js", "./workbook-definition.js"], function (require, exports, measures_js_1, dataset_info_js_1, losses_js_1, native_js_1, stored_criteria_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.readTableColumns = exports.writeTableColumns = void 0;
    const writeTableColumns = (tab, dataset, where) => {
        const sortOrder = sortOrders(tab.columns);
        return tab.columns.map((definition, index) => {
            const place = `${where}.columns[${index}]`;
            const column = (0, dataset_info_js_1.columnNamed)(dataset, definition.column, `${place}.column`);
            const field = (0, stored_criteria_js_1.storedField)(column.source, column.uniqueId, dataset.baseType, column.label);
            const subject = { ...columnState(definition, column, place), field, kind: column.kind, hasTextKeys: column.hasTextKeys };
            return {
                datasetScriptId: dataset.id,
                dataSetColumnId: column.columnId,
                targetFieldContext: subject.context,
                sorting: definition.sort ? storedSort(definition.sort, sortOrder[index]) : null,
                criterion: definition.filter ? storedTableFilter(definition.filter, subject, `${place}.filter`) : null,
                customLabel: definition.label ?? null,
                fieldStateName: subject.state,
                conditionalFormat: definition.conditionalFormat ? [storedFormat(definition.conditionalFormat, column, index + 1, `${place}.conditionalFormat`)] : [],
                width: definition.width ?? null,
            };
        });
    };
    exports.writeTableColumns = writeTableColumns;
    const readTableColumns = (stored, dataset, labelOf, losses) => {
        const sorted = stored.filter((item) => item.sorting).sort((one, other) => orderOf(one) - orderOf(other));
        // The sorts apply in the order of the columns unless something else was chosen, so only then it is worth saying.
        const isUsualOrder = sorted.every((item, index) => index === 0 || stored.indexOf(sorted[index - 1]) < stored.indexOf(item));
        return stored.flatMap((item) => {
            const column = dataset.columns.find((candidate) => candidate.columnId === item.dataSetColumnId);
            if (!column) {
                (0, losses_js_1.addLoss)(losses, `${dataset.id} no longer has the column with id ${String(item.dataSetColumnId)}`, item);
                return [];
            }
            const priority = item.sorting && !isUsualOrder ? sorted.indexOf(item) + 1 : undefined;
            const [format] = (0, native_js_1.childObjects)(item, 'conditionalFormat');
            return [
                (0, validation_js_1.compact)({
                    column: column.alias,
                    label: labelOf(item.customLabel),
                    width: (0, native_js_1.numberOf)(item.width),
                    ...(0, losses_js_1.noteLoss)(losses, `how ${column.alias} is shown`, () => readState(item, column), item, 'shown'),
                    sort: item.sorting ? (0, validation_js_1.compact)({ ...readSort((0, native_js_1.childObject)(item, 'sorting') ?? {}), priority }) : undefined,
                    filter: item.criterion ? (0, losses_js_1.noteLoss)(losses, `the filter on ${column.alias}`, () => readTableFilter((0, native_js_1.childObject)(item, 'criterion') ?? {}, item.targetFieldContext), item, 'filter') : undefined,
                    conditionalFormat: format && (0, losses_js_1.noteLoss)(losses, `the conditional format of ${column.alias}`, () => readFormat(format), format),
                }),
            ];
        });
    };
    exports.readTableColumns = readTableColumns;
    const columnState = (definition, column, where) => {
        const { show } = definition;
        if (definition.consolidate || definition.convertTo)
            return amountState(definition, column, where);
        if (show && !(0, dataset_info_js_1.isLookup)(column))
            throw new validation_js_1.ValidationError(`${where}: ${column.alias} is not a record field, so "show" does not apply`);
        if ((0, dataset_info_js_1.isLookup)(column) && show !== 'id')
            return show === 'path' ? { state: 'hierarchy', context: { name: 'HIERARCHY' } } : (0, stored_criteria_js_1.nameState)();
        if (column.kind === 'currency' && column.stored?.consolidable)
            return { state: 'unconsolidated', context: { name: 'UNCONSOLIDATED' } };
        return (0, stored_criteria_js_1.plainState)(column.kind, column.source.formula !== undefined);
    };
    const amountState = ({ consolidate, convertTo }, column, where) => {
        if (column.kind !== 'currency')
            throw new validation_js_1.ValidationError(`${where}: ${column.alias} is not a currency amount, so it cannot be consolidated or converted`);
        if (consolidate) {
            if (!column.stored?.consolidable)
                throw new validation_js_1.ValidationError(`${where}: NetSuite cannot consolidate ${column.alias}; use convertTo`);
            return { state: 'consolidated', context: { name: 'CONSOLIDATED' } };
        }
        if (!column.stored?.convertible)
            throw new validation_js_1.ValidationError(`${where}: NetSuite cannot convert ${column.alias}${column.stored?.consolidable ? '; use consolidate' : ''}`);
        if (convertTo?.currency === undefined)
            throw new validation_js_1.ValidationError(`${where}.convertTo needs the internal id of a currency`);
        const date = convertTo.date ? { type: 'DATE', value: convertTo.date } : { type: 'DATE_RANGE', dateId: 'TODAY', dateType: 'END' };
        return { state: 'converted', context: { name: 'CONVERTED', args: { currencyId: String(convertTo.currency), date } } };
    };
    const readState = (item, column) => {
        switch (item.fieldStateName) {
            case 'consolidated':
                return { consolidate: true };
            case 'converted': {
                const args = (0, native_js_1.childObject)(item, 'targetFieldContext', 'args');
                return { convertTo: (0, validation_js_1.compact)({ currency: Number(args?.currencyId), date: readRateDate((0, native_js_1.childObject)(args, 'date')) }) };
            }
            case 'hierarchy':
                return { show: 'path' };
            case 'raw':
                return (0, dataset_info_js_1.isLookup)(column) ? { show: 'id' } : {};
            case 'display':
            case 'unconsolidated':
            case null:
            case undefined:
                return {};
            default:
                throw new losses_js_1.NotCovered(`the page calls it ${JSON.stringify(item.fieldStateName)}, which this format does not cover`);
        }
    };
    const readRateDate = (date) => {
        if (date?.type === 'DATE')
            return (0, native_js_1.textOf)(date.value);
        if (date && date.dateId !== 'TODAY')
            throw new losses_js_1.NotCovered('it is converted at the rate of a relative date');
        return undefined;
    };
    const sortOrders = (columns) => {
        const ranked = columns
            .map((column, index) => ({ index, priority: column.sort?.priority ?? Number.MAX_SAFE_INTEGER, isSorted: column.sort !== undefined }))
            .filter(({ isSorted }) => isSorted)
            .sort((one, other) => one.priority - other.priority || one.index - other.index);
        return columns.map((_column, index) => ranked.findIndex((entry) => entry.index === index));
    };
    const storedSort = (sort, order) => ({
        caseSensitive: sort.caseSensitive === true,
        nullFirst: sort.blanksLast !== true,
        direction: sort.descending ? 'DESCENDING' : 'ASCENDING',
        localeId: 'en_US',
        order,
    });
    const orderOf = (item) => (0, native_js_1.numberOf)((0, native_js_1.childObject)(item, 'sorting')?.order) ?? 0;
    const readSort = (sorting) => (0, validation_js_1.compact)({
        descending: sorting.direction === 'DESCENDING' || undefined,
        caseSensitive: sorting.caseSensitive === true || undefined,
        blanksLast: sorting.nullFirst === false || undefined,
    });
    // The page edits comparisons as a condition that can hold several, even when there is one, and what is picked as a
    // filter by itself. In the other form its dialog opens without the filter, and a bare comparison on a converted
    // column looks at the original amounts.
    const storedTableFilter = (filter, subject, where) => {
        const { match, conditions } = (0, workbook_definition_js_1.conditionsOf)(filter);
        const filters = conditions.map((condition) => (0, stored_criteria_js_1.storedFilter)(condition, subject, filter, where));
        const [first] = filters;
        if (filters.some((filter) => (0, native_js_1.childObject)(filter, 'meta')?.subType !== (0, native_js_1.childObject)(first, 'meta')?.subType)) {
            throw new validation_js_1.ValidationError(`${where}: the conditions of one filter have to be of the same kind; do not mix dates with ranges, or values with comparisons`);
        }
        if ((0, stored_criteria_js_1.isPicked)(first)) {
            if (filters.length === 1)
                return first;
            throw new validation_js_1.ValidationError(`${where}: only comparisons can be combined in the filter of a table; put all the values into one ANY_OF or ANY_OF_NOT, or use the criteria of the dataset`);
        }
        return (0, native_js_1.node)('condition', { operator: { code: match === 'all' ? 'AND' : 'OR' }, children: filters, meta: first.meta, field: null, targetFieldContext: { name: 'DEFAULT' }, fieldStateName: null });
    };
    const readTableFilter = (criterion, columnContext) => {
        const children = criterion._T_ === 'filter' ? [criterion] : (0, native_js_1.childObjects)(criterion, 'children');
        if (children.length === 0 || children.some((child) => child._T_ !== 'filter'))
            throw new losses_js_1.NotCovered('it nests groups of conditions');
        const filters = children.map((child) => (0, stored_criteria_js_1.readStoredFilter)(child, columnContext));
        const [{ condition, caseSensitive, compare }] = filters;
        // The editor has one switch for all conditions of a filter.
        if (filters.some((filter) => filter.caseSensitive !== caseSensitive))
            throw new losses_js_1.NotCovered('only some of its conditions are case-sensitive');
        if (filters.some((filter) => filter.compare !== compare))
            throw new losses_js_1.NotCovered('only some of its conditions compare names');
        const conditions = filters.map((filter) => filter.condition);
        const set = conditions.length === 1 ? condition : (0, native_js_1.childObject)(criterion, 'operator')?.code === 'OR' ? { any: conditions } : { all: conditions };
        // That a filter compares the consolidated amount follows from its column, too.
        return (0, validation_js_1.compact)({ ...set, caseSensitive, compare: compare === 'consolidated' ? undefined : compare });
    };
    // The rules look at the value of the cell; text rules at the name it shows.
    const storedFormat = (format, column, position, where) => {
        const kind = column.kind === 'record' || column.kind === 'multiSelect' || column.kind === 'longText' ? 'text' : column.kind;
        if (kind === 'date' || kind === 'datetime' || kind === 'period' || kind === 'boolean') {
            throw new validation_js_1.ValidationError(`${where}: the workbook editor only colours cells with numbers or text; add a formula column to the dataset for this`);
        }
        return (0, native_js_1.node)('cellConditionalFormat', {
            id: `cellConditionalFormatId${position}`,
            formatRules: format.rules.map((rule, index) => (0, native_js_1.node)('conditionalFormatRule', {
                id: `conditionalFormatRuleId${index}`,
                style: (0, measures_js_1.ruleStyle)(rule),
                filter: (0, native_js_1.node)('conditionalFormatFilter', { operator: { code: rule.operator }, expressions: (0, stored_criteria_js_1.storedValues)(rule, { kind }, `${where}.rules[${index}]`).values }),
            })),
        });
    };
    const readFormat = (format) => {
        const rules = (0, native_js_1.childObjects)(format, 'formatRules').map((rule) => {
            const filter = (0, native_js_1.childObject)(rule, 'filter') ?? {};
            const operator = (0, stored_criteria_js_1.readOperator)(filter);
            const stored = (0, native_js_1.childList)(filter, 'expressions').map((value) => (0, native_js_1.childObject)(value));
            return { operator, values: (0, stored_criteria_js_1.readStoredValues)(operator, stored), ...(0, measures_js_1.readRuleStyle)((0, native_js_1.childObject)(rule, 'style')) };
        });
        return { rules };
    };
});
