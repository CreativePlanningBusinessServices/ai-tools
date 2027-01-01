/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Input checks shared by the dataset and workbook definitions. Everything a caller sends is
 *   checked here before N/dataset or N/workbook sees it, because their own errors rarely name the cause.
 */
define(["require", "exports"], function (require, exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.isUnexpected = exports.messageOf = exports.stableText = exports.once = exports.compact = exports.LONGEST = exports.UNREAD_TEXT = exports.isMissing = exports.optionalOneOf = exports.oneOf = exports.optionalInteger = exports.optionalFlag = exports.optionalText = exports.requiredText = exports.listOf = exports.objectWith = exports.isObject = exports.ValidationError = void 0;
    // Caller mistakes throw this; the RESTlet turns it into {error} without log.error noise.
    class ValidationError extends Error {
    }
    exports.ValidationError = ValidationError;
    const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
    exports.isObject = isObject;
    const objectWith = (value, allowedKeys, where) => {
        if (!(0, exports.isObject)(value))
            throw new ValidationError(`${where} must be a JSON object`);
        const unknownKeys = Object.keys(value).filter((key) => !allowedKeys.includes(key));
        if (unknownKeys.length > 0) {
            throw new ValidationError(`${where}: unknown key(s) ${unknownKeys.join(', ')} (allowed: ${allowedKeys.join(', ')})`);
        }
        return value;
    };
    exports.objectWith = objectWith;
    const listOf = (value, where, readItem) => {
        if ((0, exports.isMissing)(value))
            return [];
        if (!Array.isArray(value))
            throw new ValidationError(`${where} must be an array`);
        return value.map((item, index) => readItem(item, `${where}[${index}]`));
    };
    exports.listOf = listOf;
    const requiredText = (value, where, longest) => {
        const text = (0, exports.optionalText)(value, where, longest);
        if (text === undefined)
            throw new ValidationError(`${where} is required and must be a non-empty string`);
        return text;
    };
    exports.requiredText = requiredText;
    // An empty string counts as absent, so a definition read back from NetSuite can be sent as it is.
    const optionalText = (value, where, longest = Infinity) => {
        if ((0, exports.isMissing)(value) || value === '')
            return undefined;
        if (typeof value !== 'string')
            throw new ValidationError(`${where} must be a string, got ${JSON.stringify(value)}`);
        if (CONTROL_CHARACTERS.test(value))
            throw new ValidationError(`${where} contains control characters`);
        if (value.length > longest && !exports.UNREAD_TEXT.test(value))
            throw new ValidationError(`${where} is ${value.length} characters long; NetSuite allows ${longest}`);
        return value;
    };
    exports.optionalText = optionalText;
    const optionalFlag = (value, where) => {
        if ((0, exports.isMissing)(value))
            return undefined;
        if (typeof value !== 'boolean')
            throw new ValidationError(`${where} must be true or false, got ${JSON.stringify(value)}`);
        return value;
    };
    exports.optionalFlag = optionalFlag;
    const optionalInteger = (value, where, minimum, maximum) => {
        if ((0, exports.isMissing)(value))
            return undefined;
        if (typeof value !== 'number' || !Number.isInteger(value) || value < minimum || value > maximum) {
            throw new ValidationError(`${where} must be a whole number from ${minimum} to ${maximum}, got ${JSON.stringify(value)}`);
        }
        return value;
    };
    exports.optionalInteger = optionalInteger;
    const oneOf = (value, choices, where) => {
        const choice = choices.find((candidate) => candidate === value);
        if (choice === undefined) {
            throw new ValidationError(`${where} must be one of ${choices.join(', ')}, got ${JSON.stringify(value)}`);
        }
        return choice;
    };
    exports.oneOf = oneOf;
    const optionalOneOf = (value, choices, where) => (0, exports.isMissing)(value) ? undefined : (0, exports.oneOf)(value, choices, where);
    exports.optionalOneOf = optionalOneOf;
    const isMissing = (value) => value === undefined || value === null;
    exports.isMissing = isMissing;
    // What a translated text reads as when its translation collection was not sent along; see xml.ts.
    exports.UNREAD_TEXT = /^\[(custcollection\w+)\.\w+\]$/;
    // The longest texts NetSuite's own editor accepts.
    exports.LONGEST = { name: 50, description: 500, tabName: 200, chartTitle: 140, scriptId: 99 };
    // Drops keys whose value is undefined, so definitions compare and print cleanly.
    const compact = (value) => Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
    exports.compact = compact;
    // Makes something the first time it is asked for, and returns the same after that.
    const once = (make) => {
        let made;
        return () => {
            made ??= { result: make() };
            return made.result;
        };
    };
    exports.once = once;
    // The same text for the same content, whatever the order of the keys.
    const stableText = (value) => JSON.stringify(value, (_key, entry) => ((0, exports.isObject)(entry) ? Object.fromEntries(Object.keys(entry).sort().map((key) => [key, entry[key]])) : entry)) ?? 'undefined';
    exports.stableText = stableText;
    // What NetSuite throws is not an instance of Error, but has a message all the same.
    const messageOf = (error) => ((0, exports.isObject)(error) && typeof error.message === 'string' ? error.message : String(error));
    exports.messageOf = messageOf;
    // "An unexpected SuiteScript error has occurred", which says nothing about the cause.
    const isUnexpected = (error) => (0, exports.messageOf)(error).startsWith('An unexpected');
    exports.isUnexpected = isUnexpected;
    // eslint-disable-next-line no-control-regex
    const CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/;
});
