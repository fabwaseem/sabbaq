"use server";

import { cookies } from "next/headers";
import { ADMIN_THEME_COOKIE, parseAdminTheme } from "@/lib/theme";

export async function setAdminTheme(theme: string) {
  const value = parseAdminTheme(theme);
  const jar = await cookies();
  jar.set(ADMIN_THEME_COOKIE, value, {
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
  });
}
