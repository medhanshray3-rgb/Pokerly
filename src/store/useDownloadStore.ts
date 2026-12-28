import { create } from 'zustand';

interface DownloadDialogState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useDownloadStore = create<DownloadDialogState>(set => ({
  open: false,
  setOpen: open => set({ open }),
}));
