import { z } from "zod";
import { capitalizeFirst, capitalizeIfPresent, dbIdSchema, hasAnyField, idParamSchema, optionalEmail, requiredPhone, optionalText, paginationSchema, requiredText, assigneesParamSchema, peopleParamSchema } from "./common";

export const createContactSchema = z.object({
    name: requiredText(200).transform(capitalizeFirst),
    email: optionalEmail,
    phone: requiredPhone,
    jobTitle: optionalText(150).transform(capitalizeIfPresent),
    description: optionalText(5000),
    companyId: dbIdSchema.nullable().optional(),
    // or the company by its name, as the company picker gives it: found (or made); empty = none
    companyName: optionalText(200),
    // omitted = assign to the creator, null = create unassigned
    assignedToId: dbIdSchema.nullable().optional(),
    // keyed by CustomFieldDefinition.key; checked against the org's actual
    // definitions in the route, not here (this schema doesn't know them)
    customFields: z.record(z.string(), z.unknown()).optional(),
});

// Assignment is excluded: it goes through /assign, which checks the agent
export const updateContactSchema = createContactSchema
    .omit({ assignedToId: true })
    .partial()
    .refine(hasAnyField, "Provide at least one field to update");

// What bulk edit can set on many contacts at once (name, email and phone are each contact's own)
export const bulkContactChangesSchema = createContactSchema
    .pick({ jobTitle: true, companyName: true, customFields: true })
    .partial()
    .refine(hasAnyField, "Pick a field to change");

export const listContactsQuerySchema = paginationSchema.extend({
    search: z.string().trim().max(100).optional(),
    companyId: idParamSchema.optional(),
    // the companies they're at, by name (the list's Company filter), or "none" for no company:
    // one name, or a JSON list of them (a name can have a comma in it)
    company: z
        .string()
        .transform((value) => {
            try {
                const names: unknown = JSON.parse(value);
                return Array.isArray(names) ? names : [value];
            } catch {
                return [value];
            }
        })
        .pipe(z.array(z.string().trim().max(200)).max(100))
        .optional(),
    // who created it / who changed it last: "me" and users' ids, one or several
    createdBy: peopleParamSchema.optional(),
    updatedBy: peopleParamSchema.optional(),
    // when it was last changed, a day each
    updatedFrom: z.iso.date().optional(),
    updatedTo: z.iso.date().optional(),
    assignedTo: assigneesParamSchema.optional(),
    createdFrom: z.iso.date().optional(),
    createdTo: z.iso.date().optional(),
    // a JSON-encoded { [customFieldKey]: value } object — parsed in the route,
    // since what counts as valid depends on this org's field definitions
    customFields: z.string().optional(),
    sortBy: z
        .enum(["name", "email", "createdAt", "updatedAt"])
        .default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
    // "csv": the whole filtered list as a download; "ids": just the ids of every match,
    // for "select all" bulk actions
    format: z.enum(["csv", "ids"]).optional(),
});

export type CreateContactInput = z.infer<typeof createContactSchema>;
export type UpdateContactInput = z.infer<typeof updateContactSchema>;
export type ListContactsQuery = z.infer<typeof listContactsQuerySchema>;