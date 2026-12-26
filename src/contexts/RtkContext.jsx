import { createContext, useContext } from "react";

export const RtkContext = createContext(null);

export function useRtk() {
  const context = useContext(RtkContext);

  if (!context) {
    throw new Error("useRtk must be used inside RtkProvider");
  }

  return context;
}
