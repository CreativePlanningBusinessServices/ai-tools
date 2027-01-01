/**
 * @NApiVersion 2.1
 * @NScriptType Restlet
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: SuiteAnalytics datasets and workbooks over JSON; NetSuite has no REST API for either.
 *   Called by netsuite-cli via `restlet call`, and by workbook.sh of the netsuite-workbook skill, which
 *   documents the contract. GET ?list=datasets|workbooks&search= lists; GET ?id= describes; GET
 *   ?id=&run=T&tab=&pageIndex=&pageSize= runs a dataset or a tab of a workbook; GET ?id=&usedBy=T lists
 *   the workbooks on a dataset; POST {"dataset":…} creates one; POST {"run":true,…} runs a dataset or tab
 *   from its definition; POST {"build":…} and {"read":…} turn definitions into the XML that SDF deploys
 *   and back, which is how workbooks are saved and datasets changed; DELETE ?id= removes either.
 */
define(["require", "exports", "N/log", "../netsuite_modules/workbook-serializer/index.js"], function (require, exports, log, index_js_1) {
    "use strict";
    const DEFAULT_PAGE_SIZE = 1000;
    const MIN_PAGE_SIZE = 5;
    const MAX_PAGE_SIZE = 1000;
    const GET_PARAMS = ['list', 'search', 'id', 'run', 'tab', 'usedBy', 'pageIndex', 'pageSize'];
    const DELETE_PARAMS = ['id', 'force'];
    // A bodyless GET or DELETE carries no Content-Type, so NetSuite cannot serialize an object response;
    // a JSON string works for every caller.
    const get = (params) => JSON.stringify(handle(() => {
        (0, index_js_1.objectWith)(params, GET_PARAMS, 'the URL');
        const list = params.list || undefined;
        if (list !== undefined) {
            if (list !== 'datasets' && list !== 'workbooks')
                throw new index_js_1.ValidationError(`list must be datasets or workbooks, got ${JSON.stringify(list)}`);
            return (0, index_js_1.listSaved)(list, params.search);
        }
        const id = savedId(params.id);
        if (isYes(params.usedBy, 'usedBy'))
            return { ...(0, index_js_1.datasetUsage)(id) };
        if (isYes(params.run, 'run'))
            return (0, index_js_1.runSaved)(id, params.tab || undefined, resolvePaging(params.pageSize, params.pageIndex));
        return (0, index_js_1.describeSaved)(id);
    }));
    const post = (body) => handle(() => {
        const [action, request] = chosenAction(body);
        switch (action) {
            case 'run': {
                const { pageSize, pageIndex, ...definition } = request;
                return (0, index_js_1.runDefinition)(definition, resolvePaging(pageSize, pageIndex));
            }
            case 'build':
                return (0, index_js_1.buildXml)(request);
            case 'read':
                return (0, index_js_1.readXml)(request);
            case 'create': {
                const created = (0, index_js_1.createSavedDataset)(request);
                log.audit('dataset created', { id: created.id });
                return created;
            }
        }
    });
    const put = () => ({
        error: 'SuiteScript cannot change a dataset or workbook. Export it with SDF, send the export as {"build":{…,"current":"<xml>"}} to POST, and deploy the XML that returns; workbook.sh of the netsuite-workbook skill does all of it',
    });
    const remove = (params) => JSON.stringify(handle(() => {
        (0, index_js_1.objectWith)(params, DELETE_PARAMS, 'the URL');
        const deleted = (0, index_js_1.deleteSaved)(savedId(params.id), isYes(params.force, 'force'));
        log.audit('dataset or workbook deleted', deleted);
        return deleted;
    }));
    // "run" is a flag next to the definition; "build", "read" and "dataset" hold the whole request, and nothing goes next to them.
    const chosenAction = (body) => {
        if (!(0, index_js_1.isObject)(body))
            throw new index_js_1.ValidationError('the request must be a JSON object');
        const { run, ...rest } = body;
        if (isYes(run, 'run'))
            return ['run', rest];
        const keys = Object.keys(rest);
        if (keys.includes('workbook') || keys.includes('tab')) {
            throw new index_js_1.ValidationError('SuiteScript cannot save a workbook: send {"build":{"workbook":…}} and deploy the XML it returns with SDF (workbook.sh does both), or add "run": true to try a tab');
        }
        const action = ACTION_KEYS.find((key) => keys.includes(key));
        if (action === undefined || keys.length !== 1)
            throw new index_js_1.ValidationError(`the request needs exactly one of dataset, build and read, or "run": true; got ${keys.join(', ') || 'nothing'}`);
        const request = rest[action];
        if (!(0, index_js_1.isObject)(request))
            throw new index_js_1.ValidationError(`${action} must be a JSON object`);
        return [action === 'dataset' ? 'create' : action, request];
    };
    const ACTION_KEYS = ['dataset', 'build', 'read'];
    const savedId = (id) => {
        const wanted = id?.trim() ?? '';
        if (!/^(?:cust|std)(?:dataset|workbook)\w+$/.test(wanted)) {
            throw new index_js_1.ValidationError(`id must be the script id of a dataset or workbook, such as custdataset_time or custworkbook_time, got ${JSON.stringify(wanted)}; ?list=datasets and ?list=workbooks show them`);
        }
        return wanted;
    };
    // Query parameters are text, JSON bodies hold true or false. Anything else is a typo, and taking it for "no"
    // would create a dataset where the caller only wanted to try it.
    const isYes = (value, name) => {
        if (value === undefined || value === null || value === '')
            return false;
        const text = String(value).toLowerCase();
        if (text === 't' || text === 'true')
            return true;
        if (text === 'f' || text === 'false')
            return false;
        throw new index_js_1.ValidationError(`${name} must be true or false (T or F in a URL), got ${JSON.stringify(value)}`);
    };
    const resolvePaging = (rawPageSize, rawPageIndex) => {
        const pageSize = wholeNumber(rawPageSize, 'pageSize') ?? DEFAULT_PAGE_SIZE;
        if (pageSize < MIN_PAGE_SIZE || pageSize > MAX_PAGE_SIZE)
            throw new index_js_1.ValidationError(`pageSize must be between ${MIN_PAGE_SIZE} and ${MAX_PAGE_SIZE}, got ${pageSize}`);
        return { pageSize, pageIndex: wholeNumber(rawPageIndex, 'pageIndex') ?? 0 };
    };
    const wholeNumber = (value, name) => {
        if (value === undefined || value === null || value === '')
            return null;
        if (!/^\d+$/.test(String(value)))
            throw new index_js_1.ValidationError(`${name} must be a whole number, 0 or more, got ${JSON.stringify(value)}`);
        return Number(value);
    };
    const handle = (operation) => {
        try {
            return operation();
        }
        catch (err) {
            if (err instanceof index_js_1.ValidationError)
                return { error: err.message };
            log.error('cp_workbook_rl error', err);
            return { error: (0, index_js_1.messageOf)(err) };
        }
    };
    return { get, post, put, delete: remove };
});
