export interface ViewingSlot {
  id: string;
  titleEn: string;
  titleAr: string;
  labelEn: string;
  labelAr: string;
}

export const VIEWING_SLOTS: ViewingSlot[] = [
  {
    id: "slot:tomorrow_10",
    titleEn: "Tomorrow 10:00",
    titleAr: "غداً 10:00",
    labelEn: "tomorrow at 10:00 GST",
    labelAr: "غداً الساعة 10:00 صباحاً",
  },
  {
    id: "slot:tomorrow_16",
    titleEn: "Tomorrow 16:00",
    titleAr: "غداً 16:00",
    labelEn: "tomorrow at 16:00 GST",
    labelAr: "غداً الساعة 16:00 عصراً",
  },
  {
    id: "slot:sat_11",
    titleEn: "Saturday 11:00",
    titleAr: "السبت 11:00",
    labelEn: "Saturday at 11:00 GST",
    labelAr: "السبت الساعة 11:00 صباحاً",
  },
];

export function slotById(id: string): ViewingSlot | null {
  return VIEWING_SLOTS.find((slot) => slot.id === id) ?? null;
}
