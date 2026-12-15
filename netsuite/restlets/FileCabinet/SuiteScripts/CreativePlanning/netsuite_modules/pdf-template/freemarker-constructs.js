define(["require", "exports"], function (require, exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.findConstructs = exports.interpolationsInStrings = exports.codeSegments = exports.rewriteConstructCode = void 0;
    const STRING_LITERAL = /("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/;
    const CONSTRUCT_OPENER = /<#--|<\/?#|<\/?@|\[\/?[#@]|\$\{/g;
    const CONSTRUCT_CLOSERS = { directive: '>', macro: '>', squareTag: ']', interpolation: '}' };
    /** Applies `transform` to the code of matching FreeMarker constructs, leaving their string literals and all other text unchanged. */
    const rewriteConstructCode = (source, applies, transform) => {
        let rewritten = '';
        let copiedUpTo = 0;
        for (const construct of (0, exports.findConstructs)(source)) {
            if (!applies(construct.kind))
                continue;
            const parts = source.slice(construct.start, construct.end).split(STRING_LITERAL);
            rewritten += source.slice(copiedUpTo, construct.start) + parts.map((part, index) => (index % 2 === 0 ? transform(part) : part)).join('');
            copiedUpTo = construct.end;
        }
        return rewritten + source.slice(copiedUpTo);
    };
    exports.rewriteConstructCode = rewriteConstructCode;
    const codeSegments = (constructText) => constructText.split(STRING_LITERAL).filter((_part, index) => index % 2 === 0);
    exports.codeSegments = codeSegments;
    /** The code of the `${…}` interpolations inside a construct's string literals, which FreeMarker evaluates too. */
    const interpolationsInStrings = (constructText) => constructText
        .split(STRING_LITERAL)
        .filter((_part, index) => index % 2 === 1)
        .flatMap((literal) => [...literal.matchAll(/\$\{([^}]*)\}/g)].flatMap((interpolation) => (0, exports.codeSegments)(interpolation[1])));
    exports.interpolationsInStrings = interpolationsInStrings;
    /**
     * FreeMarker tags, macro calls, square-bracket tags, interpolations and comments, in order. A tag ends
     * at its closer only outside string literals and brackets, as FreeMarker reads `<#if (x > 0)>`.
     */
    const findConstructs = (source) => {
        const constructs = [];
        const opener = new RegExp(CONSTRUCT_OPENER.source, 'g');
        for (let match = opener.exec(source); match !== null; match = opener.exec(source)) {
            const kind = constructKindOf(match[0]);
            const end = kind === 'comment'
                ? endOfComment(source, match.index)
                : endOfTag(source, match.index + match[0].length, CONSTRUCT_CLOSERS[kind]);
            constructs.push({ kind, start: match.index, end });
            opener.lastIndex = end;
        }
        return constructs;
    };
    exports.findConstructs = findConstructs;
    const constructKindOf = (openerText) => {
        if (openerText === '<#--')
            return 'comment';
        if (openerText === '${')
            return 'interpolation';
        if (openerText.startsWith('['))
            return 'squareTag';
        return openerText.includes('@') ? 'macro' : 'directive';
    };
    const endOfComment = (source, start) => {
        const close = source.indexOf('-->', start + '<#--'.length);
        return close === -1 ? source.length : close + '-->'.length;
    };
    const endOfTag = (source, from, closer) => {
        let depth = 0;
        let quote = null;
        for (let position = from; position < source.length; position++) {
            const character = source[position];
            if (quote !== null) {
                if (character === '\\')
                    position++;
                else if (character === quote)
                    quote = null;
            }
            else if (character === '"' || character === '\'') {
                quote = character;
            }
            else if (depth === 0 && character === closer) {
                return position + 1;
            }
            else if ('([{'.includes(character)) {
                depth++;
            }
            else if (')]}'.includes(character)) {
                depth = Math.max(0, depth - 1);
            }
        }
        return source.length;
    };
});
