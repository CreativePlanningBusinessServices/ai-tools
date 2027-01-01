/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Finds what a stored tab has without its definition saying so, whatever it is. The tab is
 *   written from its definition once more, and both are put into a plain form in which ids and the order of
 *   lists without an order do not show, and each row, column and measure has all that belongs to it in one place.
 */
define(["require", "exports", "./axis-tabs.js", "./conditions.js", "./losses.js", "./measures.js", "./native.js", "./validation.js", "./xml.js"], function (require, exports, axis_tabs_js_1, conditions_js_1, losses_js_1, measures_js_1, native_js_1, validation_js_1, xml_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.unsaidParts = void 0;
    // Leaves out what the readers have already noted in "losses".
    const unsaidParts = (stored, written, losses, translations) => differences(plainTab(stored, losses, translations), plainTab(written, (0, losses_js_1.noLosses)(), translations), '');
    exports.unsaidParts = unsaidParts;
    // ============ Comparing ============
    const differences = (stored, written, place) => {
        if (stored === LEFT_OUT || (isNothing(stored) && isNothing(written)) || (0, validation_js_1.stableText)(stored) === (0, validation_js_1.stableText)(written))
            return [];
        if (Array.isArray(stored) && Array.isArray(written)) {
            if ((0, validation_js_1.stableText)(inFixedOrder(stored)) === (0, validation_js_1.stableText)(inFixedOrder(written)))
                return [`${place} is in another order`];
            return stored.length === written.length ? stored.flatMap((item, index) => differences(item, written[index], `${place}[${index}]`)) : listDifferences(stored, written, place);
        }
        if ((0, native_js_1.isNativeObject)(stored) && (0, native_js_1.isNativeObject)(written)) {
            return [...new Set([...Object.keys(stored), ...Object.keys(written)])].flatMap((key) => differences(stored[key], written[key], place ? `${place}.${key}` : key));
        }
        return [difference(place, stored, written)];
    };
    const listDifferences = (stored, written, place) => {
        const ahead = written.filter((item) => !isNothing(item));
        const found = stored.flatMap((item, index) => {
            const position = ahead.findIndex((candidate) => (0, validation_js_1.stableText)(candidate) === (0, validation_js_1.stableText)(item));
            const added = ahead.splice(0, position + 1).slice(0, -1).map((candidate) => difference(place, undefined, candidate));
            return position === -1 && !isNothing(item) ? [difference(`${place}[${index}]`, item, undefined)] : added;
        });
        return [...found, ...ahead.map((item) => difference(place, undefined, item))];
    };
    const difference = (place, stored, written) => {
        if (isNothing(written))
            return `${place} is ${shown(stored)}`;
        return isNothing(stored) ? `${place} has no ${shown(written)}` : `${place} is ${shown(stored)} and not ${shown(written)}`;
    };
    const shown = (value) => {
        const text = (0, validation_js_1.stableText)(value);
        return text.length > LONGEST_SHOWN ? `${text.slice(0, LONGEST_SHOWN)}…` : text;
    };
    // NetSuite writes some settings that are off and some texts that are empty, and leaves out others.
    const isNothing = (value) => value === undefined || value === null || value === false || value === '' || (typeof value === 'object' && Object.values(value).every(isNothing));
    const plainTab = (tab, losses, translations) => {
        const definition = (0, native_js_1.childObject)(tab, 'definition');
        const names = definition ? partNames(definition, { losses, translations, names: new Map() }) : new Map();
        const context = { losses, translations, names };
        const source = { datasets: inFixedOrder((0, native_js_1.childList)(tab, 'datasets')), datasetLink: tab.datasetLink };
        return definition ? { ...source, ...plainDefinition(definition, tab.format, context) } : { ...source, columns: plainColumns((0, native_js_1.childObjects)(tab, 'columns'), context) };
    };
    const plainDefinition = (definition, format, context) => {
        const isAbout = (element) => (0, native_js_1.childObjects)(element, 'measureValueSelectors').some((selector) => selectedMeasures(selector).length > 0);
        return {
            ...plainEntries(definition, context, ['rowAxis', 'columnAxis', 'categoryDef', 'legendDef', 'measures', 'styles']),
            rows: plainAxis((0, native_js_1.childObject)(definition.rowAxis ?? definition.categoryDef) ?? {}, context),
            columns: plainAxis((0, native_js_1.childObject)(definition.columnAxis ?? definition.legendDef) ?? {}, context),
            measures: plainMeasures(definition, format, context),
            styles: (0, native_js_1.childObjects)(definition.styles, 'elements').filter((element) => !isAbout(element)).map((element) => plain(element, context)),
            format: plainEntries((0, measures_js_1.formatParts)(format), context, ['layoutItem']),
        };
    };
    // Each dimension is held by the one before it, or by the root, and that also has its total. The titles of a chart's
    // axes go with its measures.
    const plainAxis = (axis, context) => {
        const root = (0, native_js_1.childObject)(axis, 'dimensionTree') ?? {};
        const levels = levelsIn(root);
        const innermost = levels[levels.length - 1]?.part ?? root;
        const sorting = (0, native_js_1.childObjects)(axis, 'sorting');
        const isStray = (definition) => !levels.some(({ part }) => sortedDimension(definition) === part.id);
        return {
            ...plainEntries(axis, context, ['dimensionTree', 'sorting', 'axes']),
            root: plainEntries(root, context, ['children', 'totalLineVisibility']),
            levels: levels.filter(({ part }) => !(0, losses_js_1.isNoted)(context.losses, part)).map((level) => plainLevel(level, sorting, context)),
            shown: plain(innermost.children, context),
            total: innermost.totalLineVisibility,
            sorting: sorting.filter(isStray).map((definition) => plain(definition, context)),
        };
    };
    const levelsIn = (holder) => {
        const part = (0, native_js_1.childObjects)(holder, 'children').find(isDimension);
        return part ? [{ part, holder }, ...levelsIn(part)] : [];
    };
    const plainLevel = ({ part, holder }, sorting, context) => {
        const neighbours = (0, native_js_1.childObjects)(holder, 'children').filter((child) => !isLeftOut(child, context));
        const own = sorting.filter((definition) => sortedDimension(definition) === part.id);
        const frames = new Map(own.map((definition) => plainEntries(definition, context, ['sortBy'])).map((frame) => [(0, validation_js_1.stableText)(frame), frame]));
        return {
            ...plainEntries(part, context, ['children', 'totalLineVisibility']),
            total: holder.totalLineVisibility,
            beside: neighbours.length > 1 ? neighbours.map((child) => (child === part ? '…' : plain(child, context))) : null,
            sorts: (0, losses_js_1.isNoted)(context.losses, part, 'sorts') ? LEFT_OUT : { by: plainSorts(own, context), definitions: [...frames.values()] },
        };
    };
    // Scripts apply the sort definitions of a dimension one after the other, so the last one comes first. After that,
    // sorting by the same again changes nothing.
    const plainSorts = (definitions, context) => {
        const sorts = [...definitions].reverse().flatMap((definition) => (0, native_js_1.childObjects)(definition, 'sortBy')).map((sort) => plain(sort, context));
        const subject = (sort) => (0, validation_js_1.stableText)((0, native_js_1.isNativeObject)(sort) ? { ...sort, comparator: null } : sort);
        return sorts.filter((sort, index) => sorts.findIndex((earlier) => subject(earlier) === subject(sort)) === index);
    };
    const plainMeasures = (definition, format, context) => {
        const { losses } = context;
        const formats = (0, measures_js_1.layoutItems)(format);
        const axes = (0, native_js_1.childList)(definition.legendDef, 'axes');
        const elements = (0, native_js_1.childObjects)(definition.styles, 'elements').filter((element) => !(0, losses_js_1.isNoted)(losses, element));
        const styleFor = (element, id) => {
            const selectors = (0, native_js_1.childObjects)(element, 'measureValueSelectors').filter((selector) => selectedMeasures(selector).includes(id));
            return selectors.length === 0 ? [] : [plain({ ...element, measureValueSelectors: selectors.map((selector) => ({ ...selector, measureSelector: null })) }, context)];
        };
        return Object.fromEntries((0, axis_tabs_js_1.measuresInOrder)(definition).flatMap((measure, index) => {
            const name = nameOf(measure.id, context);
            return name === LEFT_OUT ? [] : [[name, {
                        ...plainEntries(measure, context),
                        format: (0, losses_js_1.isNoted)(losses, measure, 'format') ? LEFT_OUT : plainFormat(formats[String(measure.id)], context),
                        styles: elements.flatMap((element) => styleFor(element, measure.id)),
                        axis: plain(axes[index], context),
                    }]];
        }));
    };
    const selectedMeasures = (selector) => (0, native_js_1.childObjects)((0, native_js_1.childObject)(selector, 'measureSelector'), 'measures').map(({ ref }) => ref);
    // The page also keeps a format that only repeats the preferences of the user.
    const plainFormat = (format, context) => (0, native_js_1.childObject)(format, 'number', 'data')?.preference === 'user' ? null : plain(format, context);
    const plainColumns = (columns, context) => {
        const kept = columns.filter((column) => !(0, losses_js_1.isNoted)(context.losses, column));
        const rankOf = (column) => (0, native_js_1.numberOf)((0, native_js_1.childObject)(column, 'sorting')?.order) ?? 0;
        const sorted = kept.filter(({ sorting }) => sorting).sort((one, other) => rankOf(one) - rankOf(other));
        return kept.map((column) => ({
            ...plainEntries(column, context, ['targetFieldContext', 'fieldStateName', 'sorting', 'criterion']),
            shown: (0, losses_js_1.isNoted)(context.losses, column, 'shown') ? LEFT_OUT : plain({ state: column.fieldStateName, context: column.targetFieldContext }, context),
            // The language is the one of whoever sorted the column.
            sorting: column.sorting ? { ...plainEntries((0, native_js_1.childObject)(column.sorting) ?? {}, context, ['localeId']), order: sorted.indexOf(column) + 1 } : null,
            filter: (0, losses_js_1.isNoted)(context.losses, column, 'filter') ? LEFT_OUT : plainTableFilter((0, native_js_1.childObject)(column.criterion), context),
        }));
    };
    // Without what the page keeps to show a filter in its dialogs.
    const plainTableFilter = (criterion, context) => {
        if (!criterion)
            return null;
        const { operator, children, field } = criterion;
        if (criterion._T_ !== 'filter') {
            const conditions = (0, native_js_1.childObjects)({ children }, 'children').map((child) => plainTableFilter(child, context));
            return conditions.length === 1 ? conditions[0] : { operator, conditions };
        }
        const code = String((0, native_js_1.childObject)(operator)?.code);
        const values = (0, native_js_1.childObjects)(criterion, 'expressions').map(({ value }) => ((0, native_js_1.isNativeObject)(value) ? plainEntries(value, context, ['type', 'label']) : plain(value, context)));
        const isOnlyBlank = (0, conditions_js_1.isListOperator)(code) && values.length > 0 && values.every(isNothing);
        const subject = (0, native_js_1.childObject)(field, 'formula') ?? (0, native_js_1.childObject)(field);
        return {
            ...plainEntries(criterion, context, ['operator', 'expressions', 'field', 'meta']),
            operator: isOnlyBlank ? code.replace('ANY_OF', 'EMPTY') : code,
            values: (0, conditions_js_1.isListOperator)(code) ? inFixedOrder(values) : values,
            field: subject?.uniqueId,
        };
    };
    const plain = (value, context) => {
        if (Array.isArray(value))
            return value.filter((item) => !isLeftOut(item, context)).map((item) => plain(item, context));
        if (typeof value === 'string' && String(Number(value)) === value)
            return Number(value);
        if (!(0, native_js_1.isNativeObject)(value))
            return value ?? null;
        const text = (0, xml_js_1.translatedText)(value, context.translations);
        if (text !== undefined)
            return text;
        if (value.ref !== undefined)
            return nameOf(value.ref, context);
        return value.function === undefined ? plainNode(value, context) : plainCall(value, context);
    };
    const plainEntries = (value, context, except = []) => {
        const entries = Object.entries(value).filter(([key]) => !except.includes(key) && !(key === 'id' && isPart(value)));
        const plainEntry = ([key, entry]) => [key, (0, losses_js_1.isNoted)(context.losses, value, key) ? LEFT_OUT : plain(entry, context)];
        return Object.fromEntries(entries.map(plainEntry).filter(([, entry]) => !isNothing(entry)));
    };
    const plainNode = (value, context) => {
        switch (value._T_) {
            case 'ValueAspect':
                return plainEntries({ ...value, measureId: nameOf(value.measureId, context) }, context);
            case 'simpleRecordKey':
                // The page also keeps such a key without this node.
                return Object.keys(value).every((key) => key === '_T_' || key === 'value') ? plain(value.value, context) : plainEntries(value, context);
            case 'dataMeasure':
            case 'calculatedMeasure':
                // A copy inside of a formula, where its label does not show.
                return plainEntries(value, context, ['label']);
            default:
                return plainEntries(value.image === undefined ? value : { ...value, image: String(value.image).toUpperCase() }, context);
        }
    };
    const plainCall = (value, context) => {
        const args = (0, native_js_1.childObject)(value, 'args') ?? {};
        switch (value.function) {
            case 'field': {
                const { dataSourceId, fieldId, type: _type, ...others } = args;
                const name = `{${String(dataSourceId)}.${String(fieldId)}}`;
                return isNothing(others) ? name : { [name]: plainEntries(others, context) };
            }
            case 'and':
            case 'or':
                return plainGroup(value, value.function, context);
            case 'anyOf':
                if ((0, native_js_1.childList)(args, 'set').includes(null))
                    return plainGroup(value, 'or', context);
                return { ...plainEntries(value, context), args: { ...plainEntries(args, context), set: inFixedOrder((0, native_js_1.childList)(args, 'set').map((item) => plain(item, context))) } };
            case 'isNull': {
                // A part of a date is empty when the date is.
                const subject = (0, native_js_1.childObject)(args, 'a');
                return { ...plainEntries(value, context), args: { a: plain(subject?.function === 'dateTimeProperty' ? (0, native_js_1.childObject)(subject, 'args')?.dateTime : args.a, context) } };
            }
            default:
                return plainEntries(value, context);
        }
    };
    // NetSuite repeats some conditions, and puts groups into groups of the same kind.
    const plainGroup = (value, kind, context) => {
        const conditions = new Map(conditionsIn(value, kind).map((condition) => plain(condition, context)).map((condition) => [(0, validation_js_1.stableText)(condition), condition]));
        return conditions.size === 1 ? [...conditions.values()][0] : { [kind]: inFixedOrder([...conditions.values()]) };
    };
    const conditionsIn = (value, kind) => {
        if (value.function === kind)
            return (0, native_js_1.childObjects)(value.args, 'expressions').flatMap((condition) => conditionsIn(condition, kind));
        const args = (0, native_js_1.childObject)(value, 'args');
        const set = (0, native_js_1.childList)(args, 'set');
        if (kind === 'and' || !set.includes(null))
            return [value];
        // The page can also have the blank among the values of a list.
        const expression = (0, native_js_1.childObject)(args, 'expression');
        const isBlank = (0, native_js_1.call)('isNull', { a: (0, native_js_1.childObject)(expression, 'args')?.record ?? expression });
        const given = set.filter((item) => item !== null);
        return given.length === 0 ? [isBlank] : [{ ...value, args: { ...args, set: given } }, isBlank];
    };
    // ============ Names for what has an id ============
    const partNames = (definition, context) => {
        const names = new Map();
        const nameFor = (value) => {
            const text = plain(value, context);
            return typeof text === 'string' ? text : (0, validation_js_1.stableText)(text);
        };
        const [rows, columns] = [definition.rowAxis ?? definition.categoryDef, definition.columnAxis ?? definition.legendDef].map((axis) => (0, native_js_1.childObject)(axis, 'dimensionTree') ?? {});
        names.set(rows.id, 'all rows');
        names.set(columns.id, 'all columns');
        [...levelsIn(rows), ...levelsIn(columns)].forEach(({ part }) => {
            const items = (0, native_js_1.childObjects)(part, 'items');
            const itemNames = items.map((item) => ((0, losses_js_1.isNoted)(context.losses, part) ? LEFT_OUT : nameFor(item.expression)));
            items.forEach((item, index) => names.set(item.id, itemNames[index]));
            names.set(part.id, (0, losses_js_1.isNoted)(context.losses, part) ? LEFT_OUT : itemNames.join(' + '));
        });
        const measures = (0, native_js_1.childObjects)(definition, 'measures');
        const labels = measures.map(({ label }) => nameFor(label));
        measures.forEach((measure, index) => {
            const isUnclear = labels[index] === 'null' || labels.indexOf(labels[index]) !== labels.lastIndexOf(labels[index]);
            const name = isUnclear ? `${labels[index]} ${nameFor({ ...measure, label: null })}` : labels[index];
            names.set(measure.id, (0, losses_js_1.isNoted)(context.losses, measure) ? LEFT_OUT : name);
        });
        return names;
    };
    const nameOf = (id, { names }) => names.get(id) ?? `(unknown part ${(0, validation_js_1.stableText)(id)})`;
    const isDimension = (child) => child._T_ === 'dataDimension';
    const sortedDimension = (definition) => {
        const selectors = (0, native_js_1.childObjects)((0, native_js_1.childObject)(definition, 'sortedNodes'), 'selectors');
        return (0, native_js_1.childObject)(selectors[selectors.length - 1] ?? null, 'dimension')?.ref;
    };
    // Entries of a list that are noted, or refer to a part that is.
    const isLeftOut = (item, { losses, names }) => (0, native_js_1.isNativeObject)(item) && ((0, losses_js_1.isNoted)(losses, item) || names.get(item.ref ?? item.measureId) === LEFT_OUT);
    // What has an id only to be told apart. Others, such as a currency, are known by theirs.
    const isPart = ({ _T_: type, expression, expressions }) => expression !== undefined || expressions !== undefined || PARTS.includes(String(type));
    const inFixedOrder = (values) => [...values].sort((one, other) => ((0, validation_js_1.stableText)(one) < (0, validation_js_1.stableText)(other) ? -1 : 1));
    const LEFT_OUT = '(left out)';
    const LONGEST_SHOWN = 300;
    const PARTS = ['section', 'dataDimension', 'dataMeasure', 'calculatedMeasure', 'staticReportValueStyle', 'cellConditionalFormat', 'conditionalFormatRule'];
});
