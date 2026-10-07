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
    titleAr: "غداً ١٠:٠٠",
    labelEn: "tomorrow at 10:00 GST",
    labelAr: "غداً الساعة ١٠:٠٠ صباحاً",
  },
  {
    id: "slot:tomorrow_16",
    titleEn: "Tomorrow 16:00",
    titleAr: "غداً ١٦:٠٠",
    labelEn: "tomorrow at 16:00 GST",
    labelAr: "غداً الساعة ٤:٠٠ عصراً",
  },
  {
    id: "slot:sat_11",
    titleEn: "Saturday 11:00",
    titleAr: "السبت ١١:٠٠",
    labelEn: "Saturday at 11:00 GST",
    labelAr: "السبت الساعة ١١:٠٠ صباحاً",
  },
];

export function slotById(id: string): ViewingSlot | null {
  return VIEWING_SLOTS.find((slot) => slot.id === id) ?? null;
}
