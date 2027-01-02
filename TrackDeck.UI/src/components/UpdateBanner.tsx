import { AlertCircle, CheckCircle2, Download, ExternalLink, Loader2, X } from 'lucide-react';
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

export function UpdateBanner({ update, onDownloadAndInstall, onDismiss }: UpdateBannerProps) {
  if (!update || update.state === 'idle' || update.state === 'checking') {
    return null;
  }

  const isBusy = update.state === 'downloading' || update.state === 'installing';

  return (
    <div
      role="status"
      className={`fixed right-4 top-14 z-50 w-80 rounded-2xl border bg-[#0b0b0e] p-3.5 shadow-[0_24px_60px_rgba(0,0,0,0.95)] ${
        update.state === 'available' || isBusy
          ? 'border-cyan-400/40'
          : update.state === 'upToDate'
            ? 'border-emerald-400/35'
            : 'border-rose-400/35'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          {update.state === 'available' && (
            <Download className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" />
          )}
          {isBusy && (
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-cyan-300" />
          )}
          {update.state === 'upToDate' && (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
          )}
          {update.state === 'error' && (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          )}

          <div className="min-w-0">
            <div className="text-xs font-semibold text-white">
              {update.state === 'available' && `Update Available · v${update.latestVersion}`}
              {update.state === 'downloading' && `Downloading v${update.latestVersion}`}
              {update.state === 'installing' && `Installing v${update.latestVersion}`}
              {update.state === 'upToDate' && 'Up to Date'}
              {update.state === 'error' && 'Update Check'}
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
              {update.message}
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

      {update.state === 'available' && (
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={onDownloadAndInstall}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-cyan-500 py-1.5 text-[11px] font-semibold text-black transition hover:bg-cyan-400"
          >
            <Download className="h-3.5 w-3.5" />
            Download &amp; Update
          </button>
          {update.releaseUrl && (
            <a
              href={update.releaseUrl}
              target="_blank"
              rel="noreferrer"
              title="View release notes on GitHub"
              className="flex items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 transition hover:bg-white/[0.1] hover:text-white"
            >
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}
