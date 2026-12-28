import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import App from './App';
import { installKeyboardScrollFix } from './lib/native';
import { initInstallPrompt } from './lib/installPrompt';
import './index.css';

if (Capacitor.isNativePlatform()) {
  // The native apps bundle their assets. A service worker could cache an old
  // bundle after an app update, so keep it off inside Capacitor.
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations()
      .then(regs => Promise.all(regs.map(reg => reg.unregister())))
      .catch(() => {});
  }
} else {
  // Register the PWA service worker on the website only.
  import('virtual:pwa-register')
    .then(({ registerSW }) => registerSW({ immediate: true }))
    .catch(() => {});
}

installKeyboardScrollFix();
initInstallPrompt();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
