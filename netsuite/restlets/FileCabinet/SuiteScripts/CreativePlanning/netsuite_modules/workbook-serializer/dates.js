/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Dates for datasets and workbooks. Callers always write ISO dates; NetSuite wants the
 *   account's own format in N/dataset, milliseconds in stored pivots and ISO text in stored tables.
 */
define(["require", "exports", "N/format", "N/query", "./validation.js"], function (require, exports, format, query, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.createRelativeDate = exports.relativeUnitForCode = exports.relativeUnitCode = exports.isSinglePeriod = exports.createPeriod = exports.periodNameForCode = exports.periodCode = exports.rangeNameForCode = exports.rangeCode = exports.rangeByName = exports.accountTextToIso = exports.isoToAccountText = exports.dayAfter = exports.storedMsToIsoDateTime = exports.storedMsToIsoDate = exports.isoToStoredMs = exports.isIsoDateTime = exports.isIsoDate = void 0;
    const isIsoDate = (value) => typeof value === 'string' && ISO_DATE.test(value) && isRealMoment(value);
    exports.isIsoDate = isIsoDate;
    const isIsoDateTime = (value) => typeof value === 'string' && ISO_DATE_TIME.test(value) && isRealMoment(value);
    exports.isIsoDateTime = isIsoDateTime;
    // Stored pivots keep a date as midnight UTC of that day, and a date with time as if the wall-clock time were UTC.
    const isoToStoredMs = (iso) => {
        const [year, month, day, hours, minutes, seconds] = isoParts(iso);
        return Date.UTC(year, month - 1, day, hours, minutes, seconds);
    };
    exports.isoToStoredMs = isoToStoredMs;
    const storedMsToIsoDate = (ms) => new Date(ms).toISOString().slice(0, 10);
    exports.storedMsToIsoDate = storedMsToIsoDate;
    const storedMsToIsoDateTime = (ms) => new Date(ms).toISOString().slice(0, 19);
    exports.storedMsToIsoDateTime = storedMsToIsoDateTime;
    const dayAfter = (isoDate) => (0, exports.storedMsToIsoDate)((0, exports.isoToStoredMs)(isoDate) + MS_PER_DAY);
    exports.dayAfter = dayAfter;
    // N/dataset and N/query compare dates as text in the account's (or user's) format. The time is written
    // apart from the date, because N/format shifts a DATETIME to the user's time zone.
    const isoToAccountText = (iso) => {
        const [year, month, day, hours, minutes, seconds] = isoParts(iso);
        const moment = new Date(year, month - 1, day, hours, minutes, seconds);
        const date = format.format({ value: moment, type: format.Type.DATE });
        if ((0, exports.isIsoDate)(iso))
            return date;
        const time = String(format.format({ value: moment, type: format.Type.TIMEOFDAY }));
        return `${date} ${seconds === 0 ? time : time.replace(/^\d+:\d+/, (clock) => `${clock}:${twoDigits(seconds)}`)}`;
    };
    exports.isoToAccountText = isoToAccountText;
    const accountTextToIso = (text) => {
        const [, dateText = text, hours, minutes, seconds = '00', half] = ACCOUNT_DATE_TIME.exec(text) ?? [];
        const date = parseAccountDate(dateText);
        if (!date)
            return text;
        const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(twoDigits).join('-');
        if (hours === undefined)
            return day;
        const hour = half ? (Number(hours) % 12) + (/^p/i.test(half) ? 12 : 0) : Number(hours);
        return `${day}T${twoDigits(hour)}:${minutes}:${seconds}`;
    };
    exports.accountTextToIso = accountTextToIso;
    // Relative ranges have a readable name (THIS_FISCAL_YEAR) in N/query and a short code (TFY) in stored workbooks.
    // A code that N/query does not know has no name.
    const rangeByName = (name, where) => pickByName(relativeRanges(), name, where, 'a relative date range');
    exports.rangeByName = rangeByName;
    const rangeCode = (name, where) => String((0, exports.rangeByName)(name, where).dateId);
    exports.rangeCode = rangeCode;
    const rangeNameForCode = (code) => nameWith(relativeRanges(), (range) => String(range.dateId) === code);
    exports.rangeNameForCode = rangeNameForCode;
    const periodCode = (name, where) => pickByName(periodCodes(), name, where, 'a relative accounting period');
    exports.periodCode = periodCode;
    const periodNameForCode = (code) => nameWith(periodCodes(), (candidate) => candidate === code);
    exports.periodNameForCode = periodNameForCode;
    const createPeriod = (name, edge, withAdjustments) => {
        const options = { code: (0, exports.periodCode)(name, 'period'), type: edge.toUpperCase(), adjustment: withAdjustments ? 'ALL' : 'NOT_LAST' };
        if (!isPeriodOptions(options))
            throw new Error('unreachable');
        return query.createPeriod(options);
    };
    exports.createPeriod = createPeriod;
    // These stand for one period, so their first and last period are the same.
    const isSinglePeriod = (name) => SINGLE_PERIODS.includes(name);
    exports.isSinglePeriod = isSinglePeriod;
    // "30 days ago": a unit such as DAYS_AGO and a number of them.
    const relativeUnitCode = (name, where) => pickByName(relativeUnits(), name, where, 'a relative date unit');
    exports.relativeUnitCode = relativeUnitCode;
    const relativeUnitForCode = (code) => nameWith(relativeUnits(), (candidate) => candidate === code);
    exports.relativeUnitForCode = relativeUnitForCode;
    const createRelativeDate = (unit, count) => {
        const options = { dateId: (0, exports.relativeUnitCode)(unit, 'relative'), value: count };
        if (!isRelativeDateOptions(options))
            throw new Error('unreachable');
        return query.createRelativeDate(options);
    };
    exports.createRelativeDate = createRelativeDate;
    const pickByName = (table, name, where, what) => {
        const entry = Object.keys(table).includes(name) ? table[name] : undefined;
        if (entry !== undefined)
            return entry;
        const parts = name.split('_').filter((part) => part.length > 3);
        const similar = Object.keys(table).filter((candidate) => parts.some((part) => candidate.includes(part)));
        throw new validation_js_1.ValidationError(`${where}: ${JSON.stringify(name)} is not ${what}${similar.length > 0 ? ` (similar: ${similar.slice(0, 12).join(', ')})` : ''}`);
    };
    const nameWith = (table, matches) => Object.keys(table).find((name) => matches(table[name]));
    // The typings call this an enum of numbers, but at run time it is a table of RelativeDate objects.
    const relativeRanges = () => tableOf(query.RelativeDateRange, isRelativeDate);
    const periodCodes = () => codesOf('PeriodCode');
    const relativeUnits = () => codesOf('DateId');
    const codesOf = (tableName) => {
        const queryModule = query;
        return tableOf((0, validation_js_1.isObject)(queryModule) ? queryModule[tableName] : null, (value) => typeof value === 'string');
    };
    const tableOf = (value, isEntry) => {
        const table = {};
        if ((0, validation_js_1.isObject)(value)) {
            Object.keys(value).forEach((name) => {
                const entry = value[name];
                if (isEntry(entry))
                    table[name] = entry;
            });
        }
        return table;
    };
    // The typings declare these options as numeric enums; NetSuite's values are texts.
    const isPeriodOptions = (value) => (0, validation_js_1.isObject)(value) && typeof value.code === 'string';
    const isRelativeDateOptions = (value) => (0, validation_js_1.isObject)(value) && typeof value.dateId === 'string';
    const isRelativeDate = (value) => (0, validation_js_1.isObject)(value) && 'dateId' in value;
    // Not February 30 or 25 o'clock.
    const isRealMoment = (iso) => {
        const [year, month, day, hours, minutes, seconds] = isoParts(iso);
        const probe = new Date(Date.UTC(year, month - 1, day));
        return probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day && hours < 24 && minutes < 60 && seconds < 60;
    };
    const isoParts = (iso) => {
        const matched = ISO_DATE.exec(iso) ?? ISO_DATE_TIME.exec(iso);
        if (!matched)
            throw new validation_js_1.ValidationError(`${JSON.stringify(iso)} is not a date (use 2026-01-31, or 2026-01-31T13:00 with a time)`);
        return [1, 2, 3, 4, 5, 6].map((index) => Number(matched[index] ?? 0));
    };
    const parseAccountDate = (text) => {
        try {
            const parsed = format.parse({ value: text, type: format.Type.DATE });
            return parsed instanceof Date && !Number.isNaN(parsed.getTime()) ? parsed : null;
        }
        catch {
            return null;
        }
    };
    const twoDigits = (value) => String(value).padStart(2, '0');
    const SINGLE_PERIODS = [
        'THIS_PERIOD', 'LAST_PERIOD', 'PERIOD_BEFORE_LAST', 'LAST_PERIOD_ONE_FISCAL_QUARTER_AGO', 'LAST_PERIOD_ONE_FISCAL_YEAR_AGO', 'SAME_PERIOD_LAST_FISCAL_QUARTER', 'SAME_PERIOD_LAST_FY',
    ];
    const MS_PER_DAY = 86400000;
    const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
    const ISO_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
    const ACCOUNT_DATE_TIME = /^(.*\S)\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]\.?m\.?)?$/i;
});
