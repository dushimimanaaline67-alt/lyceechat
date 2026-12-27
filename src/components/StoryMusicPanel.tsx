import { ChangeEvent, PointerEvent, useEffect, useRef, useState } from 'react';
import { Music, Pause, Play, Plus, ShieldAlert, Trash2, Upload } from 'lucide-react';
import {
  formatAudioTime,
  MAX_STORY_DURATION_SEC,
  MIN_STORY_DURATION_SEC,
  type LocalAudioTrack,
} from '../utils/storyAudio';

export function StoryMusicPanel({
  tracks,
  activeTrackId,
  trimStartSec,
  trimEndSec,
  maxDurationSec,
  uploadAudioAllowed,
  importing,
  onImportFile,
  onSelectTrack,
  onRemoveTrack,
  onTrimChange,
  onToggleUploadAllowed,
  onAddMusicSticker,
}: {
  tracks: LocalAudioTrack[];
  activeTrackId: string | null;
  trimStartSec: number;
  trimEndSec: number;
  maxDurationSec: number;
  uploadAudioAllowed: boolean;
  importing: boolean;
  onImportFile: (file: File) => Promise<void>;
  onSelectTrack: (trackId: string | null) => void;
  onRemoveTrack: (trackId: string) => void;
  onTrimChange: (startSec: number, endSec: number) => void;
  onToggleUploadAllowed: (allowed: boolean) => void;
  onAddMusicSticker: (track: LocalAudioTrack) => void;
}) {
  const activeTrack = tracks.find((t) => t.id === activeTrackId) || null;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const waveformRef = useRef<HTMLDivElement | null>(null);
  const dragModeRef = useRef<'start' | 'end' | 'window' | null>(null);
  const dragAnchorXRef = useRef(0);
  const dragOrigStartRef = useRef(0);
  const dragOrigEndRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(trimStartSec);

  const capDuration = Math.min(MAX_STORY_DURATION_SEC, maxDurationSec);
  const totalDuration = activeTrack?.durationSec || 30;
  const safeStart = Math.max(0, Math.min(trimStartSec, Math.max(0, totalDuration - 1)));
  const safeEnd = Math.max(
    safeStart + Math.min(MIN_STORY_DURATION_SEC, totalDuration),
    Math.min(trimEndSec, totalDuration, safeStart + capDuration)
  );
  const selectedLen = Math.max(1, safeEnd - safeStart);

  useEffect(() => {
    setPlaying(false);
    setPlayhead(safeStart);
    if (audioRef.current) {
      audioRef.current.pause();
    }
  }, [activeTrackId]);

  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  function stopPreview() {
    if (audioRef.current) audioRef.current.pause();
    setPlaying(false);
  }

  function togglePlay() {
    const el = audioRef.current;
    if (!el || !activeTrack) return;
    if (playing) {
      stopPreview();
      return;
    }
    try {
      el.currentTime = safeStart;
      setPlayhead(safeStart);
      el.play()
        .then(() => setPlaying(true))
        .catch(() => setPlaying(false));
    } catch {
      setPlaying(false);
    }
  }

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    await onImportFile(file);
    e.target.value = '';
  }

  function clientXToSec(clientX: number): number {
    const rect = waveformRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * totalDuration;
  }

  function startDrag(mode: 'start' | 'end' | 'window', e: PointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    stopPreview();
    dragModeRef.current = mode;
    dragAnchorXRef.current = e.clientX;
    dragOrigStartRef.current = safeStart;
    dragOrigEndRef.current = safeEnd;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function moveDrag(e: PointerEvent) {
    const mode = dragModeRef.current;
    if (!mode) return;
    const rect = waveformRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;

    const minLen = Math.min(MIN_STORY_DURATION_SEC, totalDuration);

    if (mode === 'start') {
      const target = clientXToSec(e.clientX);
      const nextStart = Math.max(0, Math.min(target, dragOrigEndRef.current - minLen));
      const clampedStart = Math.max(nextStart, dragOrigEndRef.current - capDuration);
      onTrimChange(Number(clampedStart.toFixed(1)), Number(dragOrigEndRef.current.toFixed(1)));
      setPlayhead(clampedStart);
    } else if (mode === 'end') {
      const target = clientXToSec(e.clientX);
      const nextEnd = Math.min(
        totalDuration,
        Math.max(target, dragOrigStartRef.current + minLen)
      );
      const clampedEnd = Math.min(nextEnd, dragOrigStartRef.current + capDuration);
      onTrimChange(Number(dragOrigStartRef.current.toFixed(1)), Number(clampedEnd.toFixed(1)));
    } else {
      const dxSec = ((e.clientX - dragAnchorXRef.current) / rect.width) * totalDuration;
      const winLen = dragOrigEndRef.current - dragOrigStartRef.current;
      const nextStart = Math.max(0, Math.min(totalDuration - winLen, dragOrigStartRef.current + dxSec));
      onTrimChange(Number(nextStart.toFixed(1)), Number((nextStart + winLen).toFixed(1)));
      setPlayhead(nextStart);
    }
  }

  function endDrag() {
    dragModeRef.current = null;
  }

  const startPct = totalDuration > 0 ? (safeStart / totalDuration) * 100 : 0;
  const widthPct = totalDuration > 0 ? ((safeEnd - safeStart) / totalDuration) * 100 : 100;
  const playheadPct = totalDuration > 0 ? (playhead / totalDuration) * 100 : 0;

  return (
    <div className="space-y-4">
      {/* Device Audio Picker */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="font-display font-bold text-sm text-white">Local Music</h4>
          <p className="text-[11px] text-slate-400">
            Select MP3, M4A, AAC, or WAV from your device
          </p>
        </div>
        <label className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0 tap-bounce">
          <Upload className="w-3.5 h-3.5" />
          <span>{importing ? 'Loading...' : 'Import'}</span>
          <input
            type="file"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/ogg,audio/*"
            onChange={handleFileChange}
            disabled={importing}
            className="hidden"
          />
        </label>
      </div>

      {/* Active Track Trimmer */}
      {activeTrack && (
        <div className="rounded-2xl bg-slate-900 border border-slate-700/80 p-3.5 space-y-3">
          <audio
            ref={audioRef}
            src={activeTrack.objectUrl}
            preload="auto"
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setPlayhead(t);
              if (t >= safeEnd) {
                e.currentTarget.pause();
                setPlaying(false);
                setPlayhead(safeStart);
              }
            }}
            onEnded={() => {
              setPlaying(false);
              setPlayhead(safeStart);
            }}
            className="hidden"
          />

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={togglePlay}
              className="w-10 h-10 rounded-full bg-[#0066FF] hover:bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 tap-bounce"
              aria-label={playing ? 'Pause preview' : 'Play preview'}
            >
              {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-white truncate">{activeTrack.name}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {activeTrack.format} · Full {formatAudioTime(totalDuration)}
                {!activeTrack.decoded ? ' · Approx. waveform' : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onAddMusicSticker(activeTrack)}
              className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] font-semibold flex items-center gap-1 shrink-0"
              title="Add Music Sticker to Canvas"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Sticker</span>
            </button>
          </div>

          {/* Start / End / Selected readouts */}
          <div className="flex items-center justify-between text-[11px] tabular-nums">
            <span className="text-sky-400 font-semibold">
              Start {formatAudioTime(safeStart, true)}
            </span>
            <span className="text-white font-semibold">
              {selectedLen.toFixed(1)}s / {capDuration}s max
            </span>
            <span className="text-sky-400 font-semibold">
              End {formatAudioTime(safeEnd, true)}
            </span>
          </div>

          {/* Interactive Draggable Waveform */}
          <div
            ref={waveformRef}
            className="relative h-16 rounded-xl bg-black/60 px-1 py-2 flex items-center gap-[2px] select-none touch-none overflow-hidden"
          >
            {activeTrack.peaks.map((amp, idx) => {
              const barTime = (idx / Math.max(1, activeTrack.peaks.length - 1)) * totalDuration;
              const inWindow = barTime >= safeStart && barTime <= safeEnd;
              const passed = playing && barTime >= safeStart && barTime <= playhead;
              return (
                <div
                  key={idx}
                  className="flex-1 h-full flex items-center justify-center pointer-events-none"
                >
                  <span
                    className={`w-full rounded-full ${
                      passed ? 'bg-white' : inWindow ? 'bg-[#38BDF8]' : 'bg-slate-700'
                    }`}
                    style={{ height: `${Math.round(amp * 92)}%` }}
                  />
                </div>
              );
            })}

            {/* Active Window (drag middle to slide selection) */}
            <div
              onPointerDown={(e) => startDrag('window', e)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute inset-y-0 bg-[#0066FF]/20 border-y-2 border-[#38BDF8] cursor-grab active:cursor-grabbing"
              style={{
                left: `${startPct}%`,
                width: `${Math.max(4, widthPct)}%`,
              }}
            />

            {/* Start Handle */}
            <button
              type="button"
              onPointerDown={(e) => startDrag('start', e)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              aria-label="Drag start marker"
              className="absolute inset-y-0 w-4 -ml-2 bg-[#38BDF8] rounded-l-md flex items-center justify-center cursor-ew-resize z-20 shadow-lg"
              style={{ left: `${startPct}%` }}
            >
              <span className="w-0.5 h-6 bg-slate-950 rounded-full" />
            </button>

            {/* End Handle */}
            <button
              type="button"
              onPointerDown={(e) => startDrag('end', e)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              aria-label="Drag end marker"
              className="absolute inset-y-0 w-4 -ml-2 bg-[#38BDF8] rounded-r-md flex items-center justify-center cursor-ew-resize z-20 shadow-lg"
              style={{ left: `${startPct + widthPct}%` }}
            >
              <span className="w-0.5 h-6 bg-slate-950 rounded-full" />
            </button>

            {/* Live playhead */}
            {playing && (
              <div
                className="absolute inset-y-0 w-0.5 bg-white shadow z-30 pointer-events-none"
                style={{ left: `${playheadPct}%` }}
              />
            )}
          </div>

          {/* Precise Sliders */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                <span>Start</span>
                <span>{formatAudioTime(safeStart, true)}</span>
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(0.5, totalDuration - Math.min(MIN_STORY_DURATION_SEC, totalDuration))}
                step={0.1}
                value={safeStart}
                onChange={(e) => {
                  stopPreview();
                  const s = Number(e.target.value);
                  const nextEnd = Math.min(
                    totalDuration,
                    Math.max(s + Math.min(MIN_STORY_DURATION_SEC, totalDuration), Math.min(safeEnd, s + capDuration))
                  );
                  onTrimChange(Number(s.toFixed(1)), Number(nextEnd.toFixed(1)));
                }}
                className="w-full accent-[#38BDF8]"
              />
            </label>
            <label className="block space-y-1">
              <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                <span>Duration</span>
                <span>{selectedLen.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={Math.min(MIN_STORY_DURATION_SEC, totalDuration)}
                max={Math.min(capDuration, Math.max(MIN_STORY_DURATION_SEC, totalDuration - safeStart))}
                step={0.5}
                value={selectedLen}
                onChange={(e) => {
                  stopPreview();
                  const len = Number(e.target.value);
                  onTrimChange(
                    Number(safeStart.toFixed(1)),
                    Number(Math.min(totalDuration, safeStart + len).toFixed(1))
                  );
                }}
                className="w-full accent-[#38BDF8]"
              />
            </label>
          </div>

          {/* Explicit Opt-in Upload + Copyright Notice */}
          <label className="flex items-start gap-2.5 p-2.5 rounded-xl bg-amber-950/35 border border-amber-700/50 cursor-pointer">
            <input
              type="checkbox"
              checked={uploadAudioAllowed}
              onChange={(e) => onToggleUploadAllowed(e.target.checked)}
              className="mt-0.5 accent-[#0066FF]"
            />
            <div className="text-[11px] leading-snug text-amber-200">
              <div className="font-semibold flex items-center gap-1">
                <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                <span>Upload trimmed audio with my story</span>
              </div>
              <p className="text-amber-200/80 mt-0.5">
                Off by default: imported music stays on your device unless you check this box. You are responsible for having permission to share copyrighted music.
              </p>
            </div>
          </label>
        </div>
      )}

      {/* Session Music Library */}
      {tracks.length > 0 ? (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-400">
            Imported songs ({tracks.length})
          </div>
          {tracks.map((track) => {
            const isActive = track.id === activeTrackId;
            return (
              <div
                key={track.id}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border transition-colors ${
                  isActive
                    ? 'bg-[#0066FF]/15 border-[#0066FF]/60'
                    : 'bg-slate-900/70 border-slate-800 hover:bg-slate-800/80'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectTrack(isActive ? null : track.id)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-800 text-sky-400 flex items-center justify-center shrink-0">
                    <Music className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">{track.name}</div>
                    <div className="text-[10px] text-slate-400 tabular-nums">
                      {track.format} · {formatAudioTime(track.durationSec)}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onRemoveTrack(track.id)}
                  className="w-8 h-8 rounded-lg hover:bg-red-950/60 text-slate-400 hover:text-red-400 flex items-center justify-center shrink-0"
                  aria-label="Remove song"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-700 p-5 text-center text-xs text-slate-400 space-y-1">
          <Music className="w-5 h-5 mx-auto text-slate-500" />
          <p className="font-medium text-slate-300">No audio selected yet</p>
          <p>Tap Import above to pick music directly from your phone or computer.</p>
        </div>
      )}
    </div>
  );
}
