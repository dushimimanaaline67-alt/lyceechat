export const MAX_LOCAL_AUDIO_BYTES = 35 * 1024 * 1024; // 35 MB graceful cap
export const MAX_STORY_VIDEO_BYTES = 10 * 1024 * 1024; // 10 MB strict cap for video stories
export const STORY_VIDEO_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours for video stories
export const MAX_STORY_DURATION_SEC = 30;
export const MIN_STORY_DURATION_SEC = 3;

export interface LocalAudioTrack {
  id: string;
  name: string;
  format: string;
  sizeBytes: number;
  objectUrl: string;
  durationSec: number;
  peaks: number[]; // normalized 0.12..1.0 waveform bars
  audioBuffer: AudioBuffer | null;
  decoded: boolean;
}

export function formatAudioTime(sec: number, showTenths = false): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const wholeSecs = Math.floor(safe % 60);
  if (showTenths) {
    const tenths = Math.floor((safe % 1) * 10);
    return `${mins}:${String(wholeSecs).padStart(2, '0')}.${tenths}`;
  }
  return `${mins}:${String(wholeSecs).padStart(2, '0')}`;
}

export function buildDeterministicPeaks(seed: string, count = 72): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i += 1) {
    h ^= i * 2654435761;
    h = Math.imul(h, 16777619);
    const norm = ((h >>> 0) % 100) / 100;
    const env = Math.sin(((i + 1) / (count + 1)) * Math.PI);
    bars.push(Math.max(0.16, Math.min(1, 0.22 + norm * 0.72 * (0.55 + 0.45 * env))));
  }
  return bars;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext ||
    null
  );
}

function extractFormatLabel(file: File): string {
  const ext = file.name.split('.').pop()?.toUpperCase();
  if (ext && ext.length <= 5) return ext;
  if (file.type.includes('mpeg')) return 'MP3';
  if (file.type.includes('mp4') || file.type.includes('m4a')) return 'M4A';
  if (file.type.includes('aac')) return 'AAC';
  if (file.type.includes('wav')) return 'WAV';
  return 'AUDIO';
}

function computePeaks(buffer: AudioBuffer, barCount = 72): number[] {
  const channelCount = Math.min(2, buffer.numberOfChannels);
  const totalSamples = buffer.length;
  const blockSize = Math.max(1, Math.floor(totalSamples / barCount));
  const peaks: number[] = [];

  for (let i = 0; i < barCount; i += 1) {
    const start = i * blockSize;
    const step = Math.max(1, Math.floor(blockSize / 64));
    let peak = 0;
    for (let ch = 0; ch < channelCount; ch += 1) {
      const data = buffer.getChannelData(ch);
      for (let j = 0; j < blockSize && start + j < totalSamples; j += step) {
        const val = Math.abs(data[start + j] || 0);
        if (val > peak) peak = val;
      }
    }
    peaks.push(peak);
  }

  const maxPeak = Math.max(0.01, ...peaks);
  return peaks.map((p) => Math.max(0.12, Math.min(1, p / maxPeak)));
}

function readAudioDurationFallback(objectUrl: string): Promise<number> {
  return new Promise((resolve) => {
    const el = document.createElement('audio');
    el.preload = 'metadata';
    const done = (val: number) => {
      el.src = '';
      resolve(val);
    };
    el.onloadedmetadata = () => {
      done(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 30);
    };
    el.onerror = () => done(30);
    el.src = objectUrl;
  });
}

export function cleanSongTitle(fileName: string): string {
  return fileName
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 80) || 'Imported Audio';
}

export async function decodeLocalAudioFile(file: File): Promise<LocalAudioTrack> {
  if (file.size > MAX_LOCAL_AUDIO_BYTES) {
    throw new Error('Audio file is larger than 35 MB. Please choose a smaller track.');
  }
  const objectUrl = URL.createObjectURL(file);
  const name = cleanSongTitle(file.name);
  const format = extractFormatLabel(file);
  const id = `aud_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const AudioCtx = getAudioContextCtor();
  if (AudioCtx) {
    let ctx: AudioContext | null = null;
    try {
      const rawBuf = await file.arrayBuffer();
      ctx = new AudioCtx();
      const audioBuffer = await ctx.decodeAudioData(rawBuf.slice(0));
      const peaks = computePeaks(audioBuffer, 72);
      const durationSec = Math.max(1, audioBuffer.duration);
      ctx.close().catch(() => {});
      return {
        id,
        name,
        format,
        sizeBytes: file.size,
        objectUrl,
        durationSec,
        peaks,
        audioBuffer,
        decoded: true,
      };
    } catch {
      ctx?.close().catch(() => {});
    }
  }

  const durationSec = await readAudioDurationFallback(objectUrl);
  return {
    id,
    name,
    format,
    sizeBytes: file.size,
    objectUrl,
    durationSec,
    peaks: buildDeterministicPeaks(file.name, 72),
    audioBuffer: null,
    decoded: false,
  };
}

/**
 * Encodes an exact [startSec, endSec] slice of a decoded AudioBuffer into a compact WAV Blob.
 */
export function sliceAudioBufferToWavBlob(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
  options?: { sampleRate?: number; mono?: boolean; fadeSec?: number }
): Blob {
  const targetRate = Math.min(options?.sampleRate || 16000, buffer.sampleRate);
  const numChannels = options?.mono ? 1 : Math.min(2, buffer.numberOfChannels);
  const clampedStart = Math.max(0, Math.min(startSec, buffer.duration - 0.5));
  const clampedEnd = Math.max(clampedStart + 0.5, Math.min(endSec, buffer.duration));
  const duration = clampedEnd - clampedStart;
  const outputLength = Math.max(1, Math.floor(duration * targetRate));
  const fadeSamples = Math.floor((options?.fadeSec ?? 0.35) * targetRate);
  const srcRatio = buffer.sampleRate / targetRate;
  const startOffset = Math.floor(clampedStart * buffer.sampleRate);

  const pcm = new Int16Array(outputLength * numChannels);
  const chData: Float32Array[] = [];
  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    chData.push(buffer.getChannelData(ch));
  }

  for (let i = 0; i < outputLength; i += 1) {
    let gain = 1;
    if (fadeSamples > 0) {
      if (i < fadeSamples) gain = i / fadeSamples;
      else if (i > outputLength - fadeSamples) gain = (outputLength - i) / fadeSamples;
    }

    const srcIdx = Math.min(buffer.length - 1, startOffset + Math.floor(i * srcRatio));
    if (numChannels === 1) {
      let sum = 0;
      for (let ch = 0; ch < chData.length; ch += 1) sum += chData[ch][srcIdx] || 0;
      const sample = Math.max(-1, Math.min(1, (sum / chData.length) * gain));
      pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    } else {
      for (let ch = 0; ch < numChannels; ch += 1) {
        const srcCh = chData[Math.min(ch, chData.length - 1)];
        const sample = Math.max(-1, Math.min(1, (srcCh[srcIdx] || 0) * gain));
        pcm[i * numChannels + ch] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      }
    }
  }

  const wavBuf = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(wavBuf);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(wavBuf, 44).set(pcm);

  return new Blob([wavBuf], { type: 'audio/wav' });
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not encode media.'));
    reader.readAsDataURL(blob);
  });
}

export async function smartSliceAudioForCloud(
  buffer: AudioBuffer,
  startSec: number,
  endSec: number,
  maxInlineChars = 320_000
): Promise<{ storageBlob: Blob; inlineDataUrl: string | null }> {
  // High quality WAV for Firebase Storage
  const storageBlob = sliceAudioBufferToWavBlob(buffer, startSec, endSec, {
    sampleRate: 16000,
    mono: true,
    fadeSec: 0.35,
  });

  // Check if storageBlob already fits inline
  if (storageBlob.size * 1.37 <= maxInlineChars) {
    const inlineDataUrl = await blobToDataUrl(storageBlob).catch(() => null);
    if (inlineDataUrl && inlineDataUrl.length <= maxInlineChars) {
      return { storageBlob, inlineDataUrl };
    }
  }

  // Dynamically lower sample rate so audio still plays reliably via Firestore fallback
  const fallbackRates = [11025, 8000, 6000, 5000, 4000];
  for (const rate of fallbackRates) {
    const candidate = sliceAudioBufferToWavBlob(buffer, startSec, endSec, {
      sampleRate: rate,
      mono: true,
      fadeSec: 0.3,
    });
    if (candidate.size * 1.37 <= maxInlineChars) {
      const dataUrl = await blobToDataUrl(candidate).catch(() => null);
      if (dataUrl && dataUrl.length <= maxInlineChars) {
        return { storageBlob, inlineDataUrl: dataUrl };
      }
    }
  }

  // Last resort: cap duration to fit ~22s at 4kHz mono WAV
  const maxFitSec = Math.max(3, Math.floor((maxInlineChars * 0.72) / (4000 * 2)));
  const clampedEnd = Math.min(endSec, startSec + maxFitSec);
  const compact = sliceAudioBufferToWavBlob(buffer, startSec, clampedEnd, {
    sampleRate: 4000,
    mono: true,
    fadeSec: 0.25,
  });
  const compactUrl = await blobToDataUrl(compact).catch(() => null);
  return {
    storageBlob,
    inlineDataUrl: compactUrl && compactUrl.length <= maxInlineChars ? compactUrl : null,
  };
}

export function supportsMediaRecorderMux(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype
  );
}
