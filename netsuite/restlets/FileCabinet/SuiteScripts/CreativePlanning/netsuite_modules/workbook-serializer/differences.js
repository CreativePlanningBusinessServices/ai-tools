/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Compares the definition that was deployed with what NetSuite holds afterwards. SDF reports
 *   success even when it has ignored what is wrong with a dataset, so only this shows that a deploy worked.
 */
define(["require", "exports", "./conditions.js", "./validation.js"], function (require, exports, conditions_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.differences = void 0;
    const differences = (sent, held) => compare(comparable(sent), comparable(held), '');
    exports.differences = differences;
    const compare = (sent, held, place) => {
        if ((0, validation_js_1.stableText)(sent) === (0, validation_js_1.stableText)(held))
            return [];
        if (Array.isArray(sent) && Array.isArray(held) && sent.length === held.length)
            return sent.flatMap((item, index) => compare(item, held[index], `${place}[${index}]`));
        if ((0, validation_js_1.isObject)(sent) && (0, validation_js_1.isObject)(held)) {
            return [...new Set([...Object.keys(sent), ...Object.keys(held)])].flatMap((key) => compare(sent[key], held[key], place ? `${place}.${key}` : key));
        }
        return [`${place}: sent ${shown(sent)}, NetSuite has ${shown(held)}`];
    };
    // NetSuite gives a new link an id of its own, so here a link goes by what it links.
    const comparable = (definition) => {
        const links = objectsIn(definition.links);
        const textOf = (link) => {
            const datasets = Array.isArray(link.datasets) ? link.datasets : [];
            const pairs = (Array.isArray(link.on) ? link.on : []).map((pair) => datasets.map((id, side) => `${String(id)}.${String(Array.isArray(pair) ? pair[side] : pair)}`).sort().join(' = '));
            return pairs.sort().join(', ');
        };
        const nameOf = (id) => {
            const link = links.find((candidate) => candidate.id === id);
            return link ? textOf(link) : id;
        };
        return {
            ...withSortedSets(definition),
            ...(links.length > 0 ? { links: links.map(textOf).sort() } : {}),
            ...(definition.tabs === undefined ? {} : { tabs: objectsIn(definition.tabs).map((tab) => ({ ...withSortedSets(tab), ...(tab.link === undefined ? {} : { link: nameOf(tab.link) }) })) }),
        };
    };
    // NetSuite keeps the values of a list in an order of its own.
    const withSortedSets = (value) => {
        const isList = conditions_js_1.LIST_OPERATORS.some((operator) => operator === value.operator) || String(value.operator).startsWith('MN_');
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
            const inner = sortedIn(entry);
            return [key, key === 'values' && isList && Array.isArray(inner) ? [...inner].sort((one, other) => ((0, validation_js_1.stableText)(one) < (0, validation_js_1.stableText)(other) ? -1 : 1)) : inner];
        }));
    };
    const sortedIn = (value) => {
        if (Array.isArray(value))
            return value.map(sortedIn);
        return (0, validation_js_1.isObject)(value) ? withSortedSets(value) : value;
    };
    const objectsIn = (value) => (Array.isArray(value) ? value.filter(validation_js_1.isObject) : []);
    const shown = (value) => {
        const text = value === undefined ? 'nothing' : (0, validation_js_1.stableText)(value);
        return text.length > LONGEST_SHOWN ? `${text.slice(0, LONGEST_SHOWN)}…` : text;
    };
    const LONGEST_SHOWN = 300;
});
