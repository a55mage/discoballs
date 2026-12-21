import { create } from "zustand";
import type { AppUpdate, UpdateProgress } from "../types";

export type UpdateState = {
  /** "current": the last check found nothing newer. */
  status: "idle" | "checking" | "current" | "installing";
  update: AppUpdate | null;
  progress: UpdateProgress | null;
  error: string;
  isDialogOpen: boolean;
  setDialogOpen: (isOpen: boolean) => void;
};

export const useUpdateStore = create<UpdateState>()((set) => ({
  status: "idle",
  update: null,
  progress: null,
  error: "",
  isDialogOpen: false,
  setDialogOpen: (isDialogOpen) => set({ isDialogOpen }),
}));
