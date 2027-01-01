/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: A whole workbook to and from the form SDF stores. When an existing workbook is written,
 *   every tab whose definition did not change stays as it was stored (without what NetSuite repeated in it).
 */
define(["require", "exports", "./axis-tabs.js", "./column-use.js", "./dataset-info.js", "./losses.js", "./native.js", "./script-ids.js", "./tab-filters.js", "./table-tabs.js", "./unsaid-parts.js", "./validation.js", "./workbook-definition.js", "./xml.js"], function (require, exports, axis_tabs_js_1, column_use_js_1, dataset_info_js_1, losses_js_1, native_js_1, script_ids_js_1, tab_filters_js_1, table_tabs_js_1, unsaid_parts_js_1, validation_js_1, workbook_definition_js_1, xml_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.writeLink = exports.tabContent = exports.storedTabs = exports.readWorkbook = exports.writeWorkbook = void 0;
    const writeWorkbook = (wanted, current, datasetOf, options, where = 'workbook') => {
        const scriptId = current?.scriptId ?? wanted.id ?? (0, script_ids_js_1.newScriptId)('custworkbook', wanted.name);
        const owner = { workbookId: scriptId, workbookIds: options.workbookIds };
        const definition = current ? wanted : withOwnIds(wanted, owner);
        const translations = current?.translations ?? {};
        const oldLinks = current?.native.datasetLinks ?? [];
        const { datasetsBefore } = options;
        const datasetBefore = (id) => datasetsBefore.find((dataset) => dataset.id === id) ?? datasetOf(id);
        const isOutdated = (stored) => datasetsBefore.some((dataset) => (0, column_use_js_1.usesOtherColumns)(stored, dataset, datasetOf));
        const before = current ? (0, exports.storedTabs)(current.native).map((stored) => readTab(stored, oldLinks, datasetBefore, translations)) : [];
        const tabIds = newTabIds(definition.tabs, owner, before.map(({ stored }) => String(stored.scriptId)), where);
        const links = definition.links.map((link, index) => {
            const place = `${where}.links[${index}]`;
            const old = oldLinks.find((stored) => stored.scriptId === link.id);
            if (!old)
                (0, script_ids_js_1.checkOwnId)(link.id, 'custdslink', owner, place);
            return old && isSameLink(old, link, datasetBefore) && !isOutdated(old) ? old : { ...(0, exports.writeLink)(link, old ?? null, datasetOf, place), workbook: scriptId };
        });
        const tabs = definition.tabs.map((tab, order) => {
            const place = `${where}.tabs[${order}]`;
            const old = before.find(({ stored }) => stored.scriptId === tabIds[order]);
            const name = (0, xml_js_1.keepText)(tab.name, old?.stored.name, translations);
            const mustChange = old !== undefined && isOutdated(old.stored);
            if (old && !mustChange && (tab.type === 'stored' || isSameTab(old, tab)))
                return { ...old.stored, name, order };
            if (tab.type === 'stored') {
                throw new validation_js_1.ValidationError(old
                    ? `${place}: ${JSON.stringify(old.name)} can only stay as it is saved, and uses a column that is gone from its dataset or is another field now. Keep that column, or leave out the tab`
                    : `${place}: "stored" keeps a tab of build.current as it is, and that has no ${tab.id}`);
            }
            if (old)
                (0, losses_js_1.refuseLosses)(`changing the tab ${JSON.stringify(old.name)}${mustChange ? ', as a column it uses changes,' : ''}`, old.losses, options);
            // Its own name is no text of what it shows, where a "name" is something else.
            const shown = old && { ...old.stored, name: null };
            return { ...tabFrame(old?.stored, tabIds[order], scriptId), name, ...(0, xml_js_1.keepTexts)((0, exports.tabContent)(tab, definition.links, datasetOf, order, place), shown, translations) };
        });
        // The caller never saw a link that could not be read, so leaving it out does not mean it should go. Tabs on it stay as they were and need it.
        const isNeeded = (link) => tabs.some(({ datasetLink }) => datasetLink === link.scriptId);
        const isUnread = (link) => whenCovered(() => readLink(link, datasetBefore), () => undefined) === undefined;
        const leftOut = oldLinks.filter((old) => !links.some(({ scriptId: id }) => id === old.scriptId));
        const unread = leftOut.filter((link) => isNeeded(link) || (isUnread(link) && !options.acceptLosses));
        options.dropped.push(...leftOut.filter((link) => isUnread(link) && !unread.includes(link)).map((link) => `the link ${String(link.scriptId)}`));
        const pivots = tabs.filter((tab) => tab._T_ === 'pivot');
        const charts = tabs.filter((tab) => tab._T_ === 'chart');
        const dataViews = tabs.filter((tab) => tab._T_ === 'dataView');
        return { scriptId, translations, native: { Workbook: workbookNode(definition, current, options, { pivots, charts, dataViews }), pivots, charts, dataViews, datasetLinks: [...links, ...unread] } };
    };
    exports.writeWorkbook = writeWorkbook;
    const readWorkbook = ({ scriptId, native, translations }, datasetOf) => {
        const tabs = (0, exports.storedTabs)(native).map((stored) => readTab(stored, native.datasetLinks, datasetOf, translations));
        const losses = tabs.flatMap((tab) => tab.losses.map((loss) => `tab ${JSON.stringify(tab.name)}: ${loss}`));
        const links = native.datasetLinks.flatMap((link) => whenCovered(() => readLink(link, datasetOf), (reason) => losses.push(`link ${String(link.scriptId)}: ${reason}`)) ?? []);
        const definition = (0, validation_js_1.compact)({
            id: scriptId,
            name: (0, xml_js_1.translatedText)(native.Workbook.name, translations) ?? '',
            description: (0, xml_js_1.translatedText)(native.Workbook.description, translations) || undefined,
            sharedWithAll: (0, native_js_1.childObject)(native.Workbook, 'audience')?.isPublic === true || undefined,
            owner: (0, native_js_1.numberOf)(native.Workbook.ownerId),
            links,
            tabs: tabs.map(({ stored, name, definition: tab }) => tab ?? { type: 'stored', id: String(stored.scriptId), name }),
        });
        return { definition, losses };
    };
    exports.readWorkbook = readWorkbook;
    const storedTabs = (native) => [...native.dataViews, ...native.pivots, ...native.charts]
        .map(tab_filters_js_1.withoutRepeats)
        .filter(native_js_1.isNativeObject)
        .sort((one, other) => ((0, native_js_1.numberOf)(one.order) ?? 0) - ((0, native_js_1.numberOf)(other.order) ?? 0));
    exports.storedTabs = storedTabs;
    const readTab = (stored, links, datasetOf, translations) => {
        const losses = (0, losses_js_1.noLosses)();
        const name = (0, xml_js_1.translatedText)(stored.name, translations) ?? String(stored.scriptId);
        const labelOf = (label) => (0, xml_js_1.translatedText)(label, translations) || undefined;
        const datasetIds = (0, native_js_1.childList)(stored, 'datasets').map(String);
        const link = (0, native_js_1.textOf)(stored.datasetLink);
        const readOwnLink = () => readLink(links.find(({ scriptId }) => scriptId === link) ?? {}, datasetOf);
        const base = { id: (0, native_js_1.textOf)(stored.scriptId), name };
        const read = () => {
            if (datasetIds.length === 0)
                throw new losses_js_1.NotCovered('it names no dataset');
            const datasets = datasetIds.map(datasetOf);
            if (stored._T_ === 'dataView')
                return { type: 'table', ...base, dataset: datasetIds[0], columns: (0, table_tabs_js_1.readTableColumns)((0, native_js_1.childObjects)(stored, 'columns'), datasets[0], labelOf, losses) };
            const source = link === undefined ? { dataset: datasetIds[0] } : { link: readOwnLink().id };
            const content = (0, native_js_1.childObject)(stored, 'definition') ?? {};
            return stored._T_ === 'pivot'
                ? { type: 'pivot', ...base, ...source, ...(0, axis_tabs_js_1.readPivot)(content, stored.format, datasets, labelOf, losses) }
                : { type: 'chart', ...base, ...source, ...(0, axis_tabs_js_1.readChart)(content, stored.format, datasets, labelOf, losses) };
        };
        // Without what it cannot say, a definition may not be one any more, such as a pivot that has no measure left.
        const readValid = () => {
            const definition = read();
            (0, workbook_definition_js_1.tabFromJson)(definition, 'tab');
            return definition;
        };
        const definition = whenCovered(readValid, (reason) => losses.texts.unshift(`it stays as it is saved, because a definition cannot describe it (${reason})`));
        const written = definition && whenCovered(() => (0, exports.tabContent)(definition, link === undefined ? [] : [readOwnLink()], datasetOf, 0, 'tab'), (reason) => losses.texts.push(`a change may lose more than is named here, because the tab cannot be written as it is read (${reason})`));
        if (written)
            losses.texts.push(...(0, unsaid_parts_js_1.unsaidParts)(stored, written, losses, translations));
        return { stored, name, losses: losses.texts, definition };
    };
    // A dataset that is gone or hidden from this role, or a part without a place in the definition, leaves the rest readable.
    const whenCovered = (read, whenNot) => {
        try {
            return read();
        }
        catch (error) {
            if (!(error instanceof validation_js_1.ValidationError || error instanceof losses_js_1.NotCovered))
                throw error;
            whenNot(error.message);
            return undefined;
        }
    };
    const isSameTab = (old, tab) => old.definition !== undefined && comparable(old.definition) === comparable(tab);
    const comparable = (tab) => {
        try {
            return (0, validation_js_1.stableText)({ ...(0, workbook_definition_js_1.tabFromJson)(tab, 'tab'), id: '', name: '' });
        }
        catch (error) {
            if (error instanceof validation_js_1.ValidationError)
                return (0, validation_js_1.stableText)({ ...tab, id: '', name: '' });
            throw error;
        }
    };
    const tabFrame = (old, scriptId, workbookId) => {
        const kept = Object.entries(old ?? {}).filter(([key]) => !TAB_CONTENT.includes(key));
        return { _T_: '', id: null, scriptId, applicationId: null, version: '1.2021.2', name: null, ...Object.fromEntries(kept), workbook: workbookId };
    };
    const tabContent = (tab, links, datasetOf, order, where) => {
        if (tab.type === 'table') {
            return { _T_: 'dataView', datasets: [tab.dataset], columns: (0, table_tabs_js_1.writeTableColumns)(tab, datasetOf(tab.dataset), where), order };
        }
        const link = links.find(({ id }) => id === tab.link);
        const datasetIds = link ? link.datasets : [tab.dataset ?? ''];
        const datasets = datasetIds.map(datasetOf);
        datasets.forEach((dataset) => (0, dataset_info_js_1.refuseTypedNames)(dataset, where));
        const { definition, format } = tab.type === 'pivot' ? (0, axis_tabs_js_1.writePivot)(tab, datasets, where) : (0, axis_tabs_js_1.writeChart)(tab, datasets, where);
        return { _T_: tab.type, datasets: datasetIds, ...(link ? { datasetLink: link.id } : {}), format, order, definition };
    };
    exports.tabContent = tabContent;
    const workbookNode = (definition, current, options, tabs) => {
        const stored = current?.native.Workbook ?? {};
        const translations = current?.translations ?? {};
        const idsOf = (list) => list.map((tab) => String(tab.scriptId));
        return (0, native_js_1.node)('workbook', {
            ...stored,
            id: null,
            scriptId: null,
            applicationId: null,
            version: stored.version ?? '1.1.1',
            name: (0, xml_js_1.keepText)(definition.name, stored.name, translations),
            audience: { AudienceItems: [], ...(0, native_js_1.childObject)(stored, 'audience'), isPublic: definition.sharedWithAll === true },
            ownerId: definition.owner ?? stored.ownerId ?? options.currentUser,
            description: (0, xml_js_1.keepText)(definition.description, stored.description, translations),
            dataViewIDs: idsOf(tabs.dataViews),
            pivotIDs: idsOf(tabs.pivots),
            chartIDs: idsOf(tabs.charts),
        });
    };
    const isSameLink = (old, link, datasetOf) => (0, validation_js_1.stableText)(whenCovered(() => readLink(old, datasetOf), () => undefined)) === (0, validation_js_1.stableText)(link);
    const writeLink = (link, old, datasetOf, where) => {
        const expressions = link.on.map((aliases, index) => {
            const place = `${where}.on[${index}]`;
            const [one, other] = aliases.map((alias, side) => (0, column_use_js_1.tabColumn)([datasetOf(link.datasets[side])], alias, place));
            if (one.kind !== other.kind) {
                const isKeyPair = [one.kind, other.kind].every((kind) => kind === 'id' || kind === 'record');
                const hint = isKeyPair ? '. To link a record with the fields that point to it, link something both can show, such as entityid here and employee^employee.entityid there' : '';
                throw new validation_js_1.ValidationError(`${place}: ${one.alias} is a ${one.kind} column and ${other.alias} a ${other.kind} column; linked columns have to be of the same type${hint}`);
            }
            return [(0, column_use_js_1.fieldExpression)(one), (0, column_use_js_1.fieldExpression)(other)];
        });
        return (0, native_js_1.node)('dsLink', {
            ...old,
            id: null,
            scriptId: link.id,
            applicationId: null,
            version: old?.version ?? '1.2021.2',
            name: old?.name ?? null,
            workbook: null,
            datasets: link.datasets,
            mapping: (0, native_js_1.node)('reportDataSourceExpressionMapping', { expressions }),
        });
    };
    exports.writeLink = writeLink;
    const readLink = (stored, datasetOf) => {
        const datasets = (0, native_js_1.childList)(stored, 'datasets').map(String);
        const on = (0, native_js_1.childList)((0, native_js_1.childObject)(stored, 'mapping'), 'expressions').map((pair) => {
            const fields = Array.isArray(pair) ? pair : [];
            return datasets.map((id) => (0, column_use_js_1.columnName)(fields.find((field) => (0, native_js_1.childObject)(field, 'args')?.dataSourceId === id), [datasetOf(id)]));
        });
        return { id: String(stored.scriptId), datasets, on };
    };
    // A copy of another workbook, or one that is brought back, comes with ids that may belong to a workbook that exists.
    // Nothing outside the workbook refers to them, so a new one gets its own.
    const withOwnIds = (definition, owner) => {
        const taken = new Set(definition.links.map(({ id }) => id));
        const linkIds = new Map(definition.links.map(({ id }) => {
            const own = (0, script_ids_js_1.isOwnId)(id, 'custdslink', owner) ? id : (0, script_ids_js_1.newTabId)('custdslink', owner, id.replace(/^custdslink/, ''), taken);
            taken.add(own);
            return [id, own];
        }));
        const ownLink = (id) => linkIds.get(id) ?? id;
        return {
            ...definition,
            links: definition.links.map((link) => ({ ...link, id: ownLink(link.id) })),
            tabs: definition.tabs.map((tab) => {
                if (tab.type === 'stored')
                    return tab;
                const id = tab.id !== undefined && (0, script_ids_js_1.isOwnId)(tab.id, TAB_PREFIXES[tab.type], owner) ? tab.id : undefined;
                return tab.type === 'table' || tab.link === undefined ? { ...tab, id } : { ...tab, id, link: ownLink(tab.link) };
            }),
        };
    };
    const newTabIds = (tabs, owner, known, where) => {
        const taken = new Set([...known, ...tabs.flatMap((tab) => tab.id ?? [])]);
        return tabs.map((tab, index) => {
            if (tab.type === 'stored')
                return tab.id;
            const prefix = TAB_PREFIXES[tab.type];
            if (tab.id !== undefined) {
                if (!known.includes(tab.id))
                    (0, script_ids_js_1.checkOwnId)(tab.id, prefix, owner, `${where}.tabs[${index}]`);
                return tab.id;
            }
            const id = (0, script_ids_js_1.newTabId)(prefix, owner, tab.name, taken);
            taken.add(id);
            return id;
        });
    };
    const TAB_PREFIXES = { table: 'custview', pivot: 'custpivot', chart: 'custchart' };
    const TAB_CONTENT = ['datasets', 'datasetLink', 'columns', 'format', 'definition'];
});
