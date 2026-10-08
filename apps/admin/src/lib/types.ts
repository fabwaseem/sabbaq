export interface DemoItem {
  id: string;
  createdAt: string;
  name: string;
  brokerage: string;
  whatsapp: string;
  agents: string;
  leadVolume: string | null;
  locale: string;
  status: string;
  notes: string | null;
  statusUpdatedAt: string | null;
  updatedAt: string;
  updatedBy: string | null;
}

export interface DemoList {
  items: DemoItem[];
  page: number;
  pageSize: number;
  total: number;
  newCount: number;
}

export const DEMO_STATUSES = ["new", "contacted", "booked", "won", "lost"] as const;

export const STATUS_LABEL: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  won: "Won",
  lost: "Lost",
};
