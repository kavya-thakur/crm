"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { IconBuilding, IconCheck, IconChevronDown, IconPlus, IconSearch, IconX } from "@tabler/icons-react";

import { api } from "@/lib/api/client";
import { Dropdown } from "@/components/Dropdown";
import { multiSelectButtonClassName, PickedValues } from "@/components/Select";

/*
 * Picking a company: search the workspace's companies and pick one, or add a new one by its name.
 * Values are company names, as the API takes them (it files the contact under that company).
 */

// The search box and the list, without a menu around it: in a dropdown (CompanyPicker), or
// straight in a panel (bulk edit, where a menu would be cut off by the panel's scroll)
// `picked`: the companies ticked, where several can be (instead of `value`).
// `canAdd`: offer "Add …" for a name that isn't a company yet (not in a filter, which only finds).
// `noneLabel`: always offer "nothing" under this name ("Without a company"), picked as null.
export function CompanyOptions({
    value,
    picked = value ? [value] : [],
    onPick,
    clearable = true,
    canAdd = true,
    noneLabel,
}: {
    value: string | null;
    picked?: string[];
    onPick: (name: string | null) => void;
    clearable?: boolean;
    canAdd?: boolean;
    noneLabel?: string;
}) {
    const [typed, setTyped] = useState("");
    const [term, setTerm] = useState("");

    // search once typing pauses
    useEffect(() => {
        const timer = setTimeout(() => setTerm(typed.trim()), 200);
        return () => clearTimeout(timer);
    }, [typed]);

    // the first 50 A to Z; anyone who can't see contacts (so not companies) can still type a new one
    const companies = useQuery({
        queryKey: ["companies", "pick", term],
        queryFn: () => api.get<{ data: { id: number; name: string }[] }>("/companies", { params: { search: term || undefined } }).then((res) => res.data.data),
        retry: false,
    });

    const wanted = typed.trim();
    const exact = companies.data?.find((company) => company.name.toLowerCase() === wanted.toLowerCase());
    const pickTyped = () => {
        if (exact) onPick(exact.name);
        else if (wanted && canAdd) onPick(wanted);
    };

    const isPicked = (name: string) => picked.some((one) => one.toLowerCase() === name.toLowerCase());
    const tick = <IconCheck size={14} className="ml-auto shrink-0 text-ink" />;

    const item = "flex h-8 w-full items-center gap-2 rounded px-1.5 text-left text-sm text-muted hover:bg-fill hover:text-ink";

    return (
        <div className="flex flex-col gap-0.5">
            <label className="mb-1 flex h-8 items-center gap-1.5 rounded-lg bg-app px-2">
                <IconSearch size={14} className="shrink-0 text-faint" />
                <input
                    autoFocus
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                    onKeyDown={(event) => {
                        // Enter: the company typed, found or new
                        if (event.key === "Enter") {
                            event.preventDefault();
                            pickTyped();
                        }
                    }}
                    maxLength={200}
                    placeholder={canAdd ? "Search or add a company" : "Search companies"}
                    aria-label="Company"
                    className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-light"
                />
            </label>

            {wanted && !exact && canAdd && (
                <button type="button" onClick={pickTyped} className={item}>
                    <IconPlus size={15} className="shrink-0" />
                    <span className="truncate">
                        Add <span className="font-medium text-ink">&ldquo;{wanted}&rdquo;</span>
                    </span>
                </button>
            )}

            {noneLabel
                ? !wanted && (
                      <button type="button" onClick={() => onPick(null)} className={item}>
                          <IconX size={15} className="shrink-0" /> {noneLabel}
                          {isPicked("none") && tick}
                      </button>
                  )
                : clearable &&
                  value &&
                  !wanted && (
                      <button type="button" onClick={() => onPick(null)} className={item}>
                          <IconX size={15} className="shrink-0" /> No company
                      </button>
                  )}

            {companies.data?.map((company) => (
                <button key={company.id} type="button" onClick={() => onPick(company.name)} className={item}>
                    <IconBuilding size={15} className="shrink-0 text-faint" />
                    <span className="truncate">{company.name}</span>
                    {isPicked(company.name) && tick}
                </button>
            ))}

            {companies.data?.length === 0 && !wanted && <p className="px-1.5 py-1 text-sm text-faint">No companies yet. Type a name to add one.</p>}
        </div>
    );
}

// The contacts list's Company filter: tick as many companies as you like, "none" being contacts
// without one. The menu stays open while you pick.
export function CompanyMultiSelect({ values, onChange }: { values: string[]; onChange: (values: string[]) => void }) {
    const toggle = (name: string) => {
        const same = (one: string) => one.toLowerCase() === name.toLowerCase();
        onChange(values.some(same) ? values.filter((one) => !same(one)) : [...values, name]);
    };

    return (
        <Dropdown
            buttonClassName={multiSelectButtonClassName}
            panelClassName="max-h-72 p-1"
            matchWidth
            label={
                <PickedValues
                    picked={values.map((name) => ({ value: name, label: name === "none" ? "Without a company" : name }))}
                    placeholder="Any company"
                />
            }
        >
            {() => (
                <>
                    <CompanyOptions value={null} picked={values} onPick={(name) => toggle(name ?? "none")} canAdd={false} noneLabel="Without a company" />
                    {values.length > 0 && (
                        <div className="sticky bottom-0 mt-1 border-t border-line-light bg-surface pt-1">
                            <button type="button" onClick={() => onChange([])} className="flex h-7 w-full items-center rounded px-1.5 text-sm text-muted hover:bg-fill hover:text-ink">
                                Clear ({values.length})
                            </button>
                        </div>
                    )}
                </>
            )}
        </Dropdown>
    );
}

// A field's company, as a menu: shows the current one, and opens the search and list
export function CompanyPicker({
    value,
    onChange,
    disabled,
    placeholder = "Add company",
    buttonClassName = "flex h-7 max-w-full items-center gap-1 rounded-lg px-1 hover:bg-fill",
    startOpen,
    onClose,
}: {
    value: string | null;
    onChange: (name: string | null) => void;
    disabled?: boolean;
    placeholder?: string;
    buttonClassName?: string;
    startOpen?: boolean;
    onClose?: () => void;
}) {
    if (disabled) return <span className={`block truncate px-1 ${value ? "" : "text-light"}`}>{value ?? "Empty"}</span>;

    return (
        <Dropdown
            buttonClassName={buttonClassName}
            panelClassName="max-h-80 w-72 p-1"
            startOpen={startOpen}
            onClose={onClose}
            label={
                <>
                    {value ? <span className="truncate">{value}</span> : <span className="truncate text-light">{placeholder}</span>}
                    <IconChevronDown size={14} className="ml-auto shrink-0 text-faint" />
                </>
            }
        >
            {(close) => (
                <CompanyOptions
                    value={value}
                    onPick={(name) => {
                        if ((name ?? "") !== (value ?? "")) onChange(name);
                        close();
                    }}
                />
            )}
        </Dropdown>
    );
}
