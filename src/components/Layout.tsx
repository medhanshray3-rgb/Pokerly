import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Home as HomeIcon, Users, Gamepad2, History, Wallet, WifiOff } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Network } from '@capacitor/network';
import { useGameStore } from '../store/useGameStore';
import { AppDownloadButton } from './AppDownloadButton';
import { DownloadDialog } from './DownloadDialog';

const nav = [
  { to: '/dashboard', label: 'Dashboard', short: 'Home', icon: HomeIcon },
  { to: '/players', label: 'Players', short: 'Players', icon: Users },
  { to: '/game', label: 'Current Game', short: 'Game', icon: Gamepad2 },
  { to: '/history', label: 'Hand History', short: 'History', icon: History },
  { to: '/settlement', label: 'Settlement', short: 'Settle', icon: Wallet },
];

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  useEffect(() => {
    let mounted = true;
    let handle: { remove: () => Promise<void> } | null = null;
    const set = (v: boolean) => {
      if (mounted) setOnline(v);
    };
    const goOnline = () => set(true);
    const goOffline = () => set(false);

    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    set(typeof navigator === 'undefined' ? true : navigator.onLine);

    if (Capacitor.isNativePlatform()) {
      Network.getStatus().then(s => set(s.connected)).catch(() => {});
      Network.addListener('networkStatusChange', s => set(s.connected))
        .then(h => {
          if (mounted) handle = h;
          else void h.remove().catch(() => {});
        })
        .catch(() => {});
    }

    return () => {
      mounted = false;
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
      if (handle) void handle.remove().catch(() => {});
    };
  }, []);

  return online;
}

export function Layout({ children }: { children: ReactNode }) {
  const loc = useLocation();
  const current = useGameStore(s => s.current);
  const online = useOnlineStatus();

  return (
    <div className="min-h-dvh flex flex-col bg-poker-bg text-poker-text">
      <header className="mobile-header md:hidden sticky top-0 z-40 flex items-center justify-between gap-3 border-b border-poker-border bg-poker-card/95 backdrop-blur">
        <Link to="/" className="text-lg font-bold text-poker-text tracking-tight whitespace-nowrap">♠ Pokerly</Link>
        <AppDownloadButton variant="header-icon" className="!min-h-[42px]" />
      </header>

      <header className="desktop-header hidden md:flex items-center justify-between gap-4 border-b border-poker-border bg-poker-card">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xl font-bold text-poker-text tracking-tight whitespace-nowrap">♠ Pokerly</span>
          {current && <span className="text-sm text-poker-muted truncate">— {current.name}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <nav className="flex gap-1" aria-label="Main navigation">
            {nav.map(n => {
              const active = loc.pathname === n.to;
              return (
                <Link
                  key={n.to}
                  to={n.to}
                  aria-current={active ? 'page' : undefined}
                  className={`px-3 py-2 rounded-lg text-sm flex items-center gap-2 whitespace-nowrap ${active ? 'bg-poker-green text-poker-text' : 'text-poker-muted hover:text-poker-text'}`}
                >
                  <n.icon size={16} /> {n.label}
                </Link>
              );
            })}
          </nav>
          <AppDownloadButton variant="header" />
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto app-main">
        {!online && (
          <div
            role="status"
            className="mb-3 flex items-center justify-center gap-2 rounded-xl border border-poker-border bg-poker-card px-3 py-2 text-center text-xs text-poker-muted"
          >
            <WifiOff size={14} className="shrink-0" />
            <span>Offline — your game is saved on this device.</span>
          </div>
        )}
        {children}
      </main>

      {/* mobile bottom navigation */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-50 flex bg-poker-card/95 backdrop-blur border-t border-poker-border bottom-nav"
        aria-label="Main navigation"
      >
        {nav.map(n => {
          const active = loc.pathname === n.to;
          return (
            <Link
              key={n.to}
              to={n.to}
              aria-current={active ? 'page' : undefined}
              className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 min-h-[52px] px-1 text-[10px] leading-tight ${active ? 'text-poker-accent' : 'text-poker-muted'}`}
            >
              <n.icon size={21} />
              <span className="truncate max-w-full">{n.short}</span>
            </Link>
          );
        })}
      </nav>

      <DownloadDialog />
    </div>
  );
}
