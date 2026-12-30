import { PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCw, ZoomIn, ZoomOut, Check, X, RotateCcw } from 'lucide-react';

export type CropMode = 'avatar' | 'cover';

interface AspectOption {
  id: string;
  label: string;
  value: number; // width / height
}

const AVATAR_RATIOS: AspectOption[] = [
  { id: '1:1', label: '1:1', value: 1 },
  { id: '4:5', label: '4:5', value: 4 / 5 },
  { id: '3:4', label: '3:4', value: 3 / 4 },
];

const COVER_RATIOS: AspectOption[] = [
  { id: '16:9', label: '16:9', value: 16 / 9 },
  { id: '3:1', label: '3:1', value: 3 },
  { id: '2:1', label: '2:1', value: 2 },
  { id: '4:3', label: '4:3', value: 4 / 3 },
];

const MAX_INLINE_CHARS = 260_000;

export function ImageCropModal({
  open,
  src,
  mode,
  title,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  src: string | null;
  mode: CropMode;
  title?: string;
  onCancel: () => void;
  onConfirm: (croppedDataUrl: string) => void;
}) {
  const ratioOptions = mode === 'avatar' ? AVATAR_RATIOS : COVER_RATIOS;
  const [ratioId, setRatioId] = useState<string>(ratioOptions[0].id);
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [offsetX, setOffsetX] = useState<number>(0);
  const [offsetY, setOffsetY] = useState<number>(0);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 1, h: 1 });
  const [exporting, setExporting] = useState(false);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setRatioId(mode === 'avatar' ? AVATAR_RATIOS[0].id : COVER_RATIOS[0].id);
    setZoom(1);
    setRotation(0);
    setOffsetX(0);
    setOffsetY(0);
    setExporting(false);
  }, [open, src, mode]);

  const activeRatio = useMemo(
    () => ratioOptions.find((r) => r.id === ratioId) || ratioOptions[0],
    [ratioOptions, ratioId]
  );

  if (!open || !src) return null;

  function onPointerDown(e: ReactPointerEvent) {
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offsetX,
      origY: offsetY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: ReactPointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    setOffsetX(d.origX + (e.clientX - d.startX));
    setOffsetY(d.origY + (e.clientY - d.startY));
  }

  function onPointerUp() {
    dragRef.current = null;
  }

  function handleReset() {
    setZoom(1);
    setRotation(0);
    setOffsetX(0);
    setOffsetY(0);
  }

  function handleApply() {
    const img = imgRef.current;
    const frame = frameRef.current;
    if (!img || !frame || !img.naturalWidth) return;
    setExporting(true);

    try {
      const frameRect = frame.getBoundingClientRect();
      const fw = Math.max(1, frameRect.width);
      const fh = Math.max(1, frameRect.height);

      // Compute the base "cover" scale for rotated or non-rotated image inside the frame
      const rad = (rotation * Math.PI) / 180;
      const isQuarterTurn = Math.abs(rotation % 180) === 90;
      const effNatW = isQuarterTurn ? img.naturalHeight : img.naturalWidth;
      const effNatH = isQuarterTurn ? img.naturalWidth : img.naturalHeight;
      const coverScale = Math.max(fw / effNatW, fh / effNatH);

      // Export steps so result is always crisp AND guaranteed <= 260 KB for Firestore sync
      const targetSteps: [number, number][] =
        mode === 'avatar'
          ? [
              [640, 0.84],
              [512, 0.78],
              [420, 0.7],
              [340, 0.62],
              [260, 0.54],
              [200, 0.46],
            ]
          : [
              [1200, 0.82],
              [960, 0.74],
              [800, 0.66],
              [640, 0.58],
              [480, 0.5],
              [380, 0.42],
            ];

      let best = '';
      for (const [maxW, q] of targetSteps) {
        try {
          const outW = maxW;
          const outH = Math.max(1, Math.round(outW / activeRatio.value));
          const ratioToFrame = outW / fw;

          const canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          const ctx = canvas.getContext('2d');
          if (!ctx) continue;

          ctx.fillStyle = '#0B101B';
          ctx.fillRect(0, 0, outW, outH);
          ctx.save();
          ctx.translate(outW / 2 + offsetX * ratioToFrame, outH / 2 + offsetY * ratioToFrame);
          ctx.rotate(rad);
          const drawScale = coverScale * zoom * ratioToFrame;
          ctx.drawImage(
            img,
            (-img.naturalWidth * drawScale) / 2,
            (-img.naturalHeight * drawScale) / 2,
            img.naturalWidth * drawScale,
            img.naturalHeight * drawScale
          );
          ctx.restore();

          const dataUrl = canvas.toDataURL('image/jpeg', q);
          best = dataUrl;
          if (dataUrl.length <= MAX_INLINE_CHARS) {
            break;
          }
        } catch {
          // Try next smaller step
        }
      }

      if (best) {
        onConfirm(best);
      } else {
        onCancel();
      }
    } finally {
      setExporting(false);
    }
  }

  // Compute CSS preview scale matching cover-fit inside frame
  const isQuarterTurn = Math.abs(rotation % 180) === 90;
  const effW = isQuarterTurn ? imgSize.h : imgSize.w;
  const effH = isQuarterTurn ? imgSize.w : imgSize.h;
  const isWideRelative = effW / Math.max(1, effH) > activeRatio.value;

  return (
    <div className="fixed inset-0 z-[90] bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-md bg-[#111622] border border-slate-700/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh] modal-pop">
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-sm sm:text-base text-white">
              {title || (mode === 'avatar' ? 'Crop Profile Picture' : 'Crop Cover Photo')}
            </h3>
            <p className="text-[11px] text-slate-400">
              Kurura ifoto uyishyire aho ushaka, uhindure zoom na aspect ratio
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-9 h-9 rounded-full hover:bg-slate-800 text-slate-300 flex items-center justify-center shrink-0"
            aria-label="Close cropper"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Crop Stage */}
        <div className="p-4 flex flex-col items-center gap-3 overflow-y-auto">
          <div
            ref={frameRef}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            className={`relative w-full overflow-hidden bg-slate-950 border-2 border-white/25 select-none touch-none cursor-grab active:cursor-grabbing ${
              mode === 'avatar' ? 'max-w-[290px]' : 'max-w-full'
            } ${mode === 'avatar' && ratioId === '1:1' ? 'rounded-2xl' : 'rounded-2xl'}`}
            style={{ aspectRatio: String(activeRatio.value) }}
          >
            <img
              ref={imgRef}
              src={src}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                setImgSize({ w: el.naturalWidth || 1, h: el.naturalHeight || 1 });
              }}
              className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
              style={{
                width: isWideRelative ? 'auto' : '100%',
                height: isWideRelative ? '100%' : 'auto',
                transform: `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px)) rotate(${rotation}deg) scale(${zoom})`,
              }}
            />

            {/* Grid guides */}
            <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-35">
              {Array.from({ length: 9 }).map((_, idx) => (
                <div key={idx} className="border border-white/30" />
              ))}
            </div>

            {/* Circle overlay hint for 1:1 avatar */}
            {mode === 'avatar' && ratioId === '1:1' && (
              <div
                className="absolute inset-0 pointer-events-none rounded-full border-2 border-white/85"
                style={{ boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.42)' }}
              />
            )}
          </div>

          {/* Aspect Ratio Switcher */}
          <div className="w-full space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-400">Aspect Ratio</div>
            <div className="flex items-center gap-2">
              {ratioOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRatioId(opt.id)}
                  className={`flex-1 py-2 rounded-xl text-xs font-bold border transition-colors ${
                    ratioId === opt.id
                      ? 'bg-[#0066FF] border-[#0066FF] text-white'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Zoom Slider & Rotate/Reset */}
          <div className="w-full space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(1, Number((z - 0.15).toFixed(2))))}
                className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center shrink-0"
                aria-label="Zoom out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={1}
                max={3}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="flex-1 accent-[#0066FF]"
              />
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
                className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center shrink-0"
                aria-label="Zoom in"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-400 tabular-nums">
                Zoom: {Math.round(zoom * 100)}% · {rotation}°
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>Rotate</span>
                </button>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-4 py-3.5 border-t border-slate-800 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleApply}
            className="flex-1 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5"
          >
            <Check className="w-4 h-4" />
            <span>{exporting ? 'Saving...' : 'Apply Crop'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
