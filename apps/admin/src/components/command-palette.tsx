"use client";

import { Command } from "cmdk";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { visibleNav } from "@/lib/nav";
import { isPaletteShortcut } from "@/lib/palette";
import { searchConversations } from "@/lib/support-search";

type PaletteRoute = { group: string; href: string; label: string };

function routes(nav: string[] | null | undefined): PaletteRoute[] {
  const items: PaletteRoute[] = [];
  for (const group of visibleNav(nav)) {
    for (const item of group.items) {
      if (item.enabled) items.push({ group: group.label, href: item.href, label: item.label });
    }
  }
  return items;
}

export function CommandPalette({ nav }: { nav?: string[] | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [leads, setLeads] = useState<Array<{ id: string; leadName: string | null; leadPhone: string }>>([]);
  const groups = new Map<string, PaletteRoute[]>();
  for (const route of routes(nav)) {
    const list = groups.get(route.group) ?? [];
    list.push(route);
    groups.set(route.group, list);
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (!isPaletteShortcut(event)) return;
      event.preventDefault();
      setOpen((value) => !value);
    }
    function onOpen() {
      setOpen(true);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("admin-palette", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("admin-palette", onOpen);
    };
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[15vh]">
      <button type="button" className="absolute inset-0 bg-inverse/30" aria-label="Close command palette" onClick={() => setOpen(false)} />
      <Command className="relative z-10 w-full max-w-lg overflow-hidden rounded-xl border border-border bg-surface text-text shadow-lg" label="Command palette">
        <Command.Input
          placeholder="Jump to a page or a phone"
          className="w-full border-0 bg-transparent px-3 py-3 text-sm text-text outline-hidden placeholder:text-text-subtle"
          onValueChange={(value) => {
            void searchConversations(value).then(setLeads);
          }}
        />
        <Command.List className="max-h-72 overflow-y-auto border-t border-border p-2">
          <Command.Empty className="px-2 py-6 text-center text-sm text-text-muted">No matching page</Command.Empty>
          {leads.length > 0 ? (
            <Command.Group heading="Leads" className="flex flex-col gap-0.5 **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:font-mono **:[[cmdk-group-heading]]:text-[11px] **:[[cmdk-group-heading]]:uppercase **:[[cmdk-group-heading]]:tracking-[0.08em] **:[[cmdk-group-heading]]:text-text-muted">
              {leads.map((lead) => (
                <Command.Item
                  key={lead.id}
                  value={`${lead.leadName ?? ""} ${lead.leadPhone}`}
                  onSelect={() => {
                    setOpen(false);
                    router.push(`/support?q=${encodeURIComponent(lead.leadPhone)}`);
                  }}
                  className="cursor-pointer rounded-md px-2.5 py-2 text-sm data-[selected=true]:bg-surface-sunken data-[selected=true]:text-text"
                >
                  {lead.leadName ?? lead.id} · {lead.leadPhone}
                </Command.Item>
              ))}
            </Command.Group>
          ) : null}
          {[...groups.entries()].map(([group, items]) => (
            <Command.Group key={group} heading={group} className="flex flex-col gap-0.5 **:[[cmdk-group-heading]]:px-2.5 **:[[cmdk-group-heading]]:py-1.5 **:[[cmdk-group-heading]]:font-mono **:[[cmdk-group-heading]]:text-[11px] **:[[cmdk-group-heading]]:uppercase **:[[cmdk-group-heading]]:tracking-[0.08em] **:[[cmdk-group-heading]]:text-text-muted">
              {items.map((item) => (
                <Command.Item
                  key={item.href}
                  value={`${group} ${item.label}`}
                  onSelect={() => {
                    setOpen(false);
                    router.push(item.href);
                  }}
                  className="cursor-pointer rounded-md px-2.5 py-2 text-sm data-[selected=true]:bg-surface-sunken data-[selected=true]:text-text"
                >
                  {item.label}
                </Command.Item>
              ))}
            </Command.Group>
          ))}
        </Command.List>
      </Command>
    </div>
  );
}
