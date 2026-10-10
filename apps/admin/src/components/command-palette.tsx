"use client";

import { Command } from "cmdk";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { consoleNav } from "@/lib/nav";
import { isPaletteShortcut } from "@/lib/palette";

type PaletteRoute = { group: string; href: string; label: string };

function routes(nav: string[] | null | undefined): PaletteRoute[] {
  const items: PaletteRoute[] = [];
  for (const group of consoleNav) {
    if (nav && !nav.includes(group.label)) continue;
    for (const item of group.items) {
      if (item.enabled) items.push({ group: group.label, href: item.href, label: item.label });
    }
  }
  items.push({ group: "Desk", href: "/", label: "Demo desk" });
  return items;
}

export function CommandPalette({ nav }: { nav?: string[] | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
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
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[15vh]">
      <button type="button" className="absolute inset-0 bg-black/50" aria-label="Close command palette" onClick={() => setOpen(false)} />
      <Command className="relative z-10 w-full max-w-lg overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg" label="Command palette">
        <Command.Input placeholder="Jump to a page" className="w-full border-0 bg-transparent px-3 py-3 text-sm outline-none" />
        <Command.List className="max-h-72 overflow-y-auto border-t border-border p-2">
          <Command.Empty className="px-2 py-6 text-center text-sm text-muted-foreground">No matching page</Command.Empty>
          {[...groups.entries()].map(([group, items]) => (
            <Command.Group key={group} heading={group} className="flex flex-col gap-1 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground">
              {items.map((item) => (
                <Command.Item
                  key={item.href}
                  value={`${group} ${item.label}`}
                  onSelect={() => {
                    setOpen(false);
                    router.push(item.href);
                  }}
                  className="cursor-pointer rounded-md px-2 py-1.5 text-sm data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground"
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
