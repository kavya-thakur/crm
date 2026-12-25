"use client";

import { useState, type ReactNode } from "react";
import { Controller, type Control, type FieldValues, type Path, type UseFormRegister } from "react-hook-form";
import { useQuery } from "@tanstack/react-query";
import { IconSettings } from "@tabler/icons-react";

import { api } from "@/lib/api/client";
import { Select, type SelectOption } from "@/components/Select";
import type { DataColumn, EditConfig } from "@/components/DataTable";
import type { BulkField } from "@/components/ListPage";
import { controlClassName, renderMultiSelectControl, renderSelectControl, shortList, toList, type FilterFieldDef } from "@/components/FilterPanel";
import { formatDate } from "@/lib/utils/format";
import { FormFieldRow, FormSection } from "./FullPageForm";

export type CustomFieldType = "TEXT" | "NUMBER" | "DATE" | "SELECT" | "BOOLEAN" | "AGENT";

// Is a custom field being saved with the value it already has? null, undefined and
// "not set" all count as the same empty value.
export function isSameFieldValue(next: unknown, current: unknown) {
    return (next ?? null) === (current ?? null);
}

export interface AgentOption {
    id: number;
    name: string;
}

export interface CustomFieldDef {
    id: number;
    entity: string;
    key: string;
    label: string;
    type: CustomFieldType;
    options: string[] | null;
    group: string | null;
    required: boolean;
    showInFilter: boolean;
    showInList: boolean;
    order: number;
}

export function useCustomFields(entity: "lead" | "deal" | "contact") {
    return useQuery({
        queryKey: ["customFields", entity],
        queryFn: () =>
            api.get<{ data: CustomFieldDef[] }>("/custom-fields", { params: { entity } }).then((res) => res.data.data),
    });
}

// Clusters fields under their group heading, in order of first appearance;
// ungrouped fields fall under "Other" (dropped entirely if nothing's ungrouped).
export function groupCustomFields(fields: CustomFieldDef[]): { group: string; fields: CustomFieldDef[] }[] {
    const groups: { group: string; fields: CustomFieldDef[] }[] = [];

    for (const field of fields) {
        const name = field.group?.trim() || "Other";
        const existing = groups.find((g) => g.group === name);
        if (existing) existing.fields.push(field);
        else groups.push({ group: name, fields: [field] });
    }

    return groups;
}

// ---------------------------------------------------------------------------
// Turns a custom field definition into a FilterFieldDef, for any filters
// shape with an optional `customFields` bag. Reusable once Deals/Contacts
// grow custom fields of their own — nothing here is Leads-specific.
// ---------------------------------------------------------------------------

export function createCustomFilterField<TFilters extends { customFields?: Record<string, unknown> }>(
    def: CustomFieldDef,
    context?: { agents?: AgentOption[] },
): FilterFieldDef<TFilters> {
    function setValue(filters: TFilters, value: unknown): Partial<TFilters> {
        const next = { ...filters.customFields };
        if (value === undefined) delete next[def.key];
        else next[def.key] = value;
        return { customFields: Object.keys(next).length > 0 ? next : undefined } as Partial<TFilters>;
    }

    return {
        // prefixed so a custom field can't collide with a built-in filter's key
        key: `custom_${def.key}`,
        label: def.label,
        isActive: (filters) => filters.customFields?.[def.key] !== undefined,
        clear: (filters) => setValue(filters, undefined),
        renderControl: (filters, onChange) => {
            const value = filters.customFields?.[def.key];
            const commit = (next: unknown) => onChange(setValue(filters, next));

            if (def.type === "SELECT") {
                return renderMultiSelectControl(
                    toList(value as string | string[] | undefined),
                    commit,
                    (def.options ?? []).map((option) => ({ value: option, label: option })),
                    `Any ${def.label.toLowerCase()}`,
                );
            }

            if (def.type === "BOOLEAN") {
                return renderSelectControl(
                    value === undefined ? undefined : value ? "true" : "false",
                    (next) => commit(next === undefined ? undefined : next === "true"),
                    [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
                    "Any",
                );
            }

            if (def.type === "AGENT") {
                return renderMultiSelectControl(
                    toList(value as number | number[] | undefined),
                    commit,
                    (context?.agents ?? []).map((agent) => ({ value: agent.id, label: agent.name })),
                    `Any ${def.label.toLowerCase()}`,
                );
            }

            if (def.type === "NUMBER") {
                return (
                    <input
                        type="number"
                        value={(value as number | string | undefined) ?? ""}
                        onChange={(e) => commit(e.target.value === "" ? undefined : Number(e.target.value))}
                        className={controlClassName}
                    />
                );
            }

            if (def.type === "DATE") {
                return (
                    <input
                        type="date"
                        value={value ? String(value).slice(0, 10) : ""}
                        onChange={(e) => commit(e.target.value || undefined)}
                        className={controlClassName}
                    />
                );
            }

            return <CustomTextControl value={value as string | undefined} onChange={commit} />;
        },
        renderChip: (filters) => {
            const value = filters.customFields?.[def.key];
            if (value === undefined) return null;
            if (def.type === "BOOLEAN") return `${def.label}: ${value ? "Yes" : "No"}`;
            if (def.type === "AGENT") {
                const names = toList(value).map((id) => context?.agents?.find((agent) => agent.id === Number(id))?.name ?? "Agent");
                return `${def.label}: ${shortList(names)}`;
            }
            return `${def.label}: ${shortList(toList(value).map(String))}`;
        },
    };
}

// Commits on blur/Enter rather than every keystroke, same as the built-in
// text filters — avoids refetching the list on every character typed.
function CustomTextControl({ value, onChange }: { value?: string; onChange: (value: string | undefined) => void }) {
    const [draft, setDraft] = useState(value ?? "");
    // the filter changed from outside (cleared, a saved view picked): show that, during render
    // rather than in an effect, so there's no extra render with the old text
    const [shown, setShown] = useState(value);
    if (value !== shown) {
        setShown(value);
        setDraft(value ?? "");
    }

    return (
        <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => onChange(draft.trim() || undefined)}
            onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
            className={controlClassName}
        />
    );
}

// ---------------------------------------------------------------------------
// Turns a custom field definition into a table column, for any record shape
// that exposes its custom field values.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Renders a record's custom fields as grouped form sections, for any New-X
// dialog built on FullPageForm + react-hook-form. Shared across Lead/Deal/
// Contact rather than copy-pasted a third time.
// ---------------------------------------------------------------------------

const inputClassName =
    "h-8 w-full rounded-lg border border-line bg-surface px-2 outline-none placeholder:text-light focus:border-accent focus:ring-3 focus:ring-accent-soft";

export function CustomFieldsFormSection<T extends FieldValues>({
    fields,
    register,
    control,
    agents,
}: {
    fields: CustomFieldDef[];
    register: UseFormRegister<T>;
    control: Control<T>;
    agents?: AgentOption[];
}) {
    if (fields.length === 0) return null;

    return (
        <>
            {groupCustomFields(fields).map(({ group, fields }) => (
                <FormSection key={group} title={group}>
                    {fields.map((field) => (
                        <FormFieldRow key={field.id} icon={IconSettings} label={field.label} required={field.required}>
                            <CustomFieldInput field={field} register={register} control={control} agents={agents} />
                        </FormFieldRow>
                    ))}
                </FormSection>
            ))}
        </>
    );
}

// react-hook-form supports dynamic nested paths like "customFields.budget_range"
// even though the schema only knows `customFields` as a loose record,
// so the path is cast to the form's own type once, here.
function CustomFieldInput<T extends FieldValues>({
    field,
    register,
    control,
    agents,
}: {
    field: CustomFieldDef;
    register: UseFormRegister<T>;
    control: Control<T>;
    agents?: AgentOption[];
}) {
    const name = `customFields.${field.key}` as Path<T>;

    if (field.type === "AGENT") {
        return (
            <Controller
                name={name}
                control={control}
                render={({ field: controllerField }) => (
                    <Select
                        value={controllerField.value === undefined ? undefined : String(controllerField.value)}
                        onChange={(value) => controllerField.onChange(value === undefined ? undefined : Number(value))}
                        placeholder="Select..."
                        options={agents?.map((agent) => ({ value: String(agent.id), label: agent.name })) ?? []}
                    />
                )}
            />
        );
    }

    if (field.type === "SELECT") {
        return (
            <Controller
                name={name}
                control={control}
                render={({ field: controllerField }) => (
                    <Select
                        value={controllerField.value as string | undefined}
                        onChange={controllerField.onChange}
                        placeholder="Select..."
                        options={(field.options ?? []).map((option) => ({ value: option, label: option }))}
                    />
                )}
            />
        );
    }

    if (field.type === "BOOLEAN") {
        return (
            <Controller
                name={name}
                control={control}
                render={({ field: controllerField }) => (
                    <Select
                        value={controllerField.value === undefined ? undefined : controllerField.value ? "true" : "false"}
                        onChange={(value) => controllerField.onChange(value === undefined ? undefined : value === "true")}
                        placeholder="Select..."
                        options={[{ value: "true", label: "Yes" }, { value: "false", label: "No" }]}
                    />
                )}
            />
        );
    }

    if (field.type === "NUMBER") {
        return (
            <input
                type="number"
                required={field.required}
                {...register(name, { setValueAs: (value: string) => (value === "" ? undefined : Number(value)) })}
                className={inputClassName}
            />
        );
    }

    if (field.type === "DATE") {
        return <input type="date" required={field.required} {...register(name)} className={inputClassName} />;
    }

    return <input type="text" required={field.required} {...register(name)} className={inputClassName} />;
}

// A custom field as a table column (and board card field). With `onUpdate` it's editable
// in place like the built-in columns: the same PUT, sending just this one field.
export function createCustomColumn<TRecord>(
    def: CustomFieldDef,
    getCustomFields: (record: TRecord) => Record<string, unknown> | null,
    context?: { agents?: AgentOption[]; onUpdate?: (record: TRecord, changes: Record<string, unknown>) => void },
): DataColumn<TRecord> {
    const valueOf = (record: TRecord) => {
        const value = getCustomFields(record)?.[def.key];
        return value === undefined || value === null || value === "" ? null : value;
    };
    const onUpdate = context?.onUpdate;
    const save = (record: TRecord, value: unknown) => onUpdate?.(record, { customFields: { [def.key]: value } });

    let edit: EditConfig<TRecord> | undefined;

    if (onUpdate && (def.type === "TEXT" || def.type === "NUMBER" || def.type === "DATE")) {
        edit = {
            type: def.type === "TEXT" ? "text" : def.type === "NUMBER" ? "number" : "date",
            // dates are stored as full timestamps; the date input wants just the day
            getValue: (record: TRecord) => {
                const value = valueOf(record);
                return value === null ? null : def.type === "DATE" ? String(value).slice(0, 10) : (value as string | number);
            },
            onSave: (record: TRecord, value: string | number | null) => save(record, value),
        };
    }

    // the picker types: their options, as strings the way the app's Select takes them
    const choices: SelectOption[] | null =
        def.type === "SELECT"
            ? (def.options ?? []).map((option) => ({ value: option, label: option }))
            : def.type === "BOOLEAN"
              ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }]
              : def.type === "AGENT" && context?.agents
                ? context.agents.map((agent) => ({ value: String(agent.id), label: agent.name }))
                : null;

    if (onUpdate && choices) {
        edit = {
            type: "select",
            // an optional field can be emptied again
            options: def.required ? choices : [{ value: "", label: "Empty" }, ...choices],
            getValue: (record) => {
                const value = valueOf(record);
                return value === null ? undefined : String(value);
            },
            onSave: (record, value) =>
                save(record, !value ? null : def.type === "BOOLEAN" ? value === "true" : def.type === "AGENT" ? Number(value) : value),
        };
    }

    return {
        key: `custom_${def.key}`,
        label: def.label,
        icon: IconSettings,
        width: 160,
        edit,
        cell: (record: TRecord): ReactNode => {
            const value = getCustomFields(record)?.[def.key];
            if (value === undefined || value === null || value === "") return null;
            if (def.type === "BOOLEAN") return value ? "Yes" : "No";
            if (def.type === "DATE") return formatDate(String(value));
            if (def.type === "AGENT") return context?.agents?.find((agent) => agent.id === Number(value))?.name ?? "—";
            return String(value);
        },
    };
}

// Custom fields as bulk-edit choices: each one sends { customFields: { key: value } },
// which the bulk route merges into every selected record's own custom fields
export function customBulkFields(defs: CustomFieldDef[], agents?: AgentOption[]): BulkField[] {
    return defs.flatMap((def): BulkField[] => {
        const base = { key: `custom_${def.key}`, label: def.label, clearable: !def.required };
        const send = (value: unknown) => ({ customFields: { [def.key]: value } });

        switch (def.type) {
            case "TEXT":
            case "DATE":
                return [{ ...base, type: def.type === "TEXT" ? "text" : "date", toChanges: (value) => send(value || null) }];
            case "NUMBER":
                return [{ ...base, type: "number", toChanges: (value) => send(value === "" ? null : Number(value)) }];
            case "SELECT":
                return [{ ...base, type: "select", options: (def.options ?? []).map((option) => ({ value: option, label: option })), toChanges: (value) => send(value || null) }];
            case "BOOLEAN":
                return [
                    {
                        ...base,
                        type: "select",
                        options: [{ value: "true", label: "Yes" }, { value: "false", label: "No" }],
                        toChanges: (value) => send(value === "" ? null : value === "true"),
                    },
                ];
            case "AGENT":
                // without the team list there's nothing to pick from
                return agents
                    ? [{ ...base, type: "select", options: agents.map((agent) => ({ value: String(agent.id), label: agent.name })), toChanges: (value) => send(value ? Number(value) : null) }]
                    : [];
        }
    });
}
