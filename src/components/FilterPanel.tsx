"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    IconAdjustmentsHorizontal,
    IconCheck,
    IconChevronLeft,
    IconEye,
    IconEyeOff,
    IconFilter,
    IconGripVertical,
    IconLayoutColumns,
    IconProgress,
    IconSettings,
    IconX,
} from "@tabler/icons-react";

import { api, errorMessage } from "@/lib/api/client";
import { toast } from "@/components/Toast";
import { MultiSelect, Select } from "@/components/Select";
import { Dropdown, MenuItem } from "./Dropdown";
import { FilterChip } from "./ListPage";

/**
 * Shared filter UI for an entity list page (Leads, Deals, Contacts): a
 * "Filter" button that opens a panel with saved filters on the left, the
 * active filter rows (drag to reorder, click to add more) on the right, and
 * a "Manage fields" tab for showing/hiding table columns.
 *
 * Each page supplies its own field definitions (how a field reads/writes its
 * slice of the filters object and renders its own control) and column list;
 * this component only owns the panel chrome, dragging, and saved-filter CRUD.
 */

// ---------------------------------------------------------------------------
// Visibility + order for a set of items, kept in this browser only, not
// synced to a server — a per-device layout preference, not data worth
// sharing. Used for both table columns ("Manage fields" → Columns) and
// filter fields ("Manage fields" → Filters): both are just "which of these
// named things show, and in what order."
// ---------------------------------------------------------------------------

export interface ColumnDef {
    key: string;
    label: string;
    /** starting pixel width for a resizable table column; ignored elsewhere */
    width?: number;
    /** off until someone turns it on in Options: a column that's empty for most records */
    hiddenByDefault?: boolean;
}

interface StoredColumnPrefs {
    order: string[];
    hidden: string[];
}

export function useColumnPrefs(storageKey: string, defaultOrder: string[], defaultHidden: string[] = []) {
    const [order, setOrder] = useState(defaultOrder);
    const [hidden, setHidden] = useState<Set<string>>(new Set(defaultHidden));

    // Re-reads whenever the *set* of known keys changes (sorted+joined so the
    // array's reference changing every render doesn't matter) — not just once
    // on mount, since a page's columns can grow after the first render (custom
    // field definitions load in asynchronously, later than the static ones).
    const columnsKey = [...defaultOrder].sort().join(",");

    useEffect(() => {
        let nextOrder = defaultOrder;
        let nextHidden = new Set(defaultHidden);

        try {
            const raw = localStorage.getItem(storageKey);

            if (raw) {
                const saved = JSON.parse(raw) as Partial<StoredColumnPrefs>;
                const knownOrder = (saved.order ?? []).filter((key) => defaultOrder.includes(key));
                const missing = defaultOrder.filter((key) => !knownOrder.includes(key));

                nextOrder = [...knownOrder, ...missing];
                // a column added since these were saved starts the way it would for anyone new
                nextHidden = new Set([
                    ...(saved.hidden ?? []).filter((key) => defaultOrder.includes(key)),
                    ...missing.filter((key) => defaultHidden.includes(key)),
                ]);
            }
        } catch {
            // corrupt or blocked storage: fall back to the defaults set above
        }

        // read in an effect on purpose: the server has no localStorage, so reading it while
        // rendering would make the first render differ between server and browser
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setOrder(nextOrder);
        setHidden(nextHidden);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [storageKey, columnsKey]);

    function persist(nextOrder: string[], nextHidden: Set<string>) {
        setOrder(nextOrder);
        setHidden(nextHidden);
        try {
            localStorage.setItem(storageKey, JSON.stringify({ order: nextOrder, hidden: [...nextHidden] }));
        } catch {
            // storage full or blocked: the preference just won't survive a reload
        }
    }

    return {
        order,
        hidden,
        visibleOrder: order.filter((key) => !hidden.has(key)),
        toggle: (key: string) => {
            const next = new Set(hidden);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            persist(order, next);
        },
        reorder: (nextOrder: string[]) => persist(nextOrder, hidden),
    };
}

export type ColumnPrefs = ReturnType<typeof useColumnPrefs>;

const DEFAULT_COLUMN_WIDTH = 160;
const MIN_COLUMN_WIDTH = 80;

// Column prefs + the ordered, visible subset of a page's columns in one call,
// instead of every page re-deriving the same filter/map over its column list.
// Also manages per-column pixel widths (drag-resized in the table header) —
// kept in a separate storage key from order/hidden so the two never clobber
// each other on write.
export function useTableColumns<TColumn extends ColumnDef>(storageKey: string, columns: TColumn[]) {
    const columnPrefs = useColumnPrefs(
        storageKey,
        columns.map((column) => column.key),
        columns.filter((column) => column.hiddenByDefault).map((column) => column.key),
    );
    const widthsKey = `${storageKey}-widths`;
    const [widths, setWidths] = useState<Record<string, number>>({});

    useEffect(() => {
        try {
            const raw = localStorage.getItem(widthsKey);
            // in an effect for the same reason as the column order above (no localStorage on the server)
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setWidths(raw ? JSON.parse(raw) : {});
        } catch {
            setWidths({});
        }
    }, [widthsKey]);

    function resize(key: string, width: number) {
        setWidths((prev) => {
            const next = { ...prev, [key]: Math.max(MIN_COLUMN_WIDTH, Math.round(width)) };
            try {
                localStorage.setItem(widthsKey, JSON.stringify(next));
            } catch {
                // storage full or blocked: the width just won't survive a reload
            }
            return next;
        });
    }

    const visibleColumns = columnPrefs.visibleOrder
        .map((key) => columns.find((column) => column.key === key))
        .filter((column): column is TColumn => !!column);

    function getWidth(column: TColumn) {
        return widths[column.key] ?? column.width ?? DEFAULT_COLUMN_WIDTH;
    }

    // Drags within the visible list, but reorders the full (incl. hidden)
    // order underneath so a hidden column doesn't lose its place.
    function reorderVisible(fromKey: string, toKey: string) {
        if (fromKey === toKey) return;
        const fullOrder = [...columnPrefs.order];
        const fromIndex = fullOrder.indexOf(fromKey);
        if (fromIndex === -1) return;
        fullOrder.splice(fromIndex, 1);
        const insertAt = fullOrder.indexOf(toKey);
        fullOrder.splice(insertAt === -1 ? fullOrder.length : insertAt, 0, fromKey);
        columnPrefs.reorder(fullOrder);
    }

    return { columnPrefs, visibleColumns, getWidth, resize, reorderVisible };
}

// ---------------------------------------------------------------------------
// Filter fields — each page defines these over its own filters object
// ---------------------------------------------------------------------------

export interface FilterFieldDef<TFilters> {
    key: string;
    label: string;
    /** does this field currently have a real value applied? */
    isActive: (filters: TFilters) => boolean;
    /** what removing this filter sets */
    clear: (filters: TFilters) => Partial<TFilters>;
    renderControl: (filters: TFilters, onChange: (change: Partial<TFilters>) => void) => ReactNode;
    /** chip shown in the list toolbar's active-filter bar; defaults to the label alone */
    renderChip?: (filters: TFilters) => ReactNode;
}

interface SavedFilter {
    id: number;
    name: string;
    filters: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// A plain drag-to-reorder list: native HTML5 drag-and-drop, no library.
// Used for both the active-filter rows and the manage-fields column list.
// ---------------------------------------------------------------------------

function DraggableRows<T>({
    items,
    getKey,
    onReorder,
    renderItem,
}: {
    items: T[];
    getKey: (item: T) => string;
    onReorder: (next: T[]) => void;
    renderItem: (item: T) => ReactNode;
}) {
    const draggedFrom = useRef<number | null>(null);

    function handleDrop(targetIndex: number) {
        const from = draggedFrom.current;
        draggedFrom.current = null;
        if (from === null || from === targetIndex) return;

        const next = [...items];
        const [moved] = next.splice(from, 1);
        next.splice(targetIndex, 0, moved);
        onReorder(next);
    }

    return (
        <>
            {items.map((item, index) => (
                <div
                    key={getKey(item)}
                    draggable
                    onDragStart={() => { draggedFrom.current = index; }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => handleDrop(index)}
                >
                    {renderItem(item)}
                </div>
            ))}
        </>
    );
}

// ---------------------------------------------------------------------------
// Control renderers shared by every entity's filters.
// ---------------------------------------------------------------------------

export const controlClassName =
    "h-8 w-full rounded-lg border border-line bg-surface px-2 outline-none focus:border-accent focus:ring-3 focus:ring-accent-soft";

export function renderSelectControl(
    value: string | number | undefined,
    onChange: (value: string | undefined) => void,
    options: { value: string | number; label: string }[],
    placeholder: string,
) {
    return (
        <Select
            value={value === undefined ? undefined : String(value)}
            onChange={onChange}
            options={options.map((option) => ({ value: String(option.value), label: option.label }))}
            placeholder={placeholder}
        />
    );
}

// Several at once. Values can be numbers or text; the menu itself works on text.
export function renderMultiSelectControl<T extends string | number>(
    values: T[],
    onChange: (values: T[] | undefined) => void,
    options: { value: T; label: string; render?: ReactNode }[],
    placeholder: string,
) {
    return (
        <MultiSelect
            values={values.map(String)}
            onChange={(picked) => {
                const next = options.filter((option) => picked.includes(String(option.value))).map((option) => option.value);
                onChange(next.length > 0 ? next : undefined);
            }}
            options={options.map((option) => ({ ...option, value: String(option.value) }))}
            placeholder={placeholder}
        />
    );
}

// A filter's values as a list. Filters saved (or linked to) before a field took several hold
// a single value.
export function toList<T>(value: T | T[] | undefined): T[] {
    if (value === undefined) return [];
    return Array.isArray(value) ? value : [value];
}

// A chip's text: "New, Screening +2"
export function shortList(names: string[]) {
    return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
}

export function renderCreatedRangeControl(
    createdFrom: string | undefined,
    createdTo: string | undefined,
    onChange: (change: { createdFrom?: string; createdTo?: string }) => void,
) {
    return (
        <div className="flex items-center gap-1">
            <input
                type="date"
                aria-label="Created from"
                value={createdFrom ?? ""}
                onChange={(e) => onChange({ createdFrom: e.target.value || undefined })}
                className={controlClassName}
            />
            <span className="shrink-0 text-faint">to</span>
            <input
                type="date"
                aria-label="Created to"
                value={createdTo ?? ""}
                onChange={(e) => onChange({ createdTo: e.target.value || undefined })}
                className={controlClassName}
            />
        </div>
    );
}

// ---------------------------------------------------------------------------
// Full field factories for the filters every entity has in the same shape.
// ---------------------------------------------------------------------------

type Agents = { id: number; name: string }[] | undefined;

interface PeopleFieldOptions<TFilters> {
    get: (filters: TFilters) => string[] | undefined;
    set: (value: string[] | undefined) => Partial<TFilters>;
    agents?: Agents;
}

const agentOptions = (agents: Agents) => agents?.map((agent) => ({ value: String(agent.id), label: agent.name })) ?? [];

export function createAssignedToField<TFilters>({ get, set, agents }: PeopleFieldOptions<TFilters>): FilterFieldDef<TFilters> {
    return createMultiSelectField({
        key: "assignedTo",
        label: "Assigned to",
        get,
        set,
        options: [{ value: "me", label: "Me" }, { value: "unassigned", label: "Unassigned" }, ...agentOptions(agents)],
        placeholder: "Anyone",
    });
}

// "Created by" / "Modified by": you, teammates, or both
export function createPersonField<TFilters>({ key, label, get, set, agents }: PeopleFieldOptions<TFilters> & { key: string; label: string }): FilterFieldDef<TFilters> {
    return createMultiSelectField({
        key,
        label,
        get,
        set,
        options: [{ value: "me", label: "Me" }, ...agentOptions(agents)],
        placeholder: "Anyone",
    });
}

export function createCreatedRangeField<TFilters extends { createdFrom?: string; createdTo?: string }>(): FilterFieldDef<TFilters> {
    return {
        key: "createdRange",
        label: "Created",
        isActive: (filters) => !!filters.createdFrom || !!filters.createdTo,
        clear: () => ({ createdFrom: undefined, createdTo: undefined }) as Partial<TFilters>,
        renderControl: (filters, onChange) =>
            renderCreatedRangeControl(filters.createdFrom, filters.createdTo, (change) => onChange(change as Partial<TFilters>)),
        renderChip: (filters) => `Created: ${filters.createdFrom ?? "…"} – ${filters.createdTo ?? "…"}`,
    };
}

// When a record was last changed, from one day to another
export function createModifiedRangeField<TFilters extends { updatedFrom?: string; updatedTo?: string }>(): FilterFieldDef<TFilters> {
    return {
        key: "modifiedRange",
        label: "Last modified",
        isActive: (filters) => !!filters.updatedFrom || !!filters.updatedTo,
        clear: () => ({ updatedFrom: undefined, updatedTo: undefined }) as Partial<TFilters>,
        // the date control reports whichever end changed, as createdFrom / createdTo
        renderControl: (filters, onChange) =>
            renderCreatedRangeControl(filters.updatedFrom, filters.updatedTo, (change) =>
                onChange({
                    ...("createdFrom" in change && { updatedFrom: change.createdFrom }),
                    ...("createdTo" in change && { updatedTo: change.createdTo }),
                } as Partial<TFilters>),
            ),
        renderChip: (filters) => `Modified: ${filters.updatedFrom ?? "…"} – ${filters.updatedTo ?? "…"}`,
    };
}

// Several values at once, like "New or Screening": a dropdown you tick as many as you like in
export function createMultiSelectField<TFilters, TValue extends string | number>(field: {
    key: string;
    label: string;
    get: (filters: TFilters) => TValue[] | undefined;
    set: (value: TValue[] | undefined) => Partial<TFilters>;
    options: { value: TValue; label: string; render?: ReactNode }[];
    /** defaults to "Any <label>" */
    placeholder?: string;
}): FilterFieldDef<TFilters> {
    const { key, label, get, set, options, placeholder = `Any ${label.toLowerCase()}` } = field;
    const nameOf = (value: TValue) => options.find((option) => String(option.value) === String(value))?.label ?? "…";

    return {
        key,
        label,
        isActive: (filters) => toList(get(filters)).length > 0,
        clear: () => set(undefined),
        renderControl: (filters, onChange) =>
            renderMultiSelectControl(toList(get(filters)), (values) => onChange(set(values)), options, placeholder),
        renderChip: (filters) => `${label}: ${shortList(toList(get(filters)).map(nameOf))}`,
    };
}

// ---------------------------------------------------------------------------
// Active filters, shown as removable chips below the toolbar — driven
// entirely by the field defs, so no page hand-lists its own chips.
// ---------------------------------------------------------------------------

export function ActiveFilterChips<TFilters>({
    fields,
    filters,
    onChange,
}: {
    fields: FilterFieldDef<TFilters>[];
    filters: TFilters;
    onChange: (change: Partial<TFilters>) => void;
}) {
    return (
        <>
            {fields.filter((field) => field.isActive(filters)).map((field) => (
                <FilterChip key={field.key} onRemove={() => onChange(field.clear(filters))}>
                    {field.renderChip ? field.renderChip(filters) : field.label}
                </FilterChip>
            ))}
        </>
    );
}

// ---------------------------------------------------------------------------
// "Options": column visibility for this list, plus shortcuts to the admin
// screens that shape this entity (custom fields, pipeline stages, source
// list) — separate from "Filter", which only ever touches filtering.
// ---------------------------------------------------------------------------

export function OptionsMenuButton<TColumn extends ColumnDef>({
    columns,
    columnPrefs,
    canManageCustomFields,
    extraLinks,
}: {
    columns: TColumn[];
    columnPrefs: ColumnPrefs;
    canManageCustomFields?: boolean;
    /** this entity's other admin-editable lists, e.g. [{ label: "Pipelines & stages", href: "/settings/pipelines" }] */
    extraLinks?: { label: string; href: string }[];
}) {
    return (
        <Dropdown
            align="right"
            buttonClassName="flex h-7 items-center gap-1 rounded-lg px-2 hover:bg-fill"
            panelClassName="w-64 p-1"
            label={<><IconAdjustmentsHorizontal size={14} /> Options</>}
        >
            {(close) => (
                <OptionsMenuContent
                    columns={columns}
                    columnPrefs={columnPrefs}
                    canManageCustomFields={canManageCustomFields}
                    extraLinks={extraLinks}
                    close={close}
                />
            )}
        </Dropdown>
    );
}

// A fresh instance each time the dropdown opens, so "which submenu is open"
// resets to the top-level menu instead of remembering the last one shown.
function OptionsMenuContent<TColumn extends ColumnDef>({
    columns,
    columnPrefs,
    canManageCustomFields,
    extraLinks,
    close,
}: {
    columns: TColumn[];
    columnPrefs: ColumnPrefs;
    canManageCustomFields?: boolean;
    extraLinks?: { label: string; href: string }[];
    close: () => void;
}) {
    const router = useRouter();
    const [showColumns, setShowColumns] = useState(false);

    if (showColumns) {
        return (
            <>
                <button
                    type="button"
                    onClick={() => setShowColumns(false)}
                    className="flex h-8 w-full items-center gap-1.5 rounded px-1.5 text-left text-sm font-medium text-muted hover:bg-fill hover:text-ink"
                >
                    <IconChevronLeft size={14} /> Column visibility
                </button>
                <div className="my-1 h-px bg-line-light" />
                <div className="max-h-60 overflow-y-auto">
                    <ManageList items={columns} prefs={columnPrefs} />
                </div>
            </>
        );
    }

    return (
        <>
            <MenuItem onClick={() => setShowColumns(true)}>
                <IconLayoutColumns size={16} /> Column visibility
            </MenuItem>
            {canManageCustomFields && (
                <MenuItem onClick={() => { close(); router.push("/settings/custom-fields"); }}>
                    <IconSettings size={16} /> Custom fields
                </MenuItem>
            )}
            {extraLinks?.map((link) => (
                <MenuItem key={link.href} onClick={() => { close(); router.push(link.href); }}>
                    <IconProgress size={16} /> {link.label}
                </MenuItem>
            ))}
        </>
    );
}

// ---------------------------------------------------------------------------
// The panel itself
// ---------------------------------------------------------------------------

interface FilterPanelButtonProps<TFilters> {
    /** keys the saved-filters API and the per-browser column storage by */
    entity: "lead" | "deal" | "contact";
    filters: TFilters;
    onChange: (change: Partial<TFilters>) => void;
    fields: FilterFieldDef<TFilters>[];
}

export function FilterPanelButton<TFilters extends object>(props: FilterPanelButtonProps<TFilters>) {
    const activeCount = props.fields.filter((field) => field.isActive(props.filters)).length;
    // Which filter fields show as rows — same kind of per-browser preference
    // as column visibility, so it reuses the same hook. Declared here (not
    // inside the panel's content) so it survives the panel closing.
    const fieldPrefs = useColumnPrefs(`${props.entity}-filters`, props.fields.map((field) => field.key));

    return (
        <Dropdown
            align="right"
            buttonClassName="flex h-7 items-center gap-1 rounded-lg px-2 hover:bg-fill"
            panelClassName="w-200 p-0"
            label={
                <>
                    <IconFilter size={14} />
                    Filter
                    {activeCount > 0 && (
                        <span className="flex size-4 items-center justify-center rounded-full bg-accent text-[10px] font-semibold text-on-accent">
                            {activeCount}
                        </span>
                    )}
                </>
            }
        >
            {() => <FilterPanelContent {...props} fieldPrefs={fieldPrefs} />}
        </Dropdown>
    );
}

function FilterPanelContent<TFilters extends object>({
    entity,
    filters,
    onChange,
    fields,
    fieldPrefs,
}: FilterPanelButtonProps<TFilters> & { fieldPrefs: ColumnPrefs }) {
    const [tab, setTab] = useState<"filters" | "fields">("filters");

    const queryClient = useQueryClient();

    const savedFiltersQuery = useQuery({
        queryKey: ["savedFilters", entity],
        queryFn: () =>
            api.get<{ data: SavedFilter[] }>("/saved-filters", { params: { entity } }).then((res) => res.data.data),
    });

    const saveFilter = useMutation({
        mutationFn: (name: string) => api.post("/saved-filters", { entity, name, filters }),
        onSuccess: () => {
            toast.success("Filter saved");
            queryClient.invalidateQueries({ queryKey: ["savedFilters", entity] });
        },
        onError: (error) => toast.error(errorMessage(error)),
    });

    const deleteSavedFilter = useMutation({
        mutationFn: (id: number) => api.delete(`/saved-filters/${id}`),
        onSuccess: () => {
            toast.success("Filter deleted");
            queryClient.invalidateQueries({ queryKey: ["savedFilters", entity] });
        },
        onError: (error) => toast.error(errorMessage(error)),
    });

    // A saved filter only ever contains the fields that were active when it
    // was saved, so every field resets to unset (via its own `clear`) before
    // the saved values are applied on top.
    function applySavedFilter(saved: Partial<TFilters>) {
        const reset = fields.reduce<Partial<TFilters>>((acc, field) => ({ ...acc, ...field.clear(filters) }), {});
        onChange({ ...reset, ...saved });
    }

    const visibleFields = fieldPrefs.visibleOrder
        .map((key) => fields.find((field) => field.key === key))
        .filter((field): field is FilterFieldDef<TFilters> => !!field);

    return (
        // 500px tall, or less on a short (phone) screen
        <div className="flex h-[min(31.25rem,calc(100dvh-9rem))]">
            {/* Saved filters (from a bit wider than a phone: on one, the filters themselves need the room) */}
            <div className="hidden w-52 shrink-0 flex-col border-r border-line-light p-3 sm:flex">
                <p className="mb-1 px-2 py-1.5 text-xs font-semibold text-faint">Saved filters</p>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    {savedFiltersQuery.data?.map((saved) => (
                        <div key={saved.id} className="group flex items-center">
                            <button
                                type="button"
                                onClick={() => applySavedFilter(saved.filters as Partial<TFilters>)}
                                className="flex h-8 flex-1 items-center truncate rounded px-2 text-left hover:bg-fill"
                            >
                                {saved.name}
                            </button>
                            <button
                                type="button"
                                aria-label={`Delete saved filter ${saved.name}`}
                                onClick={() => deleteSavedFilter.mutate(saved.id)}
                                className="hidden size-6 shrink-0 items-center justify-center rounded text-faint hover:bg-danger-soft hover:text-danger group-hover:flex"
                            >
                                <IconX size={12} />
                            </button>
                        </div>
                    ))}
                    {savedFiltersQuery.data?.length === 0 && (
                        <p className="px-2 py-1 text-faint">No saved filters yet</p>
                    )}
                </div>
            </div>

            {/* Filters / Manage fields */}
            <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-12 shrink-0 items-center gap-1 border-b border-line-light px-4">
                    <TabButton active={tab === "filters"} onClick={() => setTab("filters")}>
                        Filters
                    </TabButton>
                    <TabButton active={tab === "fields"} onClick={() => setTab("fields")}>
                        <IconLayoutColumns size={14} /> Manage fields
                    </TabButton>
                    {/* every filter off in one go (each field knows how to clear itself) */}
                    {fields.some((field) => field.isActive(filters)) && (
                        <button
                            type="button"
                            onClick={() => onChange(fields.reduce<Partial<TFilters>>((acc, field) => ({ ...acc, ...field.clear(filters) }), {}))}
                            className="ml-auto flex h-7 items-center gap-1 rounded-lg px-2 text-sm font-medium text-muted hover:bg-fill hover:text-ink"
                        >
                            <IconX size={13} />
                            Clear all
                        </button>
                    )}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
                    {tab === "filters" ? (
                        <DraggableRows
                            items={visibleFields}
                            getKey={(field) => field.key}
                            onReorder={(next) => fieldPrefs.reorder(next.map((field) => field.key))}
                            renderItem={(field) => (
                                <div className="py-2">
                                    {/* lines up with the control: past the drag handle and its gap */}
                                    <p className="mb-1.5 pl-5.5 text-xs font-medium text-muted">{field.label}</p>
                                    <div className="flex items-center gap-2">
                                        <span className="shrink-0 cursor-grab text-light" title="Drag to reorder">
                                            <IconGripVertical size={14} />
                                        </span>
                                        <div className="min-w-0 flex-1">{field.renderControl(filters, onChange)}</div>
                                        <button
                                            type="button"
                                            aria-label={`Remove ${field.label} filter`}
                                            onClick={() => {
                                                fieldPrefs.toggle(field.key);
                                                onChange(field.clear(filters));
                                            }}
                                            className="flex size-6 shrink-0 items-center justify-center rounded text-faint hover:bg-fill hover:text-ink"
                                        >
                                            <IconX size={14} />
                                        </button>
                                    </div>
                                </div>
                            )}
                        />
                    ) : (
                        <ManageList items={fields} prefs={fieldPrefs} />
                    )}
                </div>

                {tab === "filters" && fields.some((field) => field.isActive(filters)) && (
                    <div className="border-t border-line-light px-4 py-3">
                        <SaveFilterRow onSave={(name) => saveFilter.mutate(name)} pending={saveFilter.isPending} />
                    </div>
                )}
            </div>
        </div>
    );
}

// The show/hide + drag-reorder list used by both "Manage fields" sections
// (Filters and Columns) — they're the same interaction over different items.
// Shown fields come first (drag to reorder), hidden ones in their own group below.
function ManageList({ items, prefs }: { items: { key: string; label: string }[]; prefs: ColumnPrefs }) {
    const ordered = prefs.order
        .map((key) => items.find((item) => item.key === key))
        .filter((item): item is { key: string; label: string } => !!item);
    const shown = ordered.filter((item) => !prefs.hidden.has(item.key));
    const hidden = ordered.filter((item) => prefs.hidden.has(item.key));

    const row = (item: { key: string; label: string }, isHidden: boolean) => (
        <div className="group flex h-8 items-center gap-1.5 rounded-md px-1.5 hover:bg-fill">
            <span
                className={`flex w-3.5 shrink-0 justify-center text-light ${isHidden ? "" : "cursor-grab opacity-0 group-hover:opacity-100"}`}
                title={isHidden ? undefined : "Drag to reorder"}
            >
                {!isHidden && <IconGripVertical size={14} />}
            </span>
            <span className={`min-w-0 flex-1 truncate ${isHidden ? "text-muted" : "text-ink"}`}>{item.label}</span>
            <button
                type="button"
                aria-label={`${isHidden ? "Show" : "Hide"} ${item.label}`}
                title={isHidden ? "Show" : "Hide"}
                onClick={() => prefs.toggle(item.key)}
                className="flex size-6 shrink-0 items-center justify-center rounded text-faint hover:bg-line-light hover:text-ink"
            >
                {isHidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}
            </button>
        </div>
    );

    return (
        <div className="flex flex-col gap-2">
            <div>
                <p className="px-1.5 py-1 text-xs font-semibold text-faint">Shown</p>
                {shown.length === 0 && <p className="px-1.5 py-1.5 text-faint">Nothing shown</p>}
                <DraggableRows
                    items={shown}
                    getKey={(item) => item.key}
                    onReorder={(next) => prefs.reorder([...next, ...hidden].map((item) => item.key))}
                    renderItem={(item) => row(item, false)}
                />
            </div>
            {hidden.length > 0 && (
                <div>
                    <p className="px-1.5 py-1 text-xs font-semibold text-faint">Hidden</p>
                    {hidden.map((item) => (
                        <div key={item.key}>{row(item, true)}</div>
                    ))}
                </div>
            )}
        </div>
    );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={`flex h-7 items-center gap-1 rounded-lg px-2 font-medium
                ${active ? "bg-fill text-ink" : "text-faint hover:bg-fill hover:text-ink"}`}
        >
            {children}
        </button>
    );
}

function SaveFilterRow({ onSave, pending }: { onSave: (name: string) => void; pending: boolean }) {
    const [name, setName] = useState("");

    return (
        <form
            onSubmit={(e) => {
                e.preventDefault();
                if (name.trim()) {
                    onSave(name.trim());
                    setName("");
                }
            }}
            className="flex items-center gap-2"
        >
            <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Name this filter..."
                className="h-8 min-w-0 flex-1 rounded-lg border border-line px-2 text-sm outline-none placeholder:text-light focus:border-accent"
            />
            <button
                type="submit"
                disabled={!name.trim() || pending}
                className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-accent px-3 text-sm font-medium text-on-accent hover:bg-accent-hover disabled:opacity-60"
            >
                <IconCheck size={14} />
                Save
            </button>
        </form>
    );
}
