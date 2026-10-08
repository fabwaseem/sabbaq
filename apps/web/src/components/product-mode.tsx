"use client";

import { createContext, useContext } from "react";

const ProductModeContext = createContext(false);

export function ProductModeProvider({ enabled, children }: { enabled: boolean; children: React.ReactNode }) {
  return <ProductModeContext.Provider value={enabled}>{children}</ProductModeContext.Provider>;
}

export function useProductMode(): boolean {
  return useContext(ProductModeContext);
}
