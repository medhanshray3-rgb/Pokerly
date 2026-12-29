import { Capacitor } from '@capacitor/core';
import { Download } from 'lucide-react';
import { useDownloadStore } from '../store/useDownloadStore';

interface Props {
  variant?: 'header' | 'header-icon' | 'home';
  className?: string;
}

export function AppDownloadButton({ variant = 'header', className = '' }: Props) {
  const setOpen = useDownloadStore(s => s.setOpen);

  // The installed app must not offer a download of itself.
  if (Capacitor.isNativePlatform()) return null;

  if (variant === 'home') {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`w-full min-h-[52px] border border-poker-accent/70 bg-poker-card hover:bg-poker-green/40 text-poker-text font-semibold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 ${className}`}
      >
        <Download size={18} /> Download App
      </button>
    );
  }

  return (
    <button
      type="button"
      aria-label="Download App"
      onClick={() => setOpen(true)}
      className={`shrink-0 min-h-[40px] px-3 rounded-lg bg-poker-green hover:bg-poker-accent text-poker-text text-sm font-semibold flex items-center gap-2 ${className}`}
    >
      <Download size={16} />
      {variant === 'header' && <span className="hidden lg:inline">Download App</span>}
      {variant === 'header-icon' && <span>Download App</span>}
    </button>
  );
}
