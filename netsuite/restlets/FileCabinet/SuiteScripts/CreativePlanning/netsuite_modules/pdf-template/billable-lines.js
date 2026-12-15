define(["require", "exports", "N/query", "./freemarker-constructs.js", "./freemarker-literal.js"], function (require, exports, query, freemarker_constructs_js_1, freemarker_literal_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.mergeBillableLines = exports.BILLABLE_LINES_NOTE = void 0;
    exports.BILLABLE_LINES_NOTE = 'billable time, expense and item lines are added to record.item from the record\'s own sublists; lines billed on the same day can print in another order than NetSuite\'s — compare with native: true';
    // In the order NetSuite's print lists them after the items (SB2 invoice 2798964, 2026-12-15; no billable-item line was there to place).
    const BILLABLE_SUBLISTS = [
        { sublistId: 'itemcost', caption: 'item' },
        { sublistId: 'expcost', caption: 'expense' },
        { sublistId: 'time', caption: 'time' },
    ];
    const ITEM_LIST = /(?<![\w.])record\.item(?!\w)/g;
    const MERGED_ITEMS = 'cp_previewItems';
    const LINE_TEXTS = 'cp_previewTexts';
    const LINE_TEXT_FUNCTION = 'cp_previewText';
    const ROOT_ELEMENT = /<(?:pdf|pdfset)[\s>]/;
    const SQUARE_BRACKET_HEADER = /^\s*\[#ftl\b/;
    const LIST_COLUMN = /\.(custcol[a-z0-9_]*)/gi;
    /**
     * NetSuite's own print lists the time, expenses and items an invoice bills from a project in `record.item`; a loaded
     * record keeps them on their own sublists. The template's copy gets a merged list instead: the record's own line
     * objects, so formats and `@label` captions stay NetSuite's, with the fields the print fills differently overridden.
     */
    const mergeBillableLines = (source, transaction, transactionId) => {
        if (SQUARE_BRACKET_HEADER.test(source))
            return null;
        const billedSublists = findBilledSublists(transaction);
        if (billedSublists.length === 0)
            return null;
        const redirected = (0, freemarker_constructs_js_1.rewriteConstructCode)(source, (kind) => kind === 'directive' || kind === 'macro' || kind === 'interpolation', (code) => code.replace(ITEM_LIST, MERGED_ITEMS));
        if (redirected === source)
            return null;
        const listColumns = findListColumns(source);
        const lineTexts = {
            job: loadJobNames(transactionId),
            ...Object.fromEntries(listColumns.map((field) => [field, loadListTexts(transactionId, field)])),
        };
        const assigns = buildAssigns(billedSublists, listColumns, lineTexts, (0, freemarker_literal_js_1.templateAutoEscapes)(source));
        return {
            source: injectBeforeFirstConstruct(redirected, assigns),
            adaptations: [
                `billable lines added to record.item: ${billedSublists.map((sublist) => `${sublist.appliedCount} ${sublist.caption}`).join(', ')}`,
                ...(listColumns.length > 0 ? [`list values named: ${listColumns.join(', ')}`] : []),
            ],
        };
    };
    exports.mergeBillableLines = mergeBillableLines;
    // A sublist the record type lacks answers -1; `apply` marks the lines this transaction bills.
    const findBilledSublists = (transaction) => BILLABLE_SUBLISTS
        .map((sublist) => {
        const lineCount = Math.max(transaction.getLineCount({ sublistId: sublist.sublistId }), 0);
        const appliedCount = Array.from({ length: lineCount }, (_, line) => transaction.getSublistValue({ sublistId: sublist.sublistId, fieldId: 'apply', line }))
            .filter((applied) => applied === true || applied === 'T').length;
        return { ...sublist, appliedCount };
    })
        .filter((sublist) => sublist.appliedCount > 0);
    const buildAssigns = (billedSublists, listColumns, lineTexts, autoEscapes) => {
        const overrides = buildLineOverrides(listColumns);
        const billedLines = billedSublists.map((sublist) => `record.${sublist.sublistId}?filter(line -> line.apply)?map(line -> line + ${overrides})`);
        // NetSuite's own text fields reach a template with & < > escaped and quotes as typed (SB2 probe 2026-12-15: a
        // customer name with & was four characters longer than in SuiteQL, one with ' or " the same length), so names do too.
        return `<#assign ${LINE_TEXTS} = ${(0, freemarker_literal_js_1.toFreemarkerLiteral)(lineTexts, { autoEscapes, escapeQuotes: false, breakLines: () => false })}>`
            // An id reaches the template as text or as a number, and a number's ?string would add thousands separators.
            + `<#function ${LINE_TEXT_FUNCTION} field value fallback><#return (${LINE_TEXTS}[field][value?is_number?then(value?c, value?string)])!fallback></#function>`
            + `<#assign ${MERGED_ITEMS} = ${['record.item', ...billedLines].join(' + ')}>`;
    };
    /**
     * What NetSuite's print shows under the item list's field names (SB2, 2026-12-15): a time line carries its item
     * and job as ids and its hours as h:mm, an expense line keeps its text in `memo`, and a list column is an id. The
     * print leaves the job empty on a line billed to the transaction's own customer.
     */
    const buildLineOverrides = (listColumns) => {
        const overrides = [
            '"item": line.itemdisp?has_content?then(line.itemdisp, line.item)',
            `"job": ${LINE_TEXT_FUNCTION}("job", line.job, "")`,
            '"quantity": line.qty?has_content?then(line.qty, line.quantity)',
            '"description": line.description?has_content?then(line.description, line.memo)',
            ...listColumns.map((field) => `${(0, freemarker_literal_js_1.toFreemarkerString)(field)}: ${LINE_TEXT_FUNCTION}(${(0, freemarker_literal_js_1.toFreemarkerString)(field)}, line.${field}, line.${field})`),
        ];
        return `{${overrides.join(', ')}}`;
    };
    // Ahead of anything that could read the list: the first directive, macro call or interpolation, or the root element.
    // A FreeMarker comment is blanked for the search, since nothing placed inside one ever runs.
    const injectBeforeFirstConstruct = (source, assigns) => {
        const constructs = (0, freemarker_constructs_js_1.findConstructs)(source);
        const firstConstruct = constructs.find((construct) => construct.kind !== 'comment' && !source.startsWith('<#ftl', construct.start));
        const withoutComments = constructs
            .filter((construct) => construct.kind === 'comment')
            .reduce((text, comment) => text.slice(0, comment.start) + ' '.repeat(comment.end - comment.start) + text.slice(comment.end), source);
        const rootElement = ROOT_ELEMENT.exec(withoutComments);
        const insertAt = Math.min(firstConstruct?.start ?? source.length, rootElement?.index ?? source.length);
        return source.slice(0, insertAt) + assigns + source.slice(insertAt);
    };
    const findListColumns = (source) => {
        const candidates = [...new Set([...source.matchAll(LIST_COLUMN)].map((match) => match[1].toLowerCase()))];
        if (candidates.length === 0)
            return [];
        const listFields = query
            .runSuiteQL({
            query: /* sql */ `
        SELECT LOWER(scriptid) AS scriptid
        FROM customfield
        WHERE fieldvaluetype = 'List/Record'
          AND UPPER(scriptid) IN (${candidates.map(() => '?').join(', ')})`,
            params: candidates.map((field) => field.toUpperCase()),
        })
            .asMappedResults()
            .map((row) => row.scriptid);
        return candidates.filter((field) => listFields.includes(field));
    };
    const loadJobNames = (transactionId) => toTextsById(query
        .runSuiteQL({
        query: /* sql */ `
      SELECT DISTINCT transactionLine.entity AS id, BUILTIN.DF(transactionLine.entity) AS text
      FROM transactionline transactionLine
      JOIN transaction txn ON txn.id = transactionLine.transaction
      WHERE transactionLine.transaction = ?
        AND transactionLine.mainline = 'F'
        AND transactionLine.entity <> txn.entity`,
        params: [transactionId],
    })
        .asMappedResults());
    // `field` is a custom column script id that the customfield table returned, so it is safe to name in the query.
    const loadListTexts = (transactionId, field) => toTextsById(query
        .runSuiteQL({
        query: /* sql */ `
      SELECT DISTINCT transactionLine.${field} AS id, BUILTIN.DF(transactionLine.${field}) AS text
      FROM transactionline transactionLine
      WHERE transactionLine.transaction = ?
        AND transactionLine.mainline = 'F'
        AND transactionLine.${field} IS NOT NULL`,
        params: [transactionId],
    })
        .asMappedResults());
    const toTextsById = (rows) => Object.fromEntries(rows.flatMap((row) => (row.text === null ? [] : [[String(row.id), row.text]])));
});
