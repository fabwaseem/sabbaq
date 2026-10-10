export const ADMIN_THEME_COOKIE = "sb-admin-theme";

export const ADMIN_THEMES = ["light", "dark"] as const;

export type AdminTheme = (typeof ADMIN_THEMES)[number];

/** Cookie values outside this pair are treated as the default, dark. */
export function parseAdminTheme(value: string | undefined | null): AdminTheme {
  return value === "light" ? "light" : "dark";
}
