'use client';

import { useEffect } from 'react';
import { pwa_state_atom, type BeforeInstallPromptEvent } from './pwa_state';
import { useAtom } from 'jotai';

export default function PWAInit() {
  const [, setPwaState] = useAtom(pwa_state_atom);

  useEffect(() => {
    const registerServiceWorker = async () => {
      if (!('serviceWorker' in navigator)) return;

      // Avoid caching/dev-HMR fights; also clear any SW left from a prior session.
      if (import.meta.env.DEV) {
        try {
          const registrations = await navigator.serviceWorker.getRegistrations();
          await Promise.all(registrations.map((r) => r.unregister()));
        } catch {
          // ignore
        }
        return;
      }

      try {
        await navigator.serviceWorker.register('/sw.js');
      } catch (error) {
        console.log('Service Worker registration failed:', error);
      }
    };

    void registerServiceWorker();

    // Check if the app is installed (running in standalone mode)
    const checkInstallStatus = () => {
      const isStandalone = window.matchMedia('(display-mode: standalone)').matches;
      // SAFETY: iOS Safari exposes a standalone flag on navigator that TS types lack
      const isWebAppCapable =
        'standalone' in window.navigator
          ? (window.navigator as Navigator & { standalone?: boolean }).standalone
          : false; // iOS Safari
      const isInstalled = isStandalone || isWebAppCapable;

      setPwaState((prev) => ({ ...prev, is_installed: isInstalled ?? false }));
    };

    // Check initial install status
    checkInstallStatus();

    // Listen for display mode changes
    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = () => {
      checkInstallStatus();
    };

    mediaQuery.addEventListener('change', handleDisplayModeChange);

    // Listen for beforeinstallprompt event
    const handleBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setPwaState((prev) => ({
        ...prev,
        // SAFETY: beforeinstallprompt always delivers a BeforeInstallPromptEvent
        event_triggerer: event as BeforeInstallPromptEvent,
        install_event_fired: true
      }));
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);

    return () => {
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    };
  }, [setPwaState]);

  return null;
}
