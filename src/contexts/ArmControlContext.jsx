import { createContext, useContext } from "react";

export const ArmControlContext = createContext(null);

export function useArmControl() {
  const context = useContext(ArmControlContext);
  if (!context) {
    throw new Error("ArmControlContext must be used inside ArmControlProvider");
  }
  return context;
}
