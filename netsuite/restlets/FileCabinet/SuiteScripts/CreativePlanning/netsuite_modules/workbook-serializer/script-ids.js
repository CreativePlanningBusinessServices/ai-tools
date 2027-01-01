/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Script ids for new datasets, workbooks, tabs and links.
 */
define(["require", "exports", "./validation.js"], function (require, exports, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.slug = exports.checkOwnId = exports.isOwnId = exports.newTabId = exports.newScriptId = void 0;
    const newScriptId = (prefix, name) => shortened(`${prefix}_${(0, exports.slug)(name) || 'untitled'}`);
    exports.newScriptId = newScriptId;
    const newTabId = (prefix, owner, tabName, taken) => {
        const start = ownPrefix(prefix, owner.workbookId);
        const name = (0, exports.slug)(tabName).slice(0, 20) || 'tab';
        const wanted = shortened((0, exports.isOwnId)(`${start}${name}`, prefix, owner) ? `${start}${name}` : `${start}tab_${name}`);
        let id = wanted;
        for (let number = 2; taken.has(id); number += 1)
            id = `${wanted}_${number}`;
        return id;
    };
    exports.newTabId = newTabId;
    // "custview_hours_2026_rows" also starts like a tab of custworkbook_hours, but is one of custworkbook_hours_2026 if that exists.
    const isOwnId = (id, prefix, { workbookId, workbookIds }) => {
        const start = ownPrefix(prefix, workbookId);
        return id.startsWith(start) && !workbookIds.map((other) => ownPrefix(prefix, other)).some((other) => other.length > start.length && id.startsWith(other));
    };
    exports.isOwnId = isOwnId;
    const checkOwnId = (id, prefix, owner, where) => {
        if ((0, exports.isOwnId)(id, prefix, owner))
            return;
        const start = ownPrefix(prefix, owner.workbookId);
        const problem = id.startsWith(start) ? 'this one would be read as one of another workbook; leave the id out to get one' : `it has to start with ${start}`;
        throw new validation_js_1.ValidationError(`${where}.id ${id} is new, and these ids are shared by all workbooks of the account, so ${problem}`);
    };
    exports.checkOwnId = checkOwnId;
    const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    exports.slug = slug;
    const ownPrefix = (prefix, workbookId) => `${prefix}${workbookId.slice('custworkbook'.length)}_`;
    // Leaves room for a number at the end.
    const shortened = (id) => id.slice(0, validation_js_1.LONGEST.scriptId - 4);
});
