export type ApkSource = 'github' | 'site';

export interface ApkRelease {
  version: string;
  fileName: string;
  sizeBytes: number;
  url: string;
  source: ApkSource;
  publishedAt?: string;
}

// Set VITE_GITHUB_REPO (or DEFAULT_GITHUB_REPO) to "owner/repo" to serve the
// APK from GitHub Releases. When it is empty, or no release with an APK asset
// exists yet, the site serves the APK that was published with the website in
// /downloads/ (written by scripts/prepare-download.mjs).
const DEFAULT_GITHUB_REPO = 'medhanshray3-rgb/Pokerly';

export const SITE_APK_MANIFEST = '/downloads/latest.json';
export const SITE_APK_PATH = '/downloads/pokerly-android.apk';

export function getGithubRepo(): string {
  const fromEnv = (import.meta.env.VITE_GITHUB_REPO as string | undefined)?.trim();
  return (fromEnv || DEFAULT_GITHUB_REPO).trim();
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} bytes`;
}

export function apkFileName(version: string): string {
  const safe = version.replace(/[^0-9A-Za-z._-]/g, '') || 'latest';
  return `Pokerly-Android-v${safe}.apk`;
}

export type ApkCheck =
  | { state: 'ready'; release: ApkRelease }
  | { state: 'none' }
  | { state: 'error' };

async function fetchJson(url: string, timeoutMs = 15000): Promise<{ kind: 'ok'; data: any } | { kind: 'missing' } | { kind: 'error' }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json, application/json' },
      signal: controller.signal,
    });
    if (res.status === 404) return { kind: 'missing' };
    if (!res.ok) return { kind: 'error' };
    return { kind: 'ok', data: await res.json() };
  } catch {
    return { kind: 'error' };
  } finally {
    window.clearTimeout(timer);
  }
}

async function fetchGithubRelease(repo: string): Promise<ApkCheck> {
  const res = await fetchJson(`https://api.github.com/repos/${repo}/releases/latest`);
  if (res.kind !== 'ok') return { state: res.kind === 'missing' ? 'none' : 'error' };
  const data = res.data;
  // Drafts and prereleases are not "latest", but guard in case the API changes.
  if (!data || data.draft || data.prerelease) return { state: 'none' };
  const assets: any[] = Array.isArray(data.assets) ? data.assets : [];
  const asset = assets.find(a => typeof a?.name === 'string' && /\.apk$/i.test(a.name) && a.browser_download_url);
  if (!asset) return { state: 'none' };
  return {
    state: 'ready',
    release: {
      version: String(data.tag_name || 'latest').replace(/^v/i, ''),
      fileName: String(asset.name),
      sizeBytes: Number(asset.size) || 0,
      url: String(asset.browser_download_url),
      source: 'github',
      publishedAt: data.published_at,
    },
  };
}

async function fetchSiteApk(): Promise<ApkCheck> {
  const res = await fetchJson(SITE_APK_MANIFEST);
  if (res.kind === 'missing') return { state: 'none' };
  if (res.kind === 'error') return { state: 'error' };
  const data = res.data;
  if (!data || !data.version) return { state: 'none' };
  const file = typeof data.file === 'string' && /^[A-Za-z0-9._-]+\.apk$/.test(data.file) ? data.file : 'pokerly-android.apk';
  const version = String(data.version);
  return {
    state: 'ready',
    release: {
      version,
      fileName: apkFileName(version),
      sizeBytes: Number(data.sizeBytes) || 0,
      url: `/downloads/${file}`,
      source: 'site',
      publishedAt: typeof data.builtAt === 'string' ? data.builtAt : undefined,
    },
  };
}

let cachedCheck: ApkCheck | null = null;

export async function checkLatestApk(force = false): Promise<ApkCheck> {
  if (cachedCheck && !force) return cachedCheck;
  let check: ApkCheck;
  const repo = getGithubRepo();
  if (repo) {
    const fromGithub = await fetchGithubRelease(repo);
    check = fromGithub.state === 'ready' ? fromGithub : await fetchSiteApk();
  } else {
    check = await fetchSiteApk();
  }
  // Do not remember a failed check, so a later open can try again.
  if (check.state !== 'error') cachedCheck = check;
  return check;
}

export async function fetchLatestApk(): Promise<ApkRelease | null> {
  const check = await checkLatestApk();
  return check.state === 'ready' ? check.release : null;
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Downloads the APK with a progress callback. Returns false when the browser
// cannot stream the file (for example a cross-origin block), so the caller can
// fall back to a normal download link.
export async function downloadApk(
  release: ApkRelease,
  onProgress: (loaded: number, total: number) => void,
): Promise<boolean> {
  try {
    const res = await fetch(release.url, { cache: 'no-store' });
    if (!res.ok) return false;
    const total = Number(res.headers.get('content-length')) || release.sizeBytes || 0;
    const fileName = release.fileName || apkFileName(release.version);

    if (!res.body) {
      const blob = await res.blob();
      onProgress(blob.size, blob.size || total);
      triggerBlobDownload(blob, fileName);
      return true;
    }

    const reader = res.body.getReader();
    const chunks: BlobPart[] = [];
    let loaded = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        onProgress(loaded, total);
      }
    }
    const blob = new Blob(chunks, { type: 'application/vnd.android.package-archive' });
    onProgress(blob.size, blob.size || total);
    triggerBlobDownload(blob, fileName);
    return true;
  } catch {
    return false;
  }
}

export function triggerDirectDownload(release: ApkRelease): void {
  const a = document.createElement('a');
  a.href = release.url;
  a.download = release.fileName || apkFileName(release.version);
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent);
}

export function isSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /Safari/i.test(ua) && !/Chrome|CriOS|FxiOS|Edg|OPR|Android/i.test(ua);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}
