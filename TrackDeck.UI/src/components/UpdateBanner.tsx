import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import type { UpdateStatusEvent } from '../types/trackdeck';

interface UpdateBannerProps {
  update: UpdateStatusEvent | null;
  onDownloadAndInstall: () => void;
  onDismiss: () => void;
}

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function stripInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .trim();
}

function parseReleaseHighlights(raw: string): string[] {
  if (!raw) return [];
  const items: string[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    // Stop before install/prerequisites sections so only highlights are shown
    if (/^##\s+(install|prerequisites|download|checksum|sha-256)/i.test(line)) break;
    // Skip images, rules, blockquotes, headers, and footer credits
    if (line.startsWith('![') || line.startsWith('---') || line.startsWith('>')) continue;
    if (line.startsWith('#')) continue;
    if (/developed by saril/i.test(line)) continue;
    if (/^[-*]\s+/.test(line)) {
      const cleaned = stripInlineMarkdown(line.replace(/^[-*]\s+/, ''));
      if (cleaned) items.push(cleaned);
    } else if (items.length === 0 && line.length > 10 && !/^\d+\./.test(line)) {
      items.push(stripInlineMarkdown(line));
    }
    if (items.length >= 6) break;
  }
  return items;
}

export function UpdateBanner({ update, onDownloadAndInstall, onDismiss }: UpdateBannerProps) {
  if (!update || update.state === 'idle' || update.state === 'checking') {
    return null;
  }

  const isBusy = update.state === 'downloading' || update.state === 'installing';
  const highlights =
    update.state === 'available' || isBusy
      ? parseReleaseHighlights(update.releaseNotes)
      : [];

  return (
    <div
      role="dialog"
      aria-label="TrackDeck Update"
      className={`fixed right-4 top-14 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-2xl border bg-[#0b0b0e] p-4 shadow-[0_28px_72px_rgba(0,0,0,0.95)] ${
        update.state === 'available' || isBusy
          ? 'border-cyan-400/45'
          : update.state === 'upToDate'
            ? 'border-emerald-400/35'
            : 'border-rose-400/35'
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-start gap-2.5">
          {update.state === 'available' && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
              <Sparkles className="h-4 w-4" />
            </div>
          )}
          {isBusy && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-cyan-500/15 text-cyan-300">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          )}
          {update.state === 'upToDate' && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
            </div>
          )}
          {update.state === 'error' && (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-500/15 text-rose-400">
              <AlertCircle className="h-4 w-4" />
            </div>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-white">
              <span>
                {update.state === 'available' && 'Update Available'}
                {update.state === 'downloading' && `Downloading v${update.latestVersion}...`}
                {update.state === 'installing' && `Installing v${update.latestVersion}...`}
                {update.state === 'upToDate' && 'You’re Up to Date'}
                {update.state === 'error' && 'Update Check'}
              </span>
              {(update.state === 'available' || isBusy) && update.latestVersion && (
                <span className="rounded-md border border-cyan-400/30 bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cyan-200">
                  v{update.currentVersion} → v{update.latestVersion}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
              {update.state === 'installing'
                ? 'TrackDeck will close, update, and relaunch automatically.'
                : update.message}
            </p>
          </div>
        </div>

        {!isBusy && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss update notification"
            className="rounded-md p-1 text-zinc-500 transition hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {/* What's New notes directly inside the app */}
      {highlights.length > 0 && (update.state === 'available' || update.state === 'downloading') && (
        <div className="mt-3 rounded-xl border border-white/[0.07] bg-black/50 p-2.5">
          <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-cyan-300/90">
            What&apos;s New
          </div>
          <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11px] leading-snug text-zinc-300">
            {highlights.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-cyan-400" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Download progress */}
      {update.state === 'downloading' && (
        <div className="mt-3 space-y-1">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
            <div
              className="h-full rounded-full bg-cyan-400 transition-[width] duration-150"
              style={{ width: `${Math.max(2, Math.min(100, update.progress))}%` }}
            />
          </div>
          <div className="flex justify-between font-mono text-[10px] tabular-nums text-zinc-500">
            <span>{update.progress}%</span>
            <span>
              {formatMb(update.downloadedBytes)} / {formatMb(update.assetSize)}
            </span>
          </div>
        </div>
      )}

      {/* Primary Action */}
      {update.state === 'available' && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={onDownloadAndInstall}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 py-2 text-[11px] font-semibold text-black transition hover:bg-cyan-400"
          >
            <Download className="h-3.5 w-3.5" />
            Update &amp; Relaunch
            {update.assetSize > 0 ? ` (${formatMb(update.assetSize)})` : ''}
          </button>
          {update.releaseUrl && (
            <a
              href={update.releaseUrl}
              target="_blank"
              rel="noreferrer"
              title="Open release on GitHub"
              className="flex items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] p-2 text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
