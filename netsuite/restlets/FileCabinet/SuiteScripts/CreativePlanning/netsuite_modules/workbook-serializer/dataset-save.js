/**
 * @NApiVersion 2.1
 * @NModuleScope SameAccount
 * Author: Creative Planning Business Services
 * Date: 12/31/2026
 * Version: 1.0
 * Description: Checks a dataset definition against the account, and creates the dataset with N/dataset.
 *   N/dataset cannot change a dataset, and saves some criteria wrongly without saying so. Those are
 *   refused here; SDF handles both (see dataset-native.ts).
 */
define(["require", "exports", "N/runtime", "./conditions.js", "./dataset-definition.js", "./dataset-info.js", "./draft-query.js", "./stored-criteria.js", "./validation.js"], function (require, exports, runtime, conditions_js_1, dataset_definition_js_1, dataset_info_js_1, draft_query_js_1, stored_criteria_js_1, validation_js_1) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.checkCriteria = exports.createDataset = void 0;
    const createDataset = (definition, where = 'dataset') => {
        const { types, notes } = (0, exports.checkCriteria)(definition, where);
        const problems = savedWrongly(definition, types);
        if (problems.length > 0) {
            throw new validation_js_1.ValidationError(`SuiteScript cannot save this dataset as written: ${problems.join('; ')}. Deploy it with SDF instead; {"build":{"dataset":…}} returns its XML`);
        }
        (0, dataset_info_js_1.typesOf)(definition.type, definition.columns, `${where}.columns`);
        const { id, name, description } = definition;
        return { id: (0, dataset_definition_js_1.buildDatasetToSave)(definition).save((0, validation_js_1.compact)({ name, description, id: isDatasetId(id) ? id : undefined })).id, notes };
    };
    exports.createDataset = createDataset;
    // Names the condition that is wrong and why, as far as that can be told; NetSuite has the last word. One that the saved
    // dataset already has stays as it is stored, also if it could not be made here.
    const checkCriteria = ({ type, criteria }, where = 'dataset', saved) => {
        const given = criteria ? (0, dataset_definition_js_1.fieldConditions)(criteria) : [];
        if (!criteria || given.length === 0)
            return { types: [], notes: [] };
        const conditions = given.map(dataset_definition_js_1.withNamesAsFormula);
        const types = (0, dataset_info_js_1.typesOf)(type, conditions, `${where}.criteria`);
        const known = saved?.criteria ? (0, dataset_definition_js_1.fieldConditions)(saved.criteria).map(validation_js_1.stableText) : [];
        conditions.forEach((condition, index) => {
            if (known.includes((0, validation_js_1.stableText)(given[index])))
                return;
            const place = `${where}.criteria: ${subjectOf(condition)}`;
            if (condition.compare === 'consolidated' && !types[index].stored?.consolidable)
                throw new validation_js_1.ValidationError(`${place}: NetSuite cannot consolidate this field, so leave out "compare"`);
            (0, stored_criteria_js_1.checkCondition)(condition, types[index], condition, place);
        });
        try {
            const obstacle = (0, draft_query_js_1.proveCriteria)(type, criteria);
            return { types, notes: obstacle === undefined ? [] : [`NetSuite cannot run this dataset for now: ${obstacle}`] };
        }
        catch (error) {
            throw new validation_js_1.ValidationError(`${where}.criteria: NetSuite cannot run them: ${(0, validation_js_1.messageOf)(error)}`);
        }
    };
    exports.checkCriteria = checkCriteria;
    const savedWrongly = (definition, types) => {
        const conditions = definition.criteria ? (0, dataset_definition_js_1.fieldConditions)(definition.criteria) : [];
        const problems = conditions.flatMap((condition, index) => {
            const subject = subjectOf(condition);
            return [
                ...(types[index].kind === 'duration' && condition.values.length > 0 ? [`the limit on ${subject} would become 0:00 in the UI`] : []),
                ...(condition.values.some((value) => typeof value === 'number' && !Number.isInteger(value)) ? [`the decimal limit on ${subject} would be blank in the UI`] : []),
                ...(condition.values.some(conditions_js_1.isGroup) ? [`it cannot compare ${subject} with a group such as "me"`] : []),
            ];
        });
        return [
            ...problems,
            ...(definition.sharedWithAll ? ['it cannot share the dataset'] : []),
            ...(definition.owner === undefined || definition.owner === Number(runtime.getCurrentUser().id) ? [] : ['the owner is always the user who runs it']),
        ];
    };
    const subjectOf = ({ field, formula }) => field ?? formula ?? '';
    const isDatasetId = (id) => id !== undefined && dataset_definition_js_1.DATASET_ID.test(id);
});
