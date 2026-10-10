"use client";

import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from "@tanstack/react-table";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TABLE_PAGE_SIZES, tableQueryHref, type TableQuery } from "@/lib/table-query";
import { cn } from "@/lib/utils";

export function DataTable<T>({
  columns,
  rows,
  query,
  total,
  empty = "Nothing to show",
}: {
  columns: ColumnDef<T, unknown>[];
  rows: T[];
  query: TableQuery;
  total: number;
  empty?: string;
}) {
  const path = usePathname();
  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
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
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full min-w-full border-collapse text-sm">
          <thead>
            {table.getHeaderGroups().map((group) => (
              <tr key={group.id}>
                {group.headers.map((header) => {
                  const sortable = header.column.getCanSort();
                  const active = query.sort === header.column.id;
                  const nextDir = active && query.dir === "asc" ? "desc" : "asc";
                  const label = flexRender(header.column.columnDef.header, header.getContext());
                  return (
                    <th key={header.id} className="border-b border-border px-3 py-2 text-start text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      {sortable ? (
                        <Link
                          href={tableQueryHref(path, query, { sort: header.column.id, dir: nextDir, page: 1 })}
                          className={cn("text-muted-foreground no-underline", active && "text-foreground")}
                        >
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
                <td colSpan={columns.length} className="px-3 py-10 text-center text-muted-foreground">
                  {empty}
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="cursor-default border-b border-border last:border-b-0">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2.5 align-top text-foreground">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <p>
          {from}–{to} of {total}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {TABLE_PAGE_SIZES.map((size) => (
            <Link
              key={size}
              href={tableQueryHref(path, query, { pageSize: size, page: 1 })}
              aria-current={query.pageSize === size ? "page" : undefined}
              className={cn(
                "rounded-md px-2 py-1 no-underline",
                query.pageSize === size ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {size}
            </Link>
          ))}
          <Link
            href={tableQueryHref(path, query, { page: Math.max(1, query.page - 1) })}
            aria-disabled={query.page <= 1}
            className={cn("rounded-md px-2 py-1 no-underline", query.page <= 1 ? "pointer-events-none opacity-40" : "hover:bg-muted")}
          >
            Previous
          </Link>
          <span>
            {Math.min(query.page, pages)} / {pages}
          </span>
          <Link
            href={tableQueryHref(path, query, { page: Math.min(pages, query.page + 1) })}
            aria-disabled={query.page >= pages}
            className={cn("rounded-md px-2 py-1 no-underline", query.page >= pages ? "pointer-events-none opacity-40" : "hover:bg-muted")}
          >
            Next
          </Link>
        </div>
      </div>
    </div>
  );
}
