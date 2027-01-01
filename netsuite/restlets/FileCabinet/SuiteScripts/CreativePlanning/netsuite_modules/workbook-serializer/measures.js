/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Measures of pivots and charts to and from the stored form: aggregations, formulas over
 *   other measures, number formats and conditional formats.
 */
define(["require", "exports", "./column-use.js", "./losses.js", "./native.js", "./script-ids.js", "./tab-filters.js", "./validation.js", "./workbook-definition.js"], function (require, exports, column_use_js_1, losses_js_1, native_js_1, script_ids_js_1, tab_filters_js_1, validation_js_1, workbook_definition_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.ICON_COLOR_CODES = exports.formatParts = exports.layoutItems = exports.readRuleStyle = exports.measureKind = exports.readMeasures = exports.ruleStyle = exports.conditionalStyles = exports.numberFormats = exports.writeMeasures = void 0;
    // Hidden measures only exist inside the formulas that use them, so they are not in the result.
    const writeMeasures = (measures, datasets, isChart, newId, where) => measures.flatMap((measure, index) => {
        const place = `${where}.measures[${index}]`;
        const written = { measure, id: newId(), kind: measure.formula === undefined ? (0, exports.measureKind)(measure, datasets, isChart, place) : null };
        const label = measure.label === undefined ? {} : { label: measure.label };
        const stored = measure.formula === undefined
            ? simpleMeasure(measure, written.id, label, datasets, place)
            : (0, native_js_1.node)('calculatedMeasure', { id: written.id, ...label, expression: formulaExpression(measure, measures, datasets, newId, place) });
        return measure.hidden ? [] : [{ ...written, stored }];
    });
    exports.writeMeasures = writeMeasures;
    const numberFormats = (written) => Object.fromEntries(written.flatMap(({ measure, id }) => (measure.format ? [[String(id), { number: { data: storedFormat(measure.format) } }]] : [])));
    exports.numberFormats = numberFormats;
    const conditionalStyles = (written, rowNodes, columnNodes, where) => {
        const elements = written.flatMap(({ measure, id }) => (measure.conditionalFormat ? [measureStyle(id, measure.conditionalFormat, rowNodes, columnNodes, `${where}: measure ${measure.id}`)] : []));
        return elements.length > 0 ? (0, native_js_1.node)('reportStyles', { elements }) : null;
    };
    exports.conditionalStyles = conditionalStyles;
    const ruleStyle = (rule) => (0, validation_js_1.compact)({
        backgroundColor: rule.background && rgbColor(rule.background),
        icon: rule.icon && { image: rule.icon.image, color: rgbColor(exports.ICON_COLOR_CODES[rule.icon.color]) },
    });
    exports.ruleStyle = ruleStyle;
    const readMeasures = (stored, { format, styles, axisTitles }, datasets, labelOf, losses) => {
        const formats = (0, exports.layoutItems)(format);
        const names = new Map();
        const known = [];
        const register = (measure, key) => {
            known.push({ key, measure });
            return measure;
        };
        const uniqueName = (wanted) => {
            const base = wanted.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1') || 'measure';
            const taken = known.map(({ measure }) => measure.id);
            return taken.includes(base) ? uniqueSuffix(base, taken) : base;
        };
        const visible = stored.filter((item) => item._T_ !== 'calculatedMeasure').flatMap((item) => {
            const label = labelOf(item.label);
            const measure = (0, losses_js_1.noteLoss)(losses, `measure ${label ?? ''}`, () => readSimpleMeasure(item, datasets, (wanted) => uniqueName((0, script_ids_js_1.slug)(label ?? '') || wanted)), item);
            if (!measure)
                return [];
            names.set((0, native_js_1.numberOf)(item.id) ?? 0, measure.id);
            return [{ id: item.id, measure: register((0, validation_js_1.compact)({ ...measure, label }), measureKey(item)) }];
        });
        const formulas = stored.filter((item) => item._T_ === 'calculatedMeasure').flatMap((item) => {
            const label = labelOf(item.label);
            const formula = (0, losses_js_1.noteLoss)(losses, `calculated measure ${label ?? ''}`, () => formulaText(item.expression, (leaf) => {
                const match = known.find(({ key }) => key === measureKey(leaf));
                return (match?.measure ?? register({ ...readSimpleMeasure(leaf, datasets, uniqueName), hidden: true }, measureKey(leaf))).id;
            }), item);
            if (formula === undefined)
                return [];
            const measure = register((0, validation_js_1.compact)({ id: uniqueName((0, script_ids_js_1.slug)(label ?? '') || 'formula'), label, formula }), '');
            names.set((0, native_js_1.numberOf)(item.id) ?? 0, measure.id);
            return [{ id: item.id, measure }];
        });
        const withLooks = stored.flatMap((item, index) => {
            const measure = [...visible, ...formulas].find(({ id }) => id === item.id)?.measure;
            if (!measure)
                return [];
            const style = styleOf(styles, item.id);
            return [(0, validation_js_1.compact)({
                    ...measure,
                    format: (0, losses_js_1.noteLoss)(losses, `the number format of ${measure.id}`, () => readFormat(formats[String(item.id)]), item, 'format'),
                    conditionalFormat: style && (0, losses_js_1.noteLoss)(losses, `the conditional format of ${measure.id}`, () => readMeasureStyle(style), style),
                    axisTitle: axisTitles[index],
                })];
        });
        return {
            measures: [...withLooks, ...known.filter(({ measure }) => measure.hidden).map(({ measure }) => measure)],
            idOf: (reference) => {
                const name = names.get((0, native_js_1.numberOf)((0, native_js_1.childObject)(reference)?.ref) ?? 0);
                if (name === undefined)
                    throw new losses_js_1.NotCovered('it refers to a measure that could not be read');
                return name;
            },
        };
    };
    exports.readMeasures = readMeasures;
    const simpleMeasure = (measure, id, label, datasets, where) => {
        const column = (0, column_use_js_1.tabColumn)(datasets, measure.column ?? '', where);
        const expression = (0, column_use_js_1.amountExpression)(measure, column, where);
        if (measure.aggregation === 'countDistinct')
            return { id, ...label, aggregation: 'countDistinct', expressions: [expression] };
        return (0, native_js_1.node)('dataMeasure', { id, ...label, aggregation: STORED_AGGREGATIONS[measure.aggregation ?? 'count'], expression });
    };
    const measureKind = (measure, datasets, isChart, where) => {
        const column = (0, column_use_js_1.tabColumn)(datasets, measure.column ?? '', where);
        const aggregation = measure.aggregation ?? 'count';
        const isMixed = Boolean(column.stored.consolidable) && !measure.consolidate && !measure.convertTo;
        const offered = aggregationsFor(column, isMixed, isChart);
        if (!offered.includes(aggregation)) {
            throw new validation_js_1.ValidationError(`${where}: NetSuite's editor has no ${aggregation} for ${column.alias}, a ${column.kind} column; use ${offered.join(', ')}${isMixed ? ', or add "consolidate": true for the others' : ''}`);
        }
        return COUNTS.includes(aggregation) ? 'count' : column.kind;
    };
    exports.measureKind = measureKind;
    const aggregationsFor = ({ kind }, isMixed, isChart) => {
        switch (kind) {
            case 'integer':
            case 'decimal':
            case 'percent':
            case 'duration':
                return ['sum', 'average', 'median', 'min', 'max', ...COUNTS];
            case 'currency':
                return isMixed ? ['sum'] : ['sum', 'average', 'min', 'max', ...COUNTS];
            case 'text':
            case 'multiSelect':
            case 'boolean':
            case 'date':
            case 'datetime':
                return isChart ? COUNTS : ['min', 'max', ...COUNTS];
            default:
                return COUNTS;
        }
    };
    // "{amount} / ({hours} - {travel})": measures in braces, + - * / and parentheses. The editor has no constants here.
    const formulaExpression = (measure, measures, datasets, newId, where, trail = []) => {
        const formula = measure.formula ?? '';
        const tokens = formula.match(/\{[^{}]*\}|[-+*/()]|[^\s{}()*/+-]+|[{}]/g) ?? [];
        let position = 0;
        const fail = (problem) => {
            throw new validation_js_1.ValidationError(`${where}.formula ${JSON.stringify(formula)}: ${problem}`);
        };
        const operand = () => {
            const token = tokens[position++];
            if (token === '(') {
                const inner = sum();
                if (tokens[position++] !== ')')
                    fail('a parenthesis is not closed');
                return inner;
            }
            const id = /^\{(.*)\}$/.exec(token ?? '')?.[1].trim();
            if (id === undefined)
                return fail(token === undefined ? 'it ends too early' : `${JSON.stringify(token)} is not a measure in braces; numbers and functions belong in a formula column of the dataset`);
            const used = measures.find((candidate) => candidate.id === id) ?? fail(`there is no measure {${id}} (there are: ${measures.map((candidate) => candidate.id).join(', ')})`);
            if (trail.includes(id) || used.id === measure.id)
                fail(`{${id}} ends up using itself`);
            if (used.formula !== undefined)
                return formulaExpression(used, measures, datasets, newId, where, [...trail, measure.id]);
            // The editor wants its own copy of each measure, with an id of its own and without a label.
            return (0, native_js_1.call)('measureValue', { measure: simpleMeasure(used, newId(), {}, datasets, where) });
        };
        const product = () => {
            let left = operand();
            while (tokens[position] === '*' || tokens[position] === '/')
                left = (0, native_js_1.call)(tokens[position++] === '*' ? 'multiply' : 'divide', { a: left, b: operand() });
            return left;
        };
        const sum = () => {
            let left = product();
            while (tokens[position] === '+' || tokens[position] === '-')
                left = (0, native_js_1.call)(tokens[position++] === '+' ? 'plus' : 'minus', { a: left, b: product() });
            return left;
        };
        const expression = sum();
        if (position < tokens.length)
            fail(`${JSON.stringify(tokens[position])} is not expected there`);
        return expression;
    };
    const formulaText = (expression, nameOf) => formulaPart(expression, nameOf).text;
    // Parentheses go where leaving them out would change the order of the calculation.
    const formulaPart = (expression, nameOf) => {
        const args = (0, native_js_1.childObject)(expression, 'args');
        const name = (0, native_js_1.isNativeObject)(expression) ? String(expression.function) : '';
        if (!args)
            throw new losses_js_1.NotCovered('its expression is missing');
        if (name === 'measureValue') {
            const measure = (0, native_js_1.childObject)(args, 'measure');
            if (!measure || measure.ref !== undefined)
                throw new losses_js_1.NotCovered('it refers to a measure outside the formula');
            return { text: `{${nameOf(measure)}}`, rank: 3 };
        }
        const symbol = FORMULA_SYMBOLS[name];
        if (!symbol)
            throw new losses_js_1.NotCovered(`it uses ${name}, which this format does not cover`);
        const rank = symbol === '+' || symbol === '-' ? 1 : 2;
        const left = formulaPart(args.a, nameOf);
        const right = formulaPart(args.b, nameOf);
        return { text: `${left.rank < rank ? `(${left.text})` : left.text} ${symbol} ${right.rank <= rank ? `(${right.text})` : right.text}`, rank };
    };
    const readSimpleMeasure = (stored, datasets, uniqueName) => {
        const aggregation = Object.keys(STORED_AGGREGATIONS).find((name) => STORED_AGGREGATIONS[name] === stored.aggregation);
        if (!aggregation)
            throw new losses_js_1.NotCovered(`the aggregation ${String(stored.aggregation)}`);
        const [expression, ...others] = aggregation === 'countDistinct' ? (0, native_js_1.childList)(stored, 'expressions') : [stored.expression];
        if (others.length > 0)
            throw new losses_js_1.NotCovered('it counts combinations of several columns, and NetSuite\'s page only counts the first of them');
        const { column, consolidate, convertTo, ...rest } = (0, column_use_js_1.readUse)(expression, datasets);
        if (Object.keys(rest).length > 0)
            throw new losses_js_1.NotCovered('it takes a date part or hierarchy as a measure');
        const name = column.split('.').pop() ?? column;
        return (0, validation_js_1.compact)({ id: uniqueName(aggregation === 'countDistinct' ? `${name}_count` : name), column, aggregation, consolidate, convertTo });
    };
    // Two stored measures are the same when they differ in id and label only.
    const measureKey = ({ aggregation, expression, expressions }) => JSON.stringify([aggregation, sorted(expression ?? expressions)]);
    const sorted = (value) => {
        if (Array.isArray(value))
            return value.map(sorted);
        if (!(0, native_js_1.isNativeObject)(value))
            return value;
        return Object.keys(value).sort().map((key) => [key, sorted(value[key])]);
    };
    const uniqueSuffix = (base, taken) => {
        let number = 2;
        while (taken.includes(`${base}_${number}`))
            number += 1;
        return `${base}_${number}`;
    };
    const measureStyle = (id, format, rowNodes, columnNodes, where) => (0, native_js_1.node)('reportMeasureValueStyle', {
        measureValueSelectors: [
            (0, native_js_1.node)('reportMeasureValueSelector', {
                rowNodeSelector: format.totals ? (0, native_js_1.node)('descendantOrSelfNodesSelector') : rowNodes,
                columnNodeSelector: format.totals ? (0, native_js_1.node)('descendantOrSelfNodesSelector') : columnNodes,
                measureSelector: (0, native_js_1.node)('reportMeasureSelector', { measures: [(0, native_js_1.reference)(id)] }),
            }),
        ],
        definition: (0, native_js_1.node)('conditionalReportValueStyle', {
            rules: format.rules.map((rule, index) => ({
                condition: (0, tab_filters_js_1.numberCondition)(rule.operator, (0, native_js_1.call)('measureValue', { measure: (0, native_js_1.reference)(id) }), rule.values.map((value) => plainNumber(value, where)), where),
                style: (0, native_js_1.node)('staticReportValueStyle', { id: index + 1, definition: (0, exports.ruleStyle)(rule) }),
            })),
        }),
    });
    const plainNumber = (value, where) => {
        if (typeof value !== 'number')
            throw new validation_js_1.ValidationError(`${where}: a conditional format compares with numbers, got ${JSON.stringify(value)}`);
        return value;
    };
    const styleOf = (styles, id) => (0, native_js_1.childObjects)(styles, 'elements').find((element) => (0, native_js_1.childObjects)((0, native_js_1.childObject)(selectorOf(element), 'measureSelector'), 'measures').some((measure) => measure.ref === id));
    const readMeasureStyle = (style) => {
        const rules = (0, native_js_1.childObjects)((0, native_js_1.childObject)(style, 'definition'), 'rules').map((rule) => {
            const read = (0, native_js_1.isNativeObject)(rule.condition) ? (0, tab_filters_js_1.readNumberCondition)(rule.condition) : null;
            if (!read)
                throw new losses_js_1.NotCovered('one of its rules is not a plain comparison');
            return { ...read.condition, ...(0, exports.readRuleStyle)((0, native_js_1.childObject)(rule, 'style', 'definition')) };
        });
        return (0, validation_js_1.compact)({ rules, totals: (0, native_js_1.childObject)(selectorOf(style), 'rowNodeSelector')?._T_ === 'descendantOrSelfNodesSelector' || undefined });
    };
    const selectorOf = (style) => (0, native_js_1.childObjects)(style, 'measureValueSelectors')[0];
    const readRuleStyle = (style) => {
        const iconColor = (0, native_js_1.childObject)(style, 'icon', 'color');
        const image = workbook_definition_js_1.ICONS.find((candidate) => candidate === String((0, native_js_1.childObject)(style, 'icon')?.image).toUpperCase());
        const color = Object.keys(exports.ICON_COLOR_CODES).find((name) => iconColor && exports.ICON_COLOR_CODES[name] === hexColor(iconColor));
        const background = (0, native_js_1.childObject)(style, 'backgroundColor');
        if ((0, native_js_1.childObject)(style, 'icon') && (!image || !color))
            throw new losses_js_1.NotCovered('an icon the editor does not offer');
        if (!background && !image)
            throw new losses_js_1.NotCovered('a style other than a background or an icon');
        return (0, validation_js_1.compact)({ background: background ? hexColor(background) : undefined, icon: image && color ? { image, color } : undefined });
    };
    exports.readRuleStyle = readRuleStyle;
    const rgbColor = (hex) => {
        const code = parseInt(hex.slice(1), 16);
        return (0, native_js_1.node)('rgbColor', { red: Math.floor(code / 65536), green: Math.floor(code / 256) % 256, blue: code % 256 });
    };
    const hexColor = (color) => {
        if (color.red === undefined)
            throw new losses_js_1.NotCovered('a named colour');
        return `#${[color.red, color.green, color.blue].map((part) => ((0, native_js_1.numberOf)(part) ?? 0).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
    };
    const storedFormat = (format) => {
        const isCurrency = format.type === 'currency' || format.type === 'currencyHighPrecision';
        return (0, validation_js_1.compact)({
            preference: 'custom',
            formatType: FORMAT_TYPES[format.type],
            precision: format.decimals === undefined ? (format.type === 'integer' ? '0' : isCurrency ? 'DEFAULT' : '2') : String(format.decimals),
            negativeNumbers: NEGATIVE_CODES[format.negative ?? 'minus'],
            thousandsSeparator: (format.thousandsSeparator ?? 'comma').toUpperCase(),
            decimalSeparator: (format.decimalSeparator ?? 'period').toUpperCase(),
            unit: (format.unit ?? 'none').toUpperCase(),
            currencyPlacement: isCurrency ? SYMBOL_CODES[format.symbol ?? 'default'] : undefined,
            thousandsSeparatorCustomValue: '',
            decimalSeparatorCustomValue: '',
            prefix: format.prefix ?? '',
            suffix: format.suffix ?? '',
        });
    };
    const readFormat = (item) => {
        const data = (0, native_js_1.childObject)(item, 'number', 'data');
        if (!data || data.preference === 'user')
            return undefined;
        const type = workbook_definition_js_1.NUMBER_FORMATS.find((name) => FORMAT_TYPES[name] === data.formatType);
        if (!type)
            throw new losses_js_1.NotCovered(`the format type ${String(data.formatType)}`);
        if (data.thousandsSeparator === 'CUSTOM' || data.decimalSeparator === 'CUSTOM')
            throw new losses_js_1.NotCovered('a custom separator');
        const negative = workbook_definition_js_1.NEGATIVE_FORMATS.find((name) => NEGATIVE_CODES[name] === data.negativeNumbers);
        const symbol = workbook_definition_js_1.CURRENCY_SYMBOLS.find((name) => SYMBOL_CODES[name] === data.currencyPlacement);
        const decimals = Number(data.precision);
        return (0, validation_js_1.compact)({
            type,
            decimals: type === 'integer' || !Number.isInteger(decimals) ? undefined : decimals,
            negative: negative === 'minus' ? undefined : negative,
            unit: lowerCaseChoice(workbook_definition_js_1.UNITS, data.unit, 'none'),
            thousandsSeparator: lowerCaseChoice(workbook_definition_js_1.SEPARATORS, data.thousandsSeparator, 'comma'),
            decimalSeparator: lowerCaseChoice(['comma', 'period'], data.decimalSeparator, 'period'),
            symbol: symbol === 'default' ? undefined : symbol,
            prefix: (0, native_js_1.textOf)(data.prefix) || undefined,
            suffix: (0, native_js_1.textOf)(data.suffix) || undefined,
        });
    };
    const lowerCaseChoice = (choices, value, usual) => {
        const choice = choices.find((candidate) => candidate === String(value).toLowerCase());
        return choice === usual ? undefined : choice;
    };
    // Number formats sit in a JSON text next to the definition, by measure id.
    const layoutItems = (format) => (0, native_js_1.childObject)((0, exports.formatParts)(format), 'layoutItem') ?? {};
    exports.layoutItems = layoutItems;
    // How a tab looks is stored as JSON in a text.
    const formatParts = (format) => {
        if (typeof format !== 'string' || format === '')
            return {};
        const parsed = JSON.parse(format);
        return (0, native_js_1.isNativeObject)(parsed) ? parsed : {};
    };
    exports.formatParts = formatParts;
    const COUNTS = ['count', 'countDistinct'];
    const STORED_AGGREGATIONS = {
        sum: 'sum', average: 'avg', median: 'median', count: 'count', countDistinct: 'countDistinct', min: 'min', max: 'max',
    };
    const FORMULA_SYMBOLS = { plus: '+', minus: '-', multiply: '*', divide: '/' };
    const FORMAT_TYPES = {
        integer: 'INTEGER', decimal: 'FLOAT', percent: 'PERCENT', scientific: 'SCIENTIFIC', currency: 'CURRENCY', currencyHighPrecision: 'CURRENCY_HIGH_PRECISION',
    };
    const NEGATIVE_CODES = { minus: 'MINUS_SIGN', minusRed: 'MINUS_SIGN_HIGHLIGHTED', parentheses: 'PARENTHESES', parenthesesRed: 'PARENTHESES_HIGHLIGHTED' };
    const SYMBOL_CODES = { default: 'DEFAULT', before: 'BEFORE_NUMBER', after: 'AFTER_NUMBER', none: 'NONE' };
    exports.ICON_COLOR_CODES = { black: '#5F5F5F', green: '#63A67B', yellow: '#E6C317', red: '#A63232' };
});
