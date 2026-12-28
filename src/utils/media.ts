export const TEN_DAYS_MS = 10 * 24 * 60 * 60 * 1000;
export const ONE_DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_VIDEO_BYTES = 14 * 1024 * 1024;
export const MAX_VIDEO_SECONDS = 60;
export const REACTION_EMOJIS = ['❤️', '🔥', '😂', '👏', '🙏'] as const;
export const QUICK_EMOJIS = [
  '😊',
  '😂',
  '❤️',
  '🔥',
  '👏',
  '🇷🇼',
  '📚',
  '⚽',
  '🚀',
  '💙',
  '👍',
  '✨',
];

export function timeAgo(ts?: number, now = Date.now()): string {
  if (!ts || !Number.isFinite(ts)) return 'Just now';
  const diff = Math.max(0, now - ts);
  const s = Math.floor(diff / 1000);
  if (s < 45) return 'Just now';
  const m = Math.floor(diff / 60000);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

export function daysLeftLabel(createdAt?: number, now = Date.now()): string {
  const leftMs = TEN_DAYS_MS - (now - (createdAt || now));
  const days = Math.max(1, Math.ceil(leftMs / 86400000));
  return `${days}d left`;
}

export function formatLastSeen(online: boolean, lastActive?: number, now = Date.now()): string {
  if (online) return 'Online';
  return `Last seen ${timeAgo(lastActive, now)}`;
}

export function compressImage(
  file: File,
  maxWidth = 840,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxWidth / img.width);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    };
    reader.onerror = () => reject('Could not read image file.');
    reader.readAsDataURL(file);
  });
}

export function validateAndReadVideo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_VIDEO_BYTES) {
      reject('Video exceeds the 14 MB limit.');
      return;
    }
    const url = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      if (vid.duration > MAX_VIDEO_SECONDS) {
        reject('Video must be 1 minute (60 seconds) or shorter.');
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => resolve(String(ev.target?.result || ''));
      reader.onerror = () => reject('Could not read video file.');
      reader.readAsDataURL(file);
    };
    vid.onerror = () => {
      URL.revokeObjectURL(url);
      reject('Invalid video file.');
    };
    vid.src = url;
  });
}

function audioBufferToWavDataUrl(buffer: AudioBuffer): string {
  const numChannels = Math.min(2, buffer.numberOfChannels);
  const sampleRate = Math.min(22050, buffer.sampleRate);
  const length = Math.min(buffer.length, sampleRate * 45);
  const pcm = new Int16Array(length * numChannels);
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const data = buffer.getChannelData(ch);
      const srcIdx = Math.min(data.length - 1, Math.floor(i * (buffer.sampleRate / sampleRate)));
      const s = Math.max(-1, Math.min(1, data[srcIdx] || 0));
      pcm[i * numChannels + ch] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
  }
  const wavBuf = new ArrayBuffer(44 + pcm.byteLength);
  const view = new DataView(wavBuf);
  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.byteLength, true);
  new Int16Array(wavBuf, 44).set(pcm);
  let bin = '';
  const bytes = new Uint8Array(wavBuf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:audio/wav;base64,${btoa(bin)}`;
}

export async function extractAudioFromFile(
  file: File
): Promise<{ src: string; label: string }> {
  if (file.size > 20 * 1024 * 1024) {
    throw 'Audio or video source must be under 20 MB.';
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const dataUrl = String(ev.target?.result || '');
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx && file.type.startsWith('video/')) {
          const arrBuf = await file.arrayBuffer();
          const ctx = new AudioCtx();
          const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
          const wavUrl = audioBufferToWavDataUrl(decoded);
          ctx.close().catch(() => {});
          if (wavUrl.length < 7 * 1024 * 1024) {
            resolve({ src: wavUrl, label: `Extracted audio · ${file.name}` });
            return;
          }
        }
      } catch {
        // Fallback to raw data URL when decode fails
      }
      resolve({
        src: dataUrl,
        label: file.type.startsWith('video/')
          ? `Sound · ${file.name}`
          : file.name,
      });
    };
    reader.onerror = () => reject('Failed to load audio file.');
    reader.readAsDataURL(file);
  });
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    document.execCommand('copy');
    el.remove();
    return true;
  } catch {
    return false;
  }
}
