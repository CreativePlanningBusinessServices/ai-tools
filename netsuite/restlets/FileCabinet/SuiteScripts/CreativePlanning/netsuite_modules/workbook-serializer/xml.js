/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Reads and writes the XML that SDF uses for workbooks, datasets and translation
 *   collections. The definition inside is the native tree in a simple encoding: one element per key,
 *   _ITEM_ per array entry, and a type attribute where the text alone would be ambiguous. Pivot, chart
 *   and link definitions are stored inside it as escaped XML text.
 */
define(["require", "exports", "./validation.js", "./native.js"], function (require, exports, validation_js_1, native_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.missingCollections = exports.unreadCollections = exports.keepTexts = exports.keepText = exports.translatedText = exports.decodeRoot = exports.encodeRoot = exports.readTranslations = exports.isDatasetXml = exports.readDatasetXml = exports.readWorkbookXml = exports.datasetXml = exports.workbookXml = void 0;
    const workbookXml = (workbook, scriptId) => {
        const stored = {
            Workbook: workbook.Workbook,
            pivots: workbook.pivots.map((tab) => withEncodedText(tab, 'definition')),
            charts: workbook.charts.map((tab) => withEncodedText(tab, 'definition')),
            dataViews: workbook.dataViews,
            datasetLinks: workbook.datasetLinks.map((link) => withEncodedText(link, 'mapping')),
        };
        const tabs = [...workbook.pivots, ...workbook.charts, ...workbook.dataViews];
        return [
            `<workbook scriptid="${scriptId}">`,
            nameLine(workbook.Workbook.name),
            ...dependencyLines([...tabs.flatMap((tab) => (0, native_js_1.childList)(tab, 'datasets').map(String)), ...translationKeys([workbook.Workbook, ...tabs])]),
            `  <definition><![CDATA[${(0, exports.encodeRoot)(stored)}]]></definition>`,
            ...tabLines('pivots', 'pivot', workbook.pivots),
            ...tabLines('charts', 'chart', workbook.charts),
            ...tabLines('tables', 'table', workbook.dataViews),
            '</workbook>',
            '',
        ].join('\n');
    };
    exports.workbookXml = workbookXml;
    const datasetXml = (dataset, scriptId) => [
        `<dataset scriptid="${scriptId}">`,
        nameLine(dataset.name),
        ...dependencyLines(translationKeys(dataset)),
        `  <definition><![CDATA[${(0, exports.encodeRoot)(dataset)}]]></definition>`,
        '</dataset>',
        '',
    ].join('\n');
    exports.datasetXml = datasetXml;
    const readWorkbookXml = (xml) => {
        const { scriptId, native } = readStoredObject(xml, 'workbook');
        if (!(0, native_js_1.isNativeObject)(native.Workbook))
            throw new validation_js_1.ValidationError(`${scriptId} has no Workbook node in its definition`);
        return {
            scriptId,
            native: {
                Workbook: native.Workbook,
                pivots: (0, native_js_1.childObjects)(native, 'pivots').map((tab) => withDecodedText(tab, 'definition')),
                charts: (0, native_js_1.childObjects)(native, 'charts').map((tab) => withDecodedText(tab, 'definition')),
                dataViews: (0, native_js_1.childObjects)(native, 'dataViews'),
                datasetLinks: (0, native_js_1.childObjects)(native, 'datasetLinks').map((link) => withDecodedText(link, 'mapping')),
            },
        };
    };
    exports.readWorkbookXml = readWorkbookXml;
    const readDatasetXml = (xml) => readStoredObject(xml, 'dataset');
    exports.readDatasetXml = readDatasetXml;
    const isDatasetXml = (xml) => parseXml(xml).name === 'dataset';
    exports.isDatasetXml = isDatasetXml;
    const readTranslations = (documents) => {
        const translations = {};
        documents.forEach((document) => {
            const collection = parseXml(document);
            const collectionId = collection.attributes.scriptid;
            const strings = collection.children.find((child) => child.name === 'strings');
            (strings ? strings.children : []).forEach((entry) => {
                const text = entry.children.find((child) => child.name === 'defaulttranslation');
                if (collectionId && entry.attributes.scriptid && text)
                    translations[`${collectionId}.${entry.attributes.scriptid}`] = text.text;
            });
        });
        return translations;
    };
    exports.readTranslations = readTranslations;
    const encodeRoot = (value) => `<root>${encodeEntries(value)}</root>`;
    exports.encodeRoot = encodeRoot;
    const decodeRoot = (xml) => {
        const decoded = decodeElement(parseXml(xml));
        return (0, native_js_1.isNativeObject)(decoded) ? decoded : {};
    };
    exports.decodeRoot = decodeRoot;
    const readStoredObject = (xml, elementName) => {
        const document = parseXml(xml);
        if (document.name !== elementName)
            throw new validation_js_1.ValidationError(`expected <${elementName}> XML, got <${document.name}>`);
        const definition = document.children.find((child) => child.name === 'definition');
        if (!definition || !document.attributes.scriptid)
            throw new validation_js_1.ValidationError(`the ${elementName} XML has no scriptid or no <definition>`);
        return { scriptId: document.attributes.scriptid, native: (0, exports.decodeRoot)(definition.text) };
    };
    const withEncodedText = (holder, key) => {
        const inner = holder[key];
        return { ...holder, [key]: (0, native_js_1.isNativeObject)(inner) ? (0, exports.encodeRoot)(inner) : inner };
    };
    const withDecodedText = (holder, key) => {
        const inner = holder[key];
        return { ...holder, [key]: typeof inner === 'string' ? (0, exports.decodeRoot)(inner) : inner };
    };
    const nameLine = (name) => {
        const key = translationKey(name);
        return key ? `  <name translate="T">[scriptid=${key}]</name>` : `  <name>${escapeText(String(name ?? ''))}</name>`;
    };
    const dependencyLines = (scriptIds) => scriptIds.length === 0
        ? []
        : ['  <dependencies>', ...[...new Set(scriptIds)].map((id) => `    <dependency>[scriptid=${id}]</dependency>`), '  </dependencies>'];
    const tabLines = (listName, itemName, tabs) => tabs.length === 0
        ? []
        : [`  <${listName}>`, ...tabs.map((tab) => `    <${itemName} scriptid="${String(tab.scriptId)}">\n    </${itemName}>`), `  </${listName}>`];
    const encodeEntries = (value) => Object.keys(value)
        .filter((key) => value[key] !== undefined)
        .map((key) => encodeValue(key, value[key]))
        .join('');
    const encodeValue = (key, value) => {
        if (value === null)
            return `<${key} type="null"/>`;
        if (typeof value === 'boolean')
            return `<${key} type="boolean">${value}</${key}>`;
        if (Array.isArray(value))
            return `<${key} type="array">${value.map((item) => encodeValue('_ITEM_', item)).join('')}</${key}>`;
        if (typeof value === 'object')
            return `<${key}>${encodeEntries(value)}</${key}>`;
        const kind = typeof value === 'string' && READS_AS_ANOTHER_TYPE.test(value) ? ' type="string"' : '';
        return `<${key}${kind}>${escapeText(String(value))}</${key}>`;
    };
    const decodeElement = (element) => {
        switch (element.attributes.type) {
            case 'null':
                return null;
            case 'boolean':
                return element.text.trim() === 'true';
            case 'array':
                return element.children.map(decodeElement);
            case 'string':
                return element.text;
        }
        if (element.children.length > 0) {
            return Object.fromEntries(element.children.map((child) => [child.name, decodeElement(child)]));
        }
        // The blank in a list of numbers comes without its type. A text that says "null" has one.
        if (element.text === 'null')
            return null;
        return NUMBER.test(element.text) ? Number(element.text) : element.text;
    };
    // N/xml's DOM is slow on the thousands of nodes a workbook has, and NetSuite writes only elements,
    // attributes, text, CDATA and comments, so a small reader is enough.
    const parseXml = (xml) => {
        const documentHolder = { name: '', attributes: {}, children: [], text: '' };
        const open = [documentHolder];
        let position = 0;
        for (const token of xml.matchAll(XML_TOKEN)) {
            if (token.index !== position)
                throw notXml(xml, position);
            position += token[0].length;
            const current = open[open.length - 1];
            const [, cdata, closing, name, attributes, selfClosing, text] = token;
            if (cdata !== undefined)
                current.text += cdata;
            else if (text !== undefined)
                current.text += unescapeText(text);
            else if (closing) {
                if (open.length === 1 || current.name !== name)
                    throw notXml(xml, token.index);
                open.pop();
            }
            else if (name) {
                const element = { name, attributes: readAttributes(attributes), children: [], text: '' };
                current.children.push(element);
                if (!selfClosing)
                    open.push(element);
            }
        }
        if (position !== xml.length || open.length !== 1 || documentHolder.children.length !== 1)
            throw notXml(xml, position);
        return documentHolder.children[0];
    };
    const notXml = (xml, position) => new validation_js_1.ValidationError(`not well-formed XML near ${JSON.stringify(xml.slice(position, position + 60))}`);
    const readAttributes = (text) => {
        const attributes = {};
        for (const [, name, doubleQuoted, singleQuoted] of text.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
            attributes[name] = unescapeText(doubleQuoted ?? singleQuoted ?? '');
        }
        return attributes;
    };
    const escapeText = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const unescapeText = (text) => text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_whole, entity) => {
        if (entity[0] !== '#')
            return NAMED_ENTITIES[entity.toLowerCase()];
        return String.fromCodePoint(entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
    });
    const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
    const NUMBER = /^-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?$/;
    const READS_AS_ANOTHER_TYPE = /^(?:[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|true|false|null)$/;
    const XML_TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/)?([A-Za-z_][\w.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/)?>|([^<]+)/g;
    const translatedText = (value, translations) => {
        if (typeof value === 'string' || typeof value === 'number')
            return String(value);
        const key = translationKey(value);
        return key && (translations[key] ?? `[${key}]`);
    };
    exports.translatedText = translatedText;
    // Keeps the stored text, and with it any translations, as long as it still says the same.
    const keepText = (text, stored, translations) => stored !== undefined && (0, exports.translatedText)(stored, translations) === text ? stored : text ?? null;
    exports.keepText = keepText;
    // The same for all texts of a tab that is written anew, each in the place where it was.
    const keepTexts = (written, stored, translations) => {
        const kept = new Map();
        const placeOf = (key, text) => `${key} ${(0, exports.translatedText)(text, translations)}`;
        const collect = (value) => {
            if (Array.isArray(value))
                value.forEach(collect);
            if (!(0, native_js_1.isNativeObject)(value))
                return;
            Object.entries(value).forEach(([key, child]) => {
                if (child === undefined || translationKey(child) === undefined)
                    collect(child);
                else
                    kept.set(placeOf(key, child), [...(kept.get(placeOf(key, child)) ?? []), child]);
            });
        };
        const restore = (value) => Object.fromEntries(Object.entries(value).map(([key, child]) => [key, restored(key, child)]));
        const restored = (key, value) => {
            if (typeof value === 'string')
                return kept.get(placeOf(key, value))?.shift() ?? value;
            if (Array.isArray(value))
                return value.map((item) => restored(key, item) ?? null);
            return (0, native_js_1.isNativeObject)(value) ? restore(value) : value;
        };
        collect(stored);
        return restore(written);
    };
    exports.keepTexts = keepTexts;
    // The collections of texts that a reader without them wrote down by their key.
    const unreadCollections = (value) => {
        if (typeof value === 'string')
            return validation_js_1.UNREAD_TEXT.exec(value)?.slice(1) ?? [];
        const children = Array.isArray(value) ? value : (0, native_js_1.isNativeObject)(value) ? Object.values(value) : [];
        return [...new Set(children.flatMap(exports.unreadCollections))];
    };
    exports.unreadCollections = unreadCollections;
    // The translation collections that hold a text of this object and were not sent along.
    const missingCollections = (value, translations) => [...new Set(translationKeys(value).filter((key) => translations[key] === undefined).map((key) => key.split('.')[0]))];
    exports.missingCollections = missingCollections;
    // Workbooks made by a plug-in also have keys that are no text of a collection; an SDF project cannot hold those.
    const translationKeys = (value) => {
        const key = translationKey(value);
        if (key)
            return key.startsWith('custcollection') ? [key] : [];
        if (Array.isArray(value))
            return value.flatMap(translationKeys);
        return (0, native_js_1.isNativeObject)(value) ? Object.values(value).flatMap(translationKeys) : [];
    };
    // A text saved in the UI is {translationScriptId} in most places and a call of "translate" inside pivots and charts.
    const translationKey = (value) => {
        if (!(0, native_js_1.isNativeObject)(value))
            return undefined;
        const key = value.function === 'translate' && (0, native_js_1.isNativeObject)(value.args) ? value.args.translationId : value.translationScriptId;
        return typeof key === 'string' ? key : undefined;
    };
});
