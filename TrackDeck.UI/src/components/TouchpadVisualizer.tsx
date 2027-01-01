import { Lock } from 'lucide-react';
import type { MutableRefObject, PointerEvent as ReactPointerEvent } from 'react';
import { useEffect, useRef } from 'react';
import type { TouchContact } from '../types/trackdeck';

interface TouchpadVisualizerProps {
  contactsRef: MutableRefObject<TouchContact[]>;
  subscribeTouch: (listener: (contacts: TouchContact[]) => void) => () => void;
  isLocked: boolean;
  isHosted: boolean;
  touchpadName: string;
}

const CONTACT_COLORS = [
  { core: '#67e8f9', glow: 'rgba(34, 211, 238, 0.72)', ring: 'rgba(34, 211, 238, 0.45)', border: 'rgba(103, 232, 249, 0.45)' },
  { core: '#c4b5fd', glow: 'rgba(167, 139, 250, 0.72)', ring: 'rgba(167, 139, 250, 0.45)', border: 'rgba(196, 181, 253, 0.45)' },
  { core: '#6ee7b7', glow: 'rgba(52, 211, 153, 0.72)', ring: 'rgba(52, 211, 153, 0.45)', border: 'rgba(110, 231, 183, 0.45)' },
  { core: '#fcd34d', glow: 'rgba(251, 191, 36, 0.72)', ring: 'rgba(251, 191, 36, 0.45)', border: 'rgba(252, 211, 77, 0.45)' },
  { core: '#fda4af', glow: 'rgba(251, 113, 133, 0.72)', ring: 'rgba(251, 113, 133, 0.45)', border: 'rgba(253, 164, 175, 0.45)' },
];

const MAX_DOTS = 10;

export function TouchpadVisualizer({
  contactsRef,
  subscribeTouch,
  isLocked,
  isHosted,
  touchpadName,
}: TouchpadVisualizerProps) {
  const surfaceRef = useRef<HTMLDivElement>(null);
  const idleRef = useRef<HTMLDivElement>(null);
  const previewContactsRef = useRef<TouchContact[]>([]);
  const activeRef = useRef<TouchContact[]>([]);

  const groupRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lineXRefs = useRef<(HTMLDivElement | null)[]>([]);
  const lineYRefs = useRef<(HTMLDivElement | null)[]>([]);
  const bloomRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ringRefs = useRef<(HTMLDivElement | null)[]>([]);
  const dotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const idRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const labelWrapRefs = useRef<(HTMLDivElement | null)[]>([]);
  const labelDotRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const labelIdRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const labelCoordRefs = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    const unsub = subscribeTouch((list) => {
      activeRef.current = list;
    });
    if (isHosted) activeRef.current = contactsRef.current;

    let rafId = 0;
    const render = () => {
      const list = activeRef.current;
      let count = 0;

      for (let i = 0; i < MAX_DOTS; i++) {
        const g = groupRefs.current[i];
        if (!g) continue;
        const c = list[i];
        if (!c || !c.isDown) {
          g.style.display = 'none';
          continue;
        }

        count++;
        const palette = CONTACT_COLORS[Math.abs(c.contactId) % CONTACT_COLORS.length];
        const leftPct = `${(c.x * 100).toFixed(3)}%`;
        const topPct = `${(c.y * 100).toFixed(3)}%`;
        const flipX = c.x > 0.72;
        const flipY = c.y < 0.16;

        g.style.display = 'block';

        const lx = lineXRefs.current[i];
        if (lx) {
          lx.style.left = leftPct;
          lx.style.backgroundColor = palette.core;
        }
        const ly = lineYRefs.current[i];
        if (ly) {
          ly.style.top = topPct;
          ly.style.backgroundColor = palette.core;
        }
        const bloom = bloomRefs.current[i];
        if (bloom) {
          bloom.style.left = leftPct;
          bloom.style.top = topPct;
          bloom.style.background = `radial-gradient(circle, ${palette.glow} 0%, transparent 68%)`;
        }
        const ring = ringRefs.current[i];
        if (ring) {
          ring.style.left = leftPct;
          ring.style.top = topPct;
          ring.style.borderColor = palette.ring;
        }
        const dot = dotRefs.current[i];
        if (dot) {
          dot.style.left = leftPct;
          dot.style.top = topPct;
          dot.style.borderColor = palette.core;
          dot.style.boxShadow = `0 0 22px ${palette.glow}, inset 0 0 10px ${palette.glow}`;
        }
        const idEl = idRefs.current[i];
        if (idEl) {
          idEl.textContent = String(c.contactId);
          idEl.style.color = palette.core;
        }
        const lw = labelWrapRefs.current[i];
        if (lw) {
          lw.style.left = leftPct;
          lw.style.top = topPct;
          lw.style.borderColor = palette.border;
          lw.style.marginLeft = flipX ? '-18px' : '18px';
          lw.style.transform = `translate(${flipX ? '-100%' : '0'}, ${
            flipY ? '24px' : 'calc(-100% - 16px)'
          })`;
        }
        const lDot = labelDotRefs.current[i];
        if (lDot) lDot.style.backgroundColor = palette.core;
        const lId = labelIdRefs.current[i];
        if (lId) lId.textContent = `ID ${c.contactId}`;
        const lCoord = labelCoordRefs.current[i];
        if (lCoord) lCoord.textContent = `(${c.x.toFixed(3)}, ${c.y.toFixed(3)})`;
      }

      if (idleRef.current) {
        idleRef.current.style.display = count === 0 ? 'flex' : 'none';
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      unsub();
      window.cancelAnimationFrame(rafId);
    };
  }, [contactsRef, isHosted, subscribeTouch]);

  const updatePreviewPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isHosted || !surfaceRef.current) return;
    const rect = surfaceRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const id = e.pointerId % 10;

    const next = previewContactsRef.current.filter((c) => c.contactId !== id);
    next.push({ contactId: id, x, y, isDown: true });
    previewContactsRef.current = next;
    activeRef.current = next;
  };

  const removePreviewPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isHosted) return;
    const id = e.pointerId % 10;
    const next = previewContactsRef.current.filter((c) => c.contactId !== id);
    previewContactsRef.current = next;
    activeRef.current = next;
  };

  return (
    <section className="relative flex min-h-0 flex-1 items-center justify-center">
      <div
        ref={surfaceRef}
        onPointerDown={(e) => {
          if (!isHosted) {
            e.currentTarget.setPointerCapture(e.pointerId);
            updatePreviewPointer(e);
          }
        }}
        onPointerMove={(e) => {
          if (!isHosted && e.buttons > 0) updatePreviewPointer(e);
        }}
        onPointerUp={removePreviewPointer}
        onPointerCancel={removePreviewPointer}
        className={`glass-panel touchpad-grid relative aspect-[16/10] w-full max-w-[1160px] overflow-hidden rounded-[28px] transition-all duration-300 ${
          isLocked
            ? 'border-amber-400/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_0_80px_-28px_rgba(245,158,11,0.35)]'
            : ''
        }`}
        style={{ maxHeight: '100%' }}
      >
        <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/[0.045]" />
        <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-white/[0.045]" />
        <span className="pointer-events-none absolute left-4 top-4 h-3 w-3 rounded-tl border-l border-t border-white/15" />
        <span className="pointer-events-none absolute right-4 top-4 h-3 w-3 rounded-tr border-r border-t border-white/15" />
        <span className="pointer-events-none absolute bottom-4 left-4 h-3 w-3 rounded-bl border-b border-l border-white/15" />
        <span className="pointer-events-none absolute bottom-4 right-4 h-3 w-3 rounded-br border-b border-r border-white/15" />

        <div className="pointer-events-none absolute left-6 top-4 font-mono text-[10px] text-zinc-600">0.0, 0.0</div>
        <div className="pointer-events-none absolute right-6 top-4 font-mono text-[10px] text-zinc-600">1.0, 0.0</div>
        <div className="pointer-events-none absolute bottom-4 left-6 font-mono text-[10px] text-zinc-600">0.0, 1.0</div>
        <div className="pointer-events-none absolute bottom-4 right-6 font-mono text-[10px] text-zinc-600">1.0, 1.0</div>

        {isLocked && (
          <div className="pointer-events-none absolute left-1/2 top-4 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-amber-400/35 bg-amber-500/15 px-3 py-1 font-mono text-[11px] font-medium text-amber-200 backdrop-blur-md">
            <Lock className="h-3 w-3" />
            <span>CURSOR LOCKED · PRESS ESC TO RELEASE</span>
          </div>
        )}

        <div
          ref={idleRef}
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center"
        >
          <div className="h-12 w-12 rounded-full border border-white/[0.08] bg-white/[0.02] p-3">
            <div className="h-full w-full rounded-full border border-dashed border-white/20" />
          </div>
          <p className="text-sm font-medium text-zinc-300">
            {isHosted ? 'Touch your Precision Touchpad' : 'Browser Preview Mode'}
          </p>
          <p className="max-w-sm text-xs text-zinc-500">
            {isHosted
              ? 'Raw HID contacts (ContactId, X, Y) render via requestAnimationFrame at full refresh rate.'
              : 'Drag inside this pad to preview dot rendering.'}
          </p>
          {isHosted && touchpadName && touchpadName !== 'None' && (
            <span className="mt-1 rounded-full border border-white/[0.07] bg-white/[0.02] px-2.5 py-0.5 font-mono text-[10px] text-zinc-500">
              {touchpadName}
            </span>
          )}
        </div>

        {Array.from({ length: MAX_DOTS }).map((_, i) => (
          <div
            key={i}
            ref={(el) => {
              groupRefs.current[i] = el;
            }}
            className="pointer-events-none absolute inset-0"
            style={{ display: 'none' }}
          >
            <div
              ref={(el) => {
                lineXRefs.current[i] = el;
              }}
              className="absolute inset-y-0 w-px opacity-25"
            />
            <div
              ref={(el) => {
                lineYRefs.current[i] = el;
              }}
              className="absolute inset-x-0 h-px opacity-25"
            />
            <div
              ref={(el) => {
                bloomRefs.current[i] = el;
              }}
              className="absolute h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full opacity-45"
            />
            <div
              ref={(el) => {
                ringRefs.current[i] = el;
              }}
              className="animate-touch-ring absolute h-11 w-11 rounded-full border"
            />
            <div
              ref={(el) => {
                dotRefs.current[i] = el;
              }}
              className="absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 bg-black/40 backdrop-blur-sm"
            >
              <span
                ref={(el) => {
                  idRefs.current[i] = el;
                }}
                className="font-mono text-[11px] font-bold leading-none tabular-nums"
              />
            </div>
            <div
              ref={(el) => {
                labelWrapRefs.current[i] = el;
              }}
              className="absolute rounded-lg border bg-black/80 px-2.5 py-1 font-mono text-[11px] leading-tight backdrop-blur-md"
            >
              <div className="flex items-center gap-1.5">
                <span
                  ref={(el) => {
                    labelDotRefs.current[i] = el;
                  }}
                  className="h-1.5 w-1.5 rounded-full"
                />
                <span
                  ref={(el) => {
                    labelIdRefs.current[i] = el;
                  }}
                  className="font-semibold text-white"
                />
              </div>
              <div
                ref={(el) => {
                  labelCoordRefs.current[i] = el;
                }}
                className="mt-0.5 tabular-nums text-zinc-300"
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
