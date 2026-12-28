import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { Keyboard } from '@capacitor/keyboard';
import { useGameStore } from '../store/useGameStore';

const EDITABLE_SELECTOR = 'input, textarea, select';

function isEditableElement(el: Element | null): el is HTMLElement {
  return !!el && el.matches(EDITABLE_SELECTOR);
}

function setKeyboardOpen(open: boolean, height = 0): void {
  const root = document.documentElement;
  root.classList.toggle('keyboard-open', open);
  root.style.setProperty('--keyboard-height', `${Math.max(0, Math.round(height))}px`);
}

function scrollFocusedIntoView(): void {
  const el = document.activeElement;
  if (!isEditableElement(el)) return;
  try {
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
  } catch {
    // Very old browsers may not accept the options object.
  }
  const vv = window.visualViewport;
  if (!vv) return;
  const rect = el.getBoundingClientRect();
  const visibleTop = vv.offsetTop;
  const visibleBottom = vv.offsetTop + vv.height;
  if (rect.bottom > visibleBottom - 16) {
    window.scrollBy(0, rect.bottom - visibleBottom + 24);
  } else if (rect.top < visibleTop + 16) {
    window.scrollBy(0, rect.top - visibleTop - 16);
  }
}

function scheduleFocusedScroll(): void {
  window.setTimeout(scrollFocusedIntoView, 60);
  window.setTimeout(scrollFocusedIntoView, 320);
  window.setTimeout(scrollFocusedIntoView, 650);
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export async function configureNativeUi(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await SystemBars.setStyle({ style: SystemBarsStyle.Dark });
  } catch {
    // Status bar styling is cosmetic; continue if the platform refuses it.
  }
}

export async function hideSplashScreen(): Promise<void> {
  if (!isNativePlatform()) return;
  try {
    await SplashScreen.hide({ fadeOutDuration: 250 });
  } catch {
    // Splash may already be hidden.
  }
}

export async function exitNativeApp(): Promise<void> {
  try {
    await App.exitApp();
  } catch {
    // Not available on web.
  }
}

// Keeps the focused field visible when the on-screen keyboard opens on both
// the mobile website (visualViewport) and the native apps. While the keyboard
// is open, CSS hides the fixed bottom bar and adds room below the page so the
// user can scroll to every field and button.
export function installKeyboardScrollFix(): () => void {
  if (typeof window === 'undefined') return () => {};
  const vv = window.visualViewport;

  const syncViewport = () => {
    const gap = vv ? Math.max(0, window.innerHeight - vv.height) : 0;
    const editableFocused = isEditableElement(document.activeElement);
    if (vv && editableFocused && gap > 100) {
      setKeyboardOpen(true, gap);
      scheduleFocusedScroll();
    } else if (gap <= 80) {
      setKeyboardOpen(false, 0);
    }
  };

  const onFocusIn = (event: FocusEvent) => {
    if (!isEditableElement(event.target as Element | null)) return;
    scheduleFocusedScroll();
  };

  const onFocusOut = () => {
    window.setTimeout(() => {
      if (!isEditableElement(document.activeElement)) {
        const gap = vv ? Math.max(0, window.innerHeight - vv.height) : 0;
        if (gap <= 80) setKeyboardOpen(false, 0);
      }
    }, 120);
  };

  vv?.addEventListener('resize', syncViewport);
  vv?.addEventListener('scroll', syncViewport);
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('focusout', onFocusOut);

  return () => {
    vv?.removeEventListener('resize', syncViewport);
    vv?.removeEventListener('scroll', syncViewport);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    setKeyboardOpen(false, 0);
  };
}

interface ListenerHandle {
  remove: () => Promise<void>;
}

// Registers Android back-button handling, app lifecycle saving and keyboard
// scrolling. Returns a cleanup function for React effects.
export function registerNativeListeners(handlers: { onBack: () => void }): () => void {
  if (!isNativePlatform()) return () => {};
  let disposed = false;
  const handles: ListenerHandle[] = [];

  const keep = (promise: Promise<ListenerHandle>) => {
    promise
      .then(handle => {
        if (disposed) void handle.remove().catch(() => {});
        else handles.push(handle);
      })
      .catch(() => {});
  };

  keep(App.addListener('backButton', () => handlers.onBack()));

  keep(App.addListener('appStateChange', ({ isActive }) => {
    if (!isActive) {
      // Save the active session before the OS can pause or stop the app.
      void useGameStore.getState().persist().catch(() => {});
    }
  }));

  keep(Keyboard.addListener('keyboardWillShow', () => setKeyboardOpen(true, 0)));
  keep(Keyboard.addListener('keyboardDidShow', () => {
    setKeyboardOpen(true, 0);
    scheduleFocusedScroll();
  }));
  keep(Keyboard.addListener('keyboardWillHide', () => setKeyboardOpen(false, 0)));
  keep(Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false, 0)));

  return () => {
    disposed = true;
    for (const handle of handles) {
      void handle.remove().catch(() => {});
    }
  };
}
