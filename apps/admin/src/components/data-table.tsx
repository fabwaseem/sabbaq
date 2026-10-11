"use client";

import { flexRender, stockFeatures, useTable, type ColumnDef, type RowData } from "@tanstack/react-table";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { btnSecondary, btnSm, emptyCell, inputInline, tableWrap, tdClass, thClass } from "@/components/ui";
import { TABLE_PAGE_SIZES, tableExportHref, tableQueryHref, type TableQuery } from "@/lib/table-query";
import { saveAdminView } from "@/lib/saved-views";
import { cn } from "@/lib/utils";

export type AdminColumn<T extends RowData> = ColumnDef<typeof stockFeatures, T>;

export function DataTable<T extends RowData>({
  columns,
  rows,
  query,
  total,
  empty = "Nothing to show",
  resource,
}: {
  columns: AdminColumn<T>[];
  rows: T[];
  query: TableQuery;
  total: number;
  empty?: string;
  resource?: string;
}) {
  const path = usePathname();
  const table = useTable({
    features: stockFeatures,
    data: rows,
    columns,
    manualPagination: true,
    manualSorting: true,
    pageCount: Math.max(1, Math.ceil(total / query.pageSize)),
    state: {
      pagination: { pageIndex: query.page - 1, pageSize: query.pageSize },
      sorting: query.sort ? [{ id: query.sort, desc: query.dir === "desc" }] : [],
    },
  });
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  const from = total === 0 ? 0 : (query.page - 1) * query.pageSize + 1;
  const to = Math.min(total, query.page * query.pageSize);

  return (
    <div className="flex flex-col gap-3">
      <div className={tableWrap}>
        <table className="w-full min-w-full border-separate border-spacing-0 text-sm">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const sortable = header.column.getCanSort();
                  const active = query.sort === header.column.id;
                  const nextDir = active && query.dir === "asc" ? "desc" : "asc";
                  const label = flexRender(header.column.columnDef.header, header.getContext());
                  return (
                    <th key={header.id} className={thClass}>
                      {sortable ? (
                        <Link href={tableQueryHref(path, query, { sort: header.column.id, dir: nextDir, page: 1 })} className={cn("text-text-muted no-underline", active && "text-text")}>
                          {label}
                          {active ? (query.dir === "asc" ? " ↑" : " ↓") : ""}
                        </Link>
                      ) : (
                        label
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className={emptyCell}>
                  {empty}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="hover:bg-surface-sunken">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className={tdClass}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-text-muted">
        <p className="font-mono tabular-nums">
          {from}–{to} of {total}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {resource ? (
            <form action={saveAdminView} className="flex items-center gap-2">
              <input type="hidden" name="resource" value={resource} />
              <input type="hidden" name="query" value={JSON.stringify(query)} />
              <input name="name" required maxLength={80} placeholder="View name" aria-label="View name" className={cn(inputInline, "w-36")} />
              <button type="submit" className={cn(btnSecondary, btnSm)}>
                Save view
              </button>
            </form>
          ) : null}
          <Link href={tableExportHref(path, query)} className={cn(btnSecondary, btnSm, "no-underline")}>
            Export
          </Link>
          <div className="flex items-center rounded-md border border-border p-0.5 text-[12px] font-medium">
            {TABLE_PAGE_SIZES.map((size) => (
              <Link
                key={size}
                href={tableQueryHref(path, query, { pageSize: size, page: 1 })}
                aria-current={query.pageSize === size ? "page" : undefined}
                className={cn("rounded px-1.5 py-0.5 no-underline", query.pageSize === size ? "bg-surface-sunken text-text" : "text-text-muted")}
              >
                {size}
              </Link>
            ))}
          </div>
          <Link
            href={tableQueryHref(path, query, { page: Math.max(1, query.page - 1) })}
            aria-disabled={query.page <= 1}
            className={cn(btnGhostLink(query.page <= 1))}
          >
            Previous
          </Link>
          <span className="font-mono tabular-nums">
            {Math.min(query.page, pages)} / {pages}
          </span>
          <Link
            href={tableQueryHref(path, query, { page: Math.min(pages, query.page + 1) })}
            aria-disabled={query.page >= pages}
            className={cn(btnGhostLink(query.page >= pages))}
          >
            Next
          </Link>
        </div>
      </div>
    </div>
  );
}

function btnGhostLink(disabled: boolean): string {
  return cn("rounded-md px-2 py-1 no-underline", disabled ? "pointer-events-none opacity-40" : "hover:bg-surface-sunken hover:text-text");
}
