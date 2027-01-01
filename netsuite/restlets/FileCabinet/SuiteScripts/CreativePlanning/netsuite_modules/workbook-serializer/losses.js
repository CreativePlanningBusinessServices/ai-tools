/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: What NetSuite has stored and a definition cannot say. Readers note it, and writers refuse
 *   to drop it unless they are told to; then they list what they dropped.
 */
define(["require", "exports", "./validation.js"], function (require, exports, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.refuseLosses = exports.isNoted = exports.addLoss = exports.noteLoss = exports.noLosses = exports.NotCovered = void 0;
    // Readers throw this; noteLoss() records it and leaves that part out.
    class NotCovered extends Error {
    }
    exports.NotCovered = NotCovered;
    const noLosses = () => ({ texts: [], parts: [] });
    exports.noLosses = noLosses;
    const noteLoss = (losses, what, read, part, aspect) => {
        try {
            return read();
        }
        catch (error) {
            if (!(error instanceof NotCovered))
                throw error;
            (0, exports.addLoss)(losses, `${what}: ${error.message}`, part, aspect);
            return undefined;
        }
    };
    exports.noteLoss = noteLoss;
    const addLoss = (losses, text, part, aspect) => {
        losses.texts.push(text);
        if (part)
            losses.parts.push({ part, aspect });
    };
    exports.addLoss = addLoss;
    const isNoted = ({ parts }, part, aspect) => parts.some((noted) => noted.part === part && noted.aspect === aspect);
    exports.isNoted = isNoted;
    const refuseLosses = (change, losses, { acceptLosses, dropped }) => {
        if (losses.length === 0)
            return;
        if (!acceptLosses) {
            throw new validation_js_1.ValidationError(`${change} would drop parts that a definition cannot say: ${losses.join('; ')}. Leave it as it was read, change it in the UI, or pass "acceptLosses": true`);
        }
        dropped.push(...losses.map((loss) => `${change}: ${loss}`));
    };
    exports.refuseLosses = refuseLosses;
});
