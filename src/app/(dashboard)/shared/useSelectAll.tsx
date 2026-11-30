"use client";

import { useState } from "react";

import { api, toQueryParams } from "@/lib/api/client";
import { INSTANT_BULK_LIMIT } from "@/lib/validations/common";

/**
 * "Select all 4,230 matching" (or "first 500"): on top of the rows ticked in a list, every
 * record the filters match, or the first N of them in the list's sort order. Used by the
 * leads, deals and contacts lists.
 *  - `big`: the selection is too large to change in one request, so bulk actions run as a
 *    background job (startBulkJob) instead of the list's bulkUpdate route
 *  - `ids()`: the ids to act on: every match (asked of the list endpoint with ?format=ids, so
 *    the same filters, permissions and sort), cut to the first N, or just the ticked rows
 * Changing the filters changes what "all" means, so it's dropped then.
 */
export function useSelectAll({
    endpoint,
    filters,
    total,
    items,
    selected,
    setSelected,
}: {
    endpoint: string;
    filters: object;
    total: number | undefined;
    items: { id: number }[];
    selected: Set<number>;
    setSelected: (next: Set<number>) => void;
}) {
    const [allMatching, setAllMatching] = useState(false);
    // null = all of them, otherwise only the first N
    const [limit, setLimit] = useState<number | null>(null);
    const filtersKey = JSON.stringify(filters);
    const [filtersWhenAll, setFiltersWhenAll] = useState(filtersKey);
    if (filtersKey !== filtersWhenAll) {
        setFiltersWhenAll(filtersKey);
        if (allMatching) setAllMatching(false);
        if (limit !== null) setLimit(null);
    }

    return {
        allMatching,
        limited: allMatching && limit !== null,
        count: allMatching ? Math.min(limit ?? total ?? 0, total ?? 0) : selected.size,
        big: allMatching || selected.size > INSTANT_BULK_LIMIT,
        // something's ticked, and the filters match more than that
        canSelectAll: selected.size > 0 && (total ?? 0) > selected.size,
        allLoadedTicked: items.length > 0 && items.every((item) => selected.has(item.id)),
        total: total ?? 0,
        loaded: items.length,
        selectAll: () => {
            setSelected(new Set(items.map((item) => item.id)));
            setLimit(null);
            setAllMatching(true);
        },
        // the first n in the list's order: within the loaded rows that's just ticking them;
        // beyond, every loaded row is among the first n and the rest are asked of the server
        selectFirst: (n: number) => {
            setSelected(new Set(items.slice(0, n).map((item) => item.id)));
            setLimit(n > items.length ? n : null);
            setAllMatching(n > items.length);
        },
        clear: () => {
            setAllMatching(false);
            setLimit(null);
            setSelected(new Set());
        },
        // unticking a row means it's no longer "all of them"
        onSelect: (next: Set<number>) => {
            setAllMatching(false);
            setLimit(null);
            setSelected(next);
        },
        ids: async () =>
            allMatching
                ? (await api.get<{ data: number[] }>(endpoint, { params: { ...toQueryParams(filters), format: "ids" } })).data.data.slice(0, limit ?? undefined)
                : [...selected],
    };
}

export type Selection = ReturnType<typeof useSelectAll>;

// The bar above a list that offers "Select all 4,230 matching leads" or "first [N]"
export function SelectAllBar({ selection, noun }: { selection: Selection; noun: string }) {
    if (!selection.allMatching && !selection.canSelectAll) return null;

    return (
        <div className="flex h-9 shrink-0 items-center justify-center gap-2 border-b border-line-light bg-accent-faint text-sm text-ink">
            {selection.allMatching ? (
                <>
                    {selection.limited
                        ? `The first ${selection.count.toLocaleString()} ${noun}s matching your filters are selected.`
                        : `All ${selection.total.toLocaleString()} ${noun}s matching your filters are selected.`}
                    <button type="button" onClick={selection.clear} className="font-medium text-accent hover:underline">
                        Clear selection
                    </button>
                </>
            ) : (
                <>
                    {selection.allLoadedTicked
                        ? `All ${selection.loaded.toLocaleString()} ${noun}s shown are selected.`
                        : `${selection.count.toLocaleString()} ${noun}${selection.count === 1 ? "" : "s"} selected.`}
                    <button type="button" onClick={selection.selectAll} className="font-medium text-accent hover:underline">
                        Select all {selection.total.toLocaleString()} matching
                    </button>
                    <span className="h-4 w-px bg-line-strong" />
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            const input = e.currentTarget.elements.namedItem("n") as HTMLInputElement;
                            const n = Math.floor(Number(input.value));
                            if (n > 0) selection.selectFirst(Math.min(n, selection.total));
                            input.value = "";
                        }}
                        className="flex items-center gap-1.5"
                    >
                        <label htmlFor="select-first" className="text-muted">
                            Select first
                        </label>
                        <input
                            id="select-first"
                            name="n"
                            type="number"
                            inputMode="numeric"
                            min={1}
                            max={selection.total}
                            required
                            placeholder="100"
                            className="h-6 w-16 rounded-md border border-line bg-surface px-2 text-center text-sm tabular-nums outline-none [appearance:textfield] placeholder:text-light focus:border-accent [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        />
                        <button type="submit" className="h-6 rounded-md bg-accent px-2 text-xs font-medium text-on-accent hover:bg-accent-hover">
                            Select
                        </button>
                    </form>
                </>
            )}
        </div>
    );
}
