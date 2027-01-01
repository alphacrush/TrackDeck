import { Check, Copy, Smartphone, Wifi, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';

interface PhoneConnectModalProps {
  urls: string[];
  connectedCount: number;
  serverRunning: boolean;
  onClose: () => void;
}

export function PhoneConnectModal({
  urls,
  connectedCount,
  serverRunning,
  onClose,
}: PhoneConnectModalProps) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [copied, setCopied] = useState(false);

  const activeUrl = urls[selectedIdx] ?? urls[0] ?? 'http://localhost:8765/?mode=phone';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-panel relative w-full max-w-md rounded-3xl p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-xl p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-cyan-400/30 bg-cyan-500/15 text-cyan-300">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">Connect Android Phone</h2>
            <p className="flex items-center gap-1.5 text-xs text-zinc-400">
              <Wifi className={`h-3 w-3 ${serverRunning ? 'text-emerald-400' : 'text-rose-400'}`} />
              <span>
                {serverRunning
                  ? `${connectedCount} ${connectedCount === 1 ? 'device' : 'devices'} connected`
                  : 'Server offline (port 8765)'}
              </span>
            </p>
          </div>
        </div>

        {/* Crisp Scannable QR Code */}
        <div className="mt-5 flex flex-col items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-5">
          <div className="rounded-2xl bg-white p-3 shadow-lg">
            <QRCodeSVG value={activeUrl} size={184} level="M" includeMargin={false} />
          </div>

          <div className="flex w-full items-center gap-2 rounded-xl border border-white/10 bg-black/70 px-3 py-2">
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-cyan-200">
              {activeUrl}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="flex shrink-0 items-center gap-1 rounded-lg border border-white/10 bg-white/[0.06] px-2 py-1 text-[10px] font-medium text-zinc-200 transition hover:bg-white/[0.12]"
            >
              {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          {urls.length > 1 && (
            <div className="flex flex-wrap justify-center gap-1.5">
              {urls.map((u, idx) => (
                <button
                  key={u}
                  type="button"
                  onClick={() => setSelectedIdx(idx)}
                  className={`rounded-lg border px-2 py-0.5 font-mono text-[10px] transition ${
                    idx === selectedIdx
                      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
                      : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white'
                  }`}
                >
                  {u.replace('http://', '').replace('/?mode=phone', '')}
                </button>
              ))}
            </div>
          )}
        </div>

        <ol className="mt-4 space-y-1.5 text-xs text-zinc-400">
          <li>1. Make sure your phone is on the <strong className="text-zinc-200">same Wi-Fi</strong> as this PC.</li>
          <li>2. Scan the QR code with your Android camera and open in Chrome.</li>
          <li>3. Rotate landscape — tap <strong className="text-zinc-200">Add to Home Screen</strong> for full-screen app mode!</li>
        </ol>
        <p className="mt-3 rounded-xl border border-amber-400/20 bg-amber-500/[0.07] px-3 py-2 text-[11px] text-amber-200/90">
          If your phone can&apos;t load the page, allow <strong className="text-white">TrackDeck.Engine.exe</strong> through Windows Defender Firewall on Private networks.
        </p>
      </div>
    </div>
  );
}
