/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: The "native tree": the JSON the Analytics workbook editor saves and SDF stores (as XML).
 *   It is the hub of this module. Definitions are turned into it, and from it come the SDF XML and the
 *   N/workbook objects used for previews.
 */
define(["require", "exports"], function (require, exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.numberOf = exports.textOf = exports.childObjects = exports.childList = exports.childObject = exports.isNativeObject = exports.reference = exports.node = exports.call = void 0;
    const call = (name, args = {}) => ({ function: name, args });
    exports.call = call;
    const node = (type, properties = {}) => ({ _T_: type, ...properties });
    exports.node = node;
    const reference = (id) => ({ ref: id });
    exports.reference = reference;
    const isNativeObject = (value) => value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value);
    exports.isNativeObject = isNativeObject;
    const childObject = (parent, ...path) => {
        let current = parent;
        for (const key of path) {
            if (!(0, exports.isNativeObject)(current))
                return null;
            current = current[key];
        }
        return (0, exports.isNativeObject)(current) ? current : null;
    };
    exports.childObject = childObject;
    const childList = (parent, key) => {
        const list = (0, exports.isNativeObject)(parent) ? parent[key] : undefined;
        return Array.isArray(list) ? list : [];
    };
    exports.childList = childList;
    const childObjects = (parent, key) => (0, exports.childList)(parent, key).filter(exports.isNativeObject);
    exports.childObjects = childObjects;
    const textOf = (value) => typeof value === 'string' || typeof value === 'number' ? String(value) : undefined;
    exports.textOf = textOf;
    const numberOf = (value) => (typeof value === 'number' ? value : undefined);
    exports.numberOf = numberOf;
});
