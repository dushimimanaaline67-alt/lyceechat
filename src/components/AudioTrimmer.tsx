import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Scissors } from 'lucide-react';
import type { PostAudio } from '../types';

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function buildFallbackWaveform(seed: string, count = 48): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    h ^= i * 2654435761;
    h = Math.imul(h, 16777619);
    const norm = ((h >>> 0) % 100) / 100;
    const envelope = Math.sin(((i + 1) / (count + 1)) * Math.PI);
    bars.push(Math.max(0.2, Math.min(1, 0.25 + norm * 0.65 * (0.65 + 0.35 * envelope))));
  }
  return bars;
}

export function AudioTrimmer({
  audio,
  onChange,
}: {
  audio: PostAudio;
  onChange: (next: PostAudio) => void;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stopTimerRef = useRef<number | null>(null);
  const [totalDuration, setTotalDuration] = useState<number>(60);
  const [playing, setPlaying] = useState(false);
  const [playhead, setPlayhead] = useState<number>(audio.startSec || 0);
  const [bars, setBars] = useState<number[]>(() => buildFallbackWaveform(audio.label));

  const maxClip = 20;
  const startSec = Math.max(0, Math.min(audio.startSec || 0, Math.max(0, totalDuration - 1)));
  const clipDuration = Math.min(maxClip, Math.max(5, Math.min(audio.durationSec || 20, totalDuration - startSec)));
  const endSec = Math.min(totalDuration, startSec + clipDuration);

  // Decode real waveform peaks when browser supports it
  useEffect(() => {
    let cancelled = false;
    setBars(buildFallbackWaveform(audio.label));
    (async () => {
      try {
        const res = await fetch(audio.src);
        const buf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(buf);
        const channel = decoded.getChannelData(0);
        const barCount = 48;
        const block = Math.max(1, Math.floor(channel.length / barCount));
        const peaks: number[] = [];
        for (let i = 0; i < barCount; i++) {
          let max = 0;
          const base = i * block;
          for (let j = 0; j < block; j += Math.max(1, Math.floor(block / 40))) {
            const v = Math.abs(channel[base + j] || 0);
            if (v > max) max = v;
          }
          peaks.push(max);
        }
        const top = Math.max(0.01, ...peaks);
        if (!cancelled) {
          setTotalDuration(Math.max(5, Math.floor(decoded.duration)));
          setBars(peaks.map((p) => Math.max(0.16, p / top)));
        }
        ctx.close().catch(() => {});
      } catch {
        // Fallback waveform already displayed
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [audio.src, audio.label]);

  useEffect(() => {
    return () => {
      if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  const startPct = useMemo(
    () => (totalDuration > 0 ? (startSec / totalDuration) * 100 : 0),
    [startSec, totalDuration]
  );
  const widthPct = useMemo(
    () => (totalDuration > 0 ? ((endSec - startSec) / totalDuration) * 100 : 100),
    [startSec, endSec, totalDuration]
  );

  function stopPreview() {
    if (stopTimerRef.current) window.clearTimeout(stopTimerRef.current);
    if (audioRef.current) audioRef.current.pause();
    setPlaying(false);
  }

  function togglePreview() {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      stopPreview();
      return;
    }
    el.currentTime = startSec;
    setPlayhead(startSec);
    el.play()
      .then(() => {
        setPlaying(true);
        stopTimerRef.current = window.setTimeout(() => {
          stopPreview();
        }, (endSec - startSec) * 1000);
      })
      .catch(() => {
        setPlaying(false);
      });
  }

  function handleStartChange(val: number) {
    stopPreview();
    const clampedStart = Math.max(0, Math.min(val, Math.max(0, totalDuration - 5)));
    const nextDur = Math.min(maxClip, Math.max(5, Math.min(clipDuration, totalDuration - clampedStart)));
    onChange({
      ...audio,
      startSec: Math.round(clampedStart),
      durationSec: Math.round(nextDur),
    });
    setPlayhead(clampedStart);
  }

  function handleDurationChange(val: number) {
    stopPreview();
    const maxAllowed = Math.min(maxClip, Math.max(5, totalDuration - startSec));
    const nextDur = Math.max(5, Math.min(val, maxAllowed));
    onChange({
      ...audio,
      startSec: Math.round(startSec),
      durationSec: Math.round(nextDur),
    });
  }

  return (
    <div className="space-y-3 pt-1">
      <audio
        ref={audioRef}
        src={audio.src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 1) {
            setTotalDuration(Math.max(5, Math.floor(d)));
          }
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          setPlayhead(cur);
          if (cur >= endSec) stopPreview();
        }}
        onEnded={() => setPlaying(false)}
        className="hidden"
      />

      <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300 tabular-nums">
        <span className="inline-flex items-center gap-1 text-[#0066FF] dark:text-[#60A5FA] font-semibold">
          <Scissors className="w-3.5 h-3.5" />
          Cut: {formatTime(startSec)} – {formatTime(endSec)}
        </span>
        <span>{Math.round(endSec - startSec)}s selected</span>
      </div>

      {/* Interactive Waveform Timeline */}
      <div className="relative h-14 rounded-xl bg-slate-900/95 px-2.5 py-2 flex items-center gap-[2px] overflow-hidden select-none">
        {/* Highlighted cut window */}
        <div
          className="absolute inset-y-0 bg-[#0066FF]/28 border-x-2 border-[#38BDF8] pointer-events-none transition-all duration-100"
          style={{ left: `${startPct}%`, width: `${Math.max(4, widthPct)}%` }}
        />
        {bars.map((amp, i) => {
          const barSec = (i / Math.max(1, bars.length - 1)) * totalDuration;
          const inWindow = barSec >= startSec && barSec <= endSec;
          const isPassed = playing && barSec >= startSec && barSec <= playhead;
          return (
            <button
              key={i}
              type="button"
              onClick={() => handleStartChange(barSec)}
              aria-label={`Jump start to ${formatTime(barSec)}`}
              className="relative z-10 flex-1 h-full flex items-center justify-center cursor-pointer"
            >
              <span
                className={`w-full rounded-full transition-colors ${
                  isPassed
                    ? 'bg-white'
                    : inWindow
                      ? 'bg-[#60A5FA]'
                      : 'bg-slate-600/70'
                }`}
                style={{ height: `${Math.round(amp * 100)}%` }}
              />
            </button>
          );
        })}
      </div>

      {/* Start & length controls */}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1 tabular-nums">
            <span>Start point</span>
            <span>{formatTime(startSec)}</span>
          </label>
          <input
            type="range"
            min={0}
            max={Math.max(1, totalDuration - 5)}
            value={startSec}
            onChange={(e) => handleStartChange(Number(e.target.value))}
            className="w-full accent-[#0066FF]"
          />
        </div>
        <div>
          <label className="flex justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1 tabular-nums">
            <span>Clip length</span>
            <span>{Math.round(endSec - startSec)}s</span>
          </label>
          <input
            type="range"
            min={5}
            max={Math.min(maxClip, Math.max(5, totalDuration - startSec))}
            value={Math.round(endSec - startSec)}
            onChange={(e) => handleDurationChange(Number(e.target.value))}
            className="w-full accent-[#0066FF]"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={togglePreview}
        className="w-full py-2 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 tap-bounce"
      >
        {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        <span>{playing ? 'Stop Cut Preview' : 'Play Selected Cut'}</span>
      </button>
    </div>
  );
}
