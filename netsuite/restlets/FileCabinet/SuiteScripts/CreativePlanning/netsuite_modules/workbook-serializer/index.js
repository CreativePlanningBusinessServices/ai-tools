/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: What cp_workbook_rl offers for datasets and workbooks. SuiteScript can list, describe, run
 *   and delete both, and create datasets. It cannot save a workbook or change a dataset, so for those
 *   buildXml() turns a definition into the XML that SDF deploys, and readXml() does the reverse.
 */
define(["require", "exports", "N/dataset", "N/runtime", "N/url", "N/workbook", "./dataset-definition.js", "./dataset-info.js", "./dataset-native.js", "./dataset-query.js", "./dataset-save.js", "./differences.js", "./n-workbook.js", "./native.js", "./saved-workbook.js", "./script-ids.js", "./tab-preview.js", "./validation.js", "./workbook-definition.js", "./workbook-native.js", "./xml.js"], function (require, exports, dataset, runtime, url, workbook, dataset_definition_js_1, dataset_info_js_1, dataset_native_js_1, dataset_query_js_1, dataset_save_js_1, differences_js_1, n_workbook_js_1, native_js_1, saved_workbook_js_1, script_ids_js_1, tab_preview_js_1, validation_js_1, workbook_definition_js_1, workbook_native_js_1, xml_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.deleteSaved = exports.readXml = exports.buildXml = exports.createSavedDataset = exports.runDefinition = exports.runSaved = exports.describeSaved = exports.listSaved = exports.objectWith = exports.messageOf = exports.isObject = exports.datasetUsage = exports.ValidationError = void 0;
    Object.defineProperty(exports, "datasetUsage", { enumerable: true, get: function () { return saved_workbook_js_1.datasetUsage; } });
    Object.defineProperty(exports, "ValidationError", { enumerable: true, get: function () { return validation_js_1.ValidationError; } });
    Object.defineProperty(exports, "isObject", { enumerable: true, get: function () { return validation_js_1.isObject; } });
    Object.defineProperty(exports, "messageOf", { enumerable: true, get: function () { return validation_js_1.messageOf; } });
    Object.defineProperty(exports, "objectWith", { enumerable: true, get: function () { return validation_js_1.objectWith; } });
    const listSaved = (kind, search = '') => {
        const wanted = search.toLowerCase();
        const items = savedObjects(kind).filter(({ id, name, description }) => [id, name, description ?? ''].some((text) => text.toLowerCase().includes(wanted)));
        return { items, count: items.length };
    };
    exports.listSaved = listSaved;
    const describeSaved = (id) => isWorkbookId(id) ? { workbook: (0, saved_workbook_js_1.loadOverview)(id), url: uiUrl(id) } : describeDataset(id);
    exports.describeSaved = describeSaved;
    const describeDataset = (id, notesSoFar = []) => {
        const { definition, unsaid } = (0, dataset_info_js_1.savedDefinition)((0, dataset_info_js_1.loadDataset)(id));
        const notes = [...notesSoFar, ...(unsaid.length > 0 ? [`the criteria are not complete here: ${unsaid.join('; ')}`] : [])];
        const described = (columnTypes) => (0, validation_js_1.compact)({ dataset: definition, url: uiUrl(id), columnTypes, notes: unlessEmpty(notes) });
        try {
            return described(Object.fromEntries((0, dataset_info_js_1.loadDatasetInfo)(id).columns.map((column) => [column.alias, typeText(column)])));
        }
        catch (error) {
            notes.push(`the column types are not known: ${(0, validation_js_1.messageOf)(error)}`);
            return described();
        }
    };
    const runSaved = (id, tab, paging) => {
        if (isWorkbookId(id))
            return { ...(0, saved_workbook_js_1.runSavedTab)(id, tab, paging) };
        if (tab !== undefined)
            throw new validation_js_1.ValidationError('tab only goes with a workbook');
        return { ...(0, dataset_query_js_1.runDataset)((0, dataset_info_js_1.loadDatasetInfo)(id), paging) };
    };
    exports.runSaved = runSaved;
    // Runs a dataset, a tab, or one tab of a workbook from its definition, without saving anything.
    const runDefinition = (body, paging) => {
        const raw = (0, validation_js_1.objectWith)(body, ['dataset', 'tab', 'workbook', 'datasets', 'translations'], 'run');
        const datasetOf = datasetLookup(raw.datasets, readTranslationList(raw.translations), 'drafts');
        if (!(0, validation_js_1.isMissing)(raw.workbook)) {
            const { tabs, links } = (0, workbook_definition_js_1.workbookFromJson)(raw.workbook);
            const tab = (0, saved_workbook_js_1.pickTab)(tabs, (0, validation_js_1.optionalText)(raw.tab, 'tab'), 'the workbook');
            return { ...(0, tab_preview_js_1.runTab)(tab, links, datasetOf, paging, `workbook.tabs[${tabs.indexOf(tab)}]`) };
        }
        if (!(0, validation_js_1.isMissing)(raw.tab)) {
            const tab = (0, workbook_definition_js_1.tabFromJson)(raw.tab, 'tab');
            if ((0, workbook_definition_js_1.linkOf)(tab) !== undefined)
                throw new validation_js_1.ValidationError('a tab on linked datasets needs its links, so send the whole "workbook" and the name of the "tab"');
            return { ...(0, tab_preview_js_1.runTab)(tab, [], datasetOf, paging, 'tab') };
        }
        if ((0, validation_js_1.isMissing)(raw.dataset))
            throw new validation_js_1.ValidationError('run needs a dataset, a tab, or a workbook with the name of a tab');
        return { ...(0, dataset_query_js_1.runDataset)(givenDataset(raw.dataset, {}, 'dataset', 'drafts'), paging) };
    };
    exports.runDefinition = runDefinition;
    const createSavedDataset = (body) => {
        const definition = (0, dataset_definition_js_1.datasetFromJson)(body);
        if (definition.id !== undefined)
            refuseExisting('datasets', definition.id);
        const { id, notes } = (0, dataset_save_js_1.createDataset)(definition);
        return { id, ...describeDataset(id, notes) };
    };
    exports.createSavedDataset = createSavedDataset;
    // With "current", the XML of the saved object, everything in it that the definition leaves as it was stays the same.
    // "losses" is what the object still has without the definition saying so, and "dropped" what acceptLosses took out of it.
    // A dataset can lose a column that a workbook uses if both change in one deploy: its build names that workbook in
    // "deployedWith", and the build of the workbook gets the new XML in "datasets" and the saved one in "currentDatasets".
    const buildXml = (body) => {
        const raw = (0, validation_js_1.objectWith)(body, ['workbook', 'dataset', 'current', 'translations', 'datasets', 'currentDatasets', 'deployedWith', 'acceptLosses'], 'build');
        if ((0, validation_js_1.isMissing)(raw.workbook) === (0, validation_js_1.isMissing)(raw.dataset))
            throw new validation_js_1.ValidationError('build needs either a workbook or a dataset');
        const request = {
            current: (0, validation_js_1.optionalText)(raw.current, 'build.current'),
            translations: readTranslationList(raw.translations),
            options: { currentUser: Number(runtime.getCurrentUser().id), acceptLosses: (0, validation_js_1.optionalFlag)(raw.acceptLosses, 'build.acceptLosses') === true, dropped: [] },
        };
        return (0, validation_js_1.isMissing)(raw.workbook)
            ? buildDatasetXml(raw.dataset, (0, validation_js_1.listOf)(raw.deployedWith, 'build.deployedWith', validation_js_1.requiredText), request)
            : buildWorkbookXml(raw.workbook, raw.datasets, raw.currentDatasets, request);
    };
    exports.buildXml = buildXml;
    // With "expected", the definition that "build" returned, it also says whether NetSuite has saved exactly that.
    const readXml = (body) => {
        const raw = (0, validation_js_1.objectWith)(body, ['xml', 'translations', 'datasets', 'expected'], 'read');
        const xml = (0, validation_js_1.requiredText)(raw.xml, 'read.xml');
        const translations = readTranslationList(raw.translations);
        const compared = (definition) => {
            if ((0, validation_js_1.isMissing)(raw.expected))
                return {};
            if (!(0, validation_js_1.isObject)(raw.expected))
                throw new validation_js_1.ValidationError('read.expected must be the definition that "build" returned');
            return { differences: (0, differences_js_1.differences)(raw.expected, { ...definition }) };
        };
        if ((0, xml_js_1.isDatasetXml)(xml)) {
            const stored = { ...(0, xml_js_1.readDatasetXml)(xml), translations };
            const { definition, losses } = (0, dataset_native_js_1.readDataset)(stored);
            return { dataset: definition, losses, missingTranslations: (0, xml_js_1.missingCollections)(stored.native, translations), ...compared(definition), url: uiUrl(stored.scriptId) };
        }
        const stored = { ...(0, xml_js_1.readWorkbookXml)(xml), translations };
        const { definition, losses } = (0, workbook_native_js_1.readWorkbook)(stored, datasetLookup(raw.datasets, translations, 'xml'));
        const { native } = stored;
        const missingTranslations = (0, xml_js_1.missingCollections)([native.Workbook, ...native.pivots, ...native.charts, ...native.dataViews], translations);
        return { workbook: definition, losses, missingTranslations, ...compared(definition), url: uiUrl(stored.scriptId) };
    };
    exports.readXml = readXml;
    // A dataset that a workbook uses cannot go: NetSuite deletes it without a word and the workbook stays broken for good.
    const deleteSaved = (id, isForced) => {
        const kind = isWorkbookId(id) ? 'workbooks' : 'datasets';
        if (id.startsWith('std'))
            throw new validation_js_1.ValidationError(`${id} comes with NetSuite or a script, so it cannot be deleted`);
        const found = savedObjects(kind).find((entry) => entry.id === id);
        if (!found)
            throw notFound(kind, id);
        if (kind === 'datasets')
            refuseUsed((0, saved_workbook_js_1.datasetUsage)(id), id, isForced);
        (0, n_workbook_js_1.deleteSavedQuery)(id);
        return { deleted: true, id, name: found.name };
    };
    exports.deleteSaved = deleteSaved;
    const buildDatasetXml = (body, deployedWith, { current: xml, translations, options }) => {
        const definition = (0, dataset_definition_js_1.datasetFromJson)(body);
        const current = xml === undefined ? null : { ...(0, xml_js_1.readDatasetXml)(xml), translations };
        const id = targetId('datasets', definition.id, current?.scriptId, (0, script_ids_js_1.newScriptId)('custdataset', definition.name));
        const { notes: notesOnCriteria } = (0, dataset_save_js_1.checkCriteria)(definition, 'dataset', current ? (0, dataset_native_js_1.readDataset)(current).definition : undefined);
        const native = (0, dataset_native_js_1.writeDataset)(definition, current, options);
        refuseUnreadTexts(native);
        const stored = { scriptId: id, native, translations };
        const { definition: written, losses } = (0, dataset_native_js_1.readDataset)(stored);
        const notes = [...notesOnCriteria, ...(current ? refuseLostColumns(current, stored, deployedWith) : [])];
        return (0, validation_js_1.compact)({ id, xml: (0, xml_js_1.datasetXml)(native, id), dataset: written, losses, dropped: unlessEmpty(options.dropped), notes: unlessEmpty(notes), url: uiUrl(id) });
    };
    const buildWorkbookXml = (body, datasets, currentDatasets, { current: xml, translations, options }) => {
        const definition = (0, workbook_definition_js_1.workbookFromJson)(body);
        const current = xml === undefined ? null : { ...(0, xml_js_1.readWorkbookXml)(xml), translations };
        const id = targetId('workbooks', definition.id, current?.scriptId, (0, script_ids_js_1.newScriptId)('custworkbook', definition.name));
        const datasetOf = datasetLookup(datasets, translations, 'xml');
        const datasetsBefore = (0, validation_js_1.listOf)(currentDatasets, 'build.currentDatasets', (entry, where) => givenDataset(entry, translations, where, 'xml'));
        const workbookIds = savedObjects('workbooks').map((saved) => saved.id);
        const stored = (0, workbook_native_js_1.writeWorkbook)({ ...definition, id }, current, datasetOf, { ...options, datasetsBefore, workbookIds });
        refuseUnreadTexts([...stored.native.pivots, ...stored.native.charts, ...stored.native.dataViews, stored.native.Workbook]);
        const { definition: written, losses } = (0, workbook_native_js_1.readWorkbook)(stored, datasetOf);
        const notes = definition.tabs.flatMap(({ id: given, name }, index) => {
            const own = written.tabs[index].id;
            return given === undefined || given === own ? [] : [`the tab ${JSON.stringify(name)} gets the id ${own}, because ${given} may belong to another workbook`];
        });
        return (0, validation_js_1.compact)({ id, xml: (0, xml_js_1.workbookXml)(stored.native, id), workbook: written, losses, dropped: unlessEmpty(options.dropped), notes: unlessEmpty(notes), url: uiUrl(id) });
    };
    // Without its translation collection a text reads as its key, which must not become the text.
    const refuseUnreadTexts = (native) => {
        const unread = (0, xml_js_1.unreadCollections)(native);
        if (unread.length > 0)
            throw new validation_js_1.ValidationError(`some texts were not sent along, so the key of a text would become the text; add ${unread.join(', ')} to "translations"`);
    };
    const targetId = (kind, wanted, current, generated) => {
        if (current === undefined) {
            refuseExisting(kind, wanted ?? generated);
            return wanted ?? generated;
        }
        if (wanted !== undefined && wanted !== current)
            throw new validation_js_1.ValidationError(`the definition is for ${wanted}, but build.current is the XML of ${current}; an id cannot change`);
        return current;
    };
    const refuseExisting = (kind, id) => {
        if (savedObjects(kind).some((entry) => entry.id === id)) {
            throw new validation_js_1.ValidationError(`${id} already exists; choose another id, or change it by sending its SDF export as {"build":{…,"current":"<xml>"}}`);
        }
    };
    // Workbooks refer to the columns of a dataset, and show nothing useful once one is gone or is another field. The ones
    // deployed with it are written for the new columns.
    const refuseLostColumns = (before, after, deployedWith) => {
        const columnsBefore = (0, dataset_native_js_1.readDataset)(before).definition.columns;
        const columnsAfter = (0, dataset_native_js_1.readDataset)(after).definition.columns;
        const changed = columnsBefore.filter((column) => !columnsAfter.some(({ alias, field, type }) => alias === column.alias && field === column.field && type === column.type));
        // A column that the definition could not say can only be compared as it is stored.
        const unread = (0, native_js_1.childObjects)(before.native, 'columns').filter((stored) => !columnsBefore.some(({ alias }) => alias === stored.alias));
        const replaced = unread.filter((stored) => !(0, native_js_1.childObjects)(after.native, 'columns').some(({ alias, field }) => alias === stored.alias && (0, validation_js_1.stableText)(field) === (0, validation_js_1.stableText)(stored.field)));
        const lost = [...changed.map(({ alias }) => alias), ...replaced.map(({ alias }) => String(alias))];
        if (lost.length === 0)
            return [];
        const { usedBy, unchecked, hidden } = (0, saved_workbook_js_1.datasetUsage)(before.scriptId);
        const isLeftBehind = ({ id }) => !deployedWith.includes(id);
        const unsure = unchecked.filter(isLeftBehind);
        const uses = usedBy.filter(isLeftBehind).flatMap(({ id: workbookId, tabs }) => tabs.flatMap(({ name, columns = [] }) => columns.filter((alias) => lost.includes(alias)).map((alias) => `${alias} in ${JSON.stringify(name)} of ${workbookId}`)));
        if (uses.length > 0)
            throw new validation_js_1.ValidationError(`columns that workbooks use cannot be removed or become another field: ${uses.join('; ')}. Change those workbooks first`);
        return [
            ...(unsure.length === 0 ? [] : [`could not check whether these workbooks use ${lost.join(', ')}: ${namesOf(unsure)}; open them after the deploy`]),
            ...(hidden === undefined ? [] : [`could not check all workbooks for ${lost.join(', ')}: ${hidden}`]),
        ];
    };
    const refuseUsed = ({ usedBy, unchecked, hidden }, id, isForced) => {
        if (usedBy.length > 0)
            throw new validation_js_1.ValidationError(`${id} is used by ${namesOf(usedBy)}; delete or change those workbooks first`);
        const doubts = [
            ...(unchecked.length === 0 ? [] : [`scripts could not check whether these workbooks use ${id}: ${namesOf(unchecked)}`]),
            ...(hidden === undefined ? [] : [hidden]),
        ];
        if (isForced || doubts.length === 0)
            return;
        throw new validation_js_1.ValidationError(`${doubts.join('. Also, ')}. Deleting a dataset breaks the workbooks that use it for good, so look at those in NetSuite first, and add force=T only if none uses ${id}`);
    };
    const namesOf = (workbooks) => workbooks.map(({ id, name }) => `${name} (${id})`).join(', ');
    // The datasets a tab uses: the ones sent along, and for any other the one saved in the account.
    const datasetLookup = (given, translations, allowed) => {
        const known = new Map((0, validation_js_1.listOf)(given, 'datasets', (entry, where) => givenDataset(entry, translations, where, allowed)).map((info) => [info.id, info]));
        return (id) => {
            const info = known.get(id) ?? (0, dataset_info_js_1.loadDatasetInfo)(id);
            known.set(id, info);
            return info;
        };
    };
    const givenDataset = (entry, translations, where, allowed) => {
        if (typeof entry === 'string')
            return (0, dataset_native_js_1.storedDatasetInfo)(storedDataset(entry, translations));
        if (allowed === 'xml')
            throw new validation_js_1.ValidationError(`${where} must be the XML of a dataset; only that has the ids of its columns`);
        const definition = (0, dataset_definition_js_1.datasetFromJson)(entry, where);
        const { notes } = (0, dataset_save_js_1.checkCriteria)(definition, where);
        if (notes.length > 0)
            throw new validation_js_1.ValidationError(`${where}: ${notes.join('; ')}`);
        return (0, dataset_info_js_1.draftDatasetInfo)(definition, where);
    };
    const storedDataset = (xml, translations) => ({ ...(0, xml_js_1.readDatasetXml)(xml), translations });
    const readTranslationList = (value) => (0, xml_js_1.readTranslations)((0, validation_js_1.listOf)(value, 'translations', validation_js_1.requiredText));
    const savedObjects = (kind) => (kind === 'workbooks' ? workbook.list() : dataset.list()).map(saved_workbook_js_1.listed);
    const notFound = (kind, id) => new validation_js_1.ValidationError(`there is no ${kind === 'workbooks' ? 'workbook' : 'dataset'} ${id}, or this role cannot see it`);
    const unlessEmpty = (texts) => (texts.length > 0 ? texts : undefined);
    const isWorkbookId = (id) => /^(?:cust|std)workbook/.test(id);
    const uiUrl = (id) => {
        const domain = url.resolveDomain({ hostType: url.HostType.APPLICATION });
        return `https://${domain}/app/common/report/${isWorkbookId(id) ? 'report.nl?workbook' : 'dataset.nl?dataset'}=${id}`;
    };
    const typeText = ({ kind, stored, problem }) => problem ?? [kind, stored?.consolidable && 'consolidable', stored?.convertible && 'convertible', !stored && 'only for tables'].filter(Boolean).join(', ');
});
