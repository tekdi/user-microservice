// One EXISTS per custom-field filter, so the list query filters inside the DB instead of
// receiving every matching userId as a bind parameter (an IN list of ~18k ids took 34-61s).
// Same matching rules as filterUserUsingCustomFieldsUncached: field name + context, value overlap.
export function buildCustomFieldExists(
  context: string,
  filters: Record<string, any>,
  idColumn: string
): { sql: string; params: Record<string, any> } {
  const params: Record<string, any> = { cfCtx: context };
  const clauses = Object.entries(filters).map(([fieldName, fieldValues], i) => {
    params[`cfName${i}`] = fieldName;
    params[`cfVals${i}`] = Array.isArray(fieldValues) ? fieldValues : [fieldValues];
    return `EXISTS (
      SELECT 1 FROM "FieldValues" cfv${i}
      JOIN "Fields" cff${i} ON cff${i}."fieldId" = cfv${i}."fieldId"
      WHERE cfv${i}."itemId" = ${idColumn}
        AND cfv${i}."value" && ARRAY[:...cfVals${i}]
        AND cff${i}."name" = :cfName${i}
        AND (cff${i}.context IN (:cfCtx, 'NULL', 'null', '') OR cff${i}.context IS NULL)
    )`;
  });
  return { sql: clauses.join(" AND "), params };
}
