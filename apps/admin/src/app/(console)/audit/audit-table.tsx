"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table";
import type { TableQuery } from "@/lib/table-query";

export type AuditRow = {
  id: string;
  createdAt: string;
  actorEmail: string;
  action: string;
  workspaceId: string;
  targetId: string;
};

const columns: ColumnDef<AuditRow, unknown>[] = [
  { accessorKey: "createdAt", header: "When", enableSorting: false },
  { accessorKey: "actorEmail", header: "Actor", enableSorting: false },
  { accessorKey: "action", header: "Action", enableSorting: false },
  { accessorKey: "workspaceId", header: "Workspace", enableSorting: false },
  { accessorKey: "targetId", header: "Target", enableSorting: false },
];

export function AuditTable({ rows, query, total }: { rows: AuditRow[]; query: TableQuery; total: number }) {
  return <DataTable columns={columns} rows={rows} query={query} total={total} resource="audit" empty="No audit events" />;
}
