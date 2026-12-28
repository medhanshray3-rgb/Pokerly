import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useGameStore } from './store/useGameStore';
import { Home } from './pages/Home';
import { NewGame } from './pages/NewGame';
import { Dashboard } from './pages/Dashboard';
import { Players } from './pages/Players';
import { CurrentGame } from './pages/CurrentGame';
import { HandHistory } from './pages/HandHistory';
import { Settlement } from './pages/Settlement';
import { Layout } from './components/Layout';
import { configureNativeUi, exitNativeApp, hideSplashScreen, registerNativeListeners } from './lib/native';

const PARENT_ROUTE: Record<string, string> = {
  '/new': '/',
  '/dashboard': '/',
  '/players': '/dashboard',
  '/game': '/dashboard',
  '/history': '/dashboard',
  '/settlement': '/dashboard',
};

function BootScreen() {
  return (
    <div className="min-h-dvh flex flex-col items-center justify-center gap-3 bg-poker-bg text-poker-text px-6">
      <div className="text-5xl text-poker-accent">♠</div>
      <div className="text-xl font-bold tracking-tight">Pokerly</div>
      <div className="h-1 w-28 rounded-full bg-poker-card overflow-hidden">
        <div className="h-full w-1/2 bg-poker-accent animate-pulse" />
      </div>
      <div className="text-xs text-poker-muted">Loading your game…</div>
    </div>
  );
}

export default function App() {
  const init = useGameStore(s => s.init);
  const navigate = useNavigate();
  const location = useLocation();
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      await configureNativeUi();
      try {
        await init();
      } catch (e) {
        console.error('Could not load saved sessions', e);
      }
      if (alive) setBooted(true);
      await hideSplashScreen();
    })();
    return () => {
      alive = false;
    };
  }, [init]);

  useEffect(() => {
    return registerNativeListeners({
      onBack: () => {
        if (location.pathname === '/') {
          void exitNativeApp();
          return;
        }
        navigate(PARENT_ROUTE[location.pathname] ?? '/');
      },
    });
  }, [location.pathname, navigate]);

  if (!booted) return <BootScreen />;

  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/new" element={<NewGame />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/players" element={<Players />} />
        <Route path="/game" element={<CurrentGame />} />
        <Route path="/history" element={<HandHistory />} />
        <Route path="/settlement" element={<Settlement />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
