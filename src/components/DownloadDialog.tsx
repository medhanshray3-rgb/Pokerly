import { useEffect, useState } from 'react';
import {
  Download, X, Smartphone, Apple, Share, Loader2, CheckCircle2, ExternalLink, MonitorDown,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useDownloadStore } from '../store/useDownloadStore';
import {
  downloadApk, checkLatestApk, formatBytes, getGithubRepo, isIOS, isSafari, isStandalone,
  triggerDirectDownload, type ApkRelease,
} from '../lib/download';
import { getInstallPrompt, onInstallPromptChange, promptInstall } from '../lib/installPrompt';

type LoadState = 'loading' | 'ready' | 'none' | 'error';

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5 text-sm text-poker-text">
      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-poker-green text-[11px] font-bold text-poker-text">
        {n}
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </li>
  );
}

export function DownloadDialog() {
  const open = useDownloadStore(s => s.open);
  const setOpen = useDownloadStore(s => s.setOpen);

  const [state, setState] = useState<LoadState>('loading');
  const [release, setRelease] = useState<ApkRelease | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const [downloadStarted, setDownloadStarted] = useState(false);
  const native = Capacitor.isNativePlatform();
  const [installAvailable, setInstallAvailable] = useState(() => getInstallPrompt() !== null);
  const [installed, setInstalled] = useState(false);
  const [retry, setRetry] = useState<() => void>(() => () => {});

  useEffect(() => onInstallPromptChange(() => {
    setInstallAvailable(getInstallPrompt() !== null);
    setInstalled(false);
  }), []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const load = async (force: boolean) => {
      setState('loading');
      setRelease(null);
      setDownloadError('');
      setDownloadStarted(false);
      setProgress(null);
      setDownloading(false);
      setInstalled(false);
      try {
        const check = await checkLatestApk(force);
        if (!alive) return;
        if (check.state === 'ready') {
          setRelease(check.release);
          setState('ready');
        } else {
          setState(check.state);
        }
      } catch {
        if (alive) setState('error');
      }
    };
    void load(false);
    setRetry(() => () => { void load(true); });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      alive = false;
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, setOpen]);

  if (native || !open) return null;

  const close = () => setOpen(false);

  const startDownload = async () => {
    if (!release || downloading) return;
    setDownloadError('');
    setDownloadStarted(false);
    if (release.source === 'github') {
      // GitHub release files do not allow cross-origin streaming, so start a
      // normal download directly from the release asset.
      triggerDirectDownload(release);
      setDownloadStarted(true);
      return;
    }
    setDownloading(true);
    setProgress({ loaded: 0, total: release.sizeBytes });
    const ok = await downloadApk(release, (loaded, total) => {
      setProgress({ loaded, total: total || release.sizeBytes });
    });
    if (!ok) {
      // Streaming was blocked. Use a normal download link.
      triggerDirectDownload(release);
      setDownloadError('Your browser started the download directly. If nothing happens, tap the button again and allow downloads for this site.');
    }
    setDownloading(false);
  };

  const percent = progress && progress.total > 0
    ? Math.min(100, Math.round((progress.loaded / progress.total) * 100))
    : null;

  const onIos = isIOS();
  const standalone = isStandalone();
  const siteDisplay = typeof window !== 'undefined' ? window.location.host : 'pokerly-bb1g5j-preview.freebuff.site';
  const fromGithub = release?.source === 'github' && getGithubRepo();

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      role="presentation"
      onClick={e => { if (e.target === e.currentTarget) close(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-title"
        className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-poker-border bg-poker-card shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-poker-border px-4 py-3.5 sm:px-5">
          <div className="min-w-0">
            <h2 id="download-title" className="text-lg font-bold leading-tight text-poker-text">Download Pokerly</h2>
            <p className="text-xs text-poker-muted">Install the app or keep using the website.</p>
          </div>
          <button
            type="button"
            aria-label="Close download dialog"
            onClick={close}
            autoFocus
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-poker-muted hover:bg-poker-bg hover:text-poker-text"
          >
            <X size={20} />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Android */}
          <section aria-labelledby="android-heading" className="rounded-xl border border-poker-border bg-poker-bg/60 p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-poker-green text-poker-text">
                <Smartphone size={18} />
              </span>
              <div className="min-w-0">
                <h3 id="android-heading" className="font-semibold leading-tight text-poker-text">Android app</h3>
                <p className="text-xs text-poker-muted">APK file · Android 8.0 or newer</p>
              </div>
            </div>

            {state === 'loading' && (
              <div className="flex items-center gap-2 py-2 text-sm text-poker-muted" role="status">
                <Loader2 size={16} className="animate-spin" /> Checking the latest version…
              </div>
            )}

            {state === 'none' && (
              <p className="rounded-lg border border-poker-border bg-poker-card px-3 py-3 text-sm text-poker-text" role="status">
                No Android app has been published yet. Please check back later, or continue with the web version below.
              </p>
            )}

            {state === 'error' && (
              <div className="space-y-3" role="alert">
                <p className="rounded-lg border border-poker-border bg-poker-card px-3 py-3 text-sm text-poker-text">
                  Could not check for the Android app. Check your internet connection and try again.
                </p>
                <button
                  type="button"
                  onClick={retry}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-poker-accent bg-poker-bg px-4 py-2.5 text-sm font-semibold text-poker-text hover:bg-poker-green/30"
                >
                  Try again
                </button>
              </div>
            )}

            {state === 'ready' && release && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="rounded-md bg-poker-green/40 px-2 py-0.5 font-mono text-xs text-poker-text">
                    Version {release.version}
                  </span>
                  {release.sizeBytes > 0 && (
                    <span className="text-poker-muted">{formatBytes(release.sizeBytes)}</span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={startDownload}
                  disabled={downloading}
                  className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-poker-green px-4 py-3 text-base font-semibold text-poker-text hover:bg-poker-accent disabled:opacity-70"
                >
                  {downloading ? <Loader2 size={20} className="animate-spin" /> : <Download size={20} />}
                  {downloading
                    ? (percent !== null ? `Downloading… ${percent}%` : 'Downloading…')
                    : 'Download APK'}
                </button>

                {downloading && (
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-poker-card"
                    role="progressbar"
                    aria-label="APK download progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent ?? undefined}
                  >
                    <div
                      className="h-full rounded-full bg-poker-accent transition-[width] duration-200"
                      style={{ width: `${percent ?? 8}%` }}
                    />
                  </div>
                )}

                {downloading && progress && progress.total > 0 && (
                  <p className="text-center text-xs text-poker-muted" aria-live="polite">
                    {formatBytes(progress.loaded)} of {formatBytes(progress.total)}
                  </p>
                )}

                {downloading && percent === 100 && (
                  <p className="flex items-center justify-center gap-1.5 text-center text-xs text-poker-accent" role="status">
                    <CheckCircle2 size={14} /> Download complete. Open the file to install.
                  </p>
                )}

                {downloadStarted && (
                  <p className="flex items-start gap-1.5 text-sm text-poker-accent" role="status">
                    <CheckCircle2 size={16} className="mt-0.5 shrink-0" />
                    <span>Your download has started. Look for <strong className="break-all">{release.fileName}</strong> in your browser downloads.</span>
                  </p>
                )}

                {downloadError && (
                  <p className="text-sm text-poker-error" role="alert">{downloadError}</p>
                )}

                <div className="text-xs text-poker-muted">
                  {fromGithub ? (
                    <a
                      href={`https://github.com/${getGithubRepo()}/releases`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-poker-accent hover:underline"
                    >
                      All releases on GitHub <ExternalLink size={12} />
                    </a>
                  ) : 'Hosted on this website. The app runs offline after install.'}
                </div>

                <div>
                  <h4 className="mb-2 text-sm font-semibold text-poker-text">How to install on Android</h4>
                  <ol className="space-y-2">
                    <Step n={1}>Tap <strong>Download APK</strong> and wait for the file to finish downloading.</Step>
                    <Step n={2}>Open the downloaded file from your browser's downloads or the Files app.</Step>
                    <Step n={3}>If Android asks, allow installs from this source (your browser or file manager).</Step>
                    <Step n={4}>Tap <strong>Install</strong>, then <strong>Open</strong>.</Step>
                    <Step n={5}>Pokerly opens as its own app and works without the website or internet.</Step>
                  </ol>
                </div>
              </div>
            )}
          </section>

          {/* iOS */}
          <section aria-labelledby="ios-heading" className="rounded-xl border border-poker-border bg-poker-bg/60 p-4">
            <div className="mb-2 flex items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-poker-card text-poker-text">
                <Apple size={18} />
              </span>
              <div className="min-w-0">
                <h3 id="ios-heading" className="font-semibold leading-tight text-poker-text">iPhone and iPad</h3>
                <p className="text-xs text-poker-muted">Web app from Safari · no App Store download</p>
              </div>
            </div>

            {standalone ? (
              <p className="flex items-center gap-2 rounded-lg border border-poker-border bg-poker-card px-3 py-3 text-sm text-poker-text" role="status">
                <CheckCircle2 size={16} className="shrink-0 text-poker-accent" />
                Pokerly is already installed on this device.
              </p>
            ) : (
              <div className="space-y-3">
                {installAvailable && (
                  <button
                    type="button"
                    onClick={async () => {
                      const accepted = await promptInstall();
                      if (accepted) setInstalled(true);
                    }}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-poker-green px-4 py-2.5 text-sm font-semibold text-poker-text hover:bg-poker-accent"
                  >
                    <Download size={18} /> Install app
                  </button>
                )}
                {installed && (
                  <p className="text-sm text-poker-accent" role="status">Pokerly was added to your home screen.</p>
                )}
                {onIos && !isSafari() && (
                  <p className="rounded-lg border border-poker-border bg-poker-card px-3 py-2 text-xs text-poker-text">
                    On iPhone and iPad, open this website in <strong>Safari</strong> to add Pokerly to your home screen.
                  </p>
                )}
                <ol className="space-y-2">
                  <Step n={1}>Open <strong>{siteDisplay}</strong> in Safari.</Step>
                  <Step n={2}>Tap the <Share size={14} className="inline align-text-bottom text-poker-accent" /> <strong>Share</strong> button.</Step>
                  <Step n={3}>Scroll down and tap <strong>Add to Home Screen</strong>.</Step>
                  <Step n={4}>Tap <strong>Add</strong>. Pokerly appears on your home screen like an app.</Step>
                  <Step n={5}>Open it from the home screen. It runs full screen and works offline.</Step>
                </ol>
                <p className="text-xs text-poker-muted">
                  Pokerly is not on the App Store yet, and iPhones cannot install an APK file. The Safari web app is the iPhone and iPad version.
                </p>
              </div>
            )}
          </section>
        </div>

        <div className="border-t border-poker-border bg-poker-card px-4 pt-3 sm:px-5" style={{ paddingBottom: 'calc(0.75rem + var(--safe-area-inset-bottom))' }}>
          <button
            type="button"
            onClick={close}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-poker-border bg-poker-bg px-4 py-2.5 text-sm font-semibold text-poker-text hover:border-poker-accent"
          >
            <MonitorDown size={18} /> Continue using the web version
          </button>
        </div>
      </div>
    </div>
  );
}
