import type {
  StoryFontId,
  StoryLayer,
  StoryStickerCategory,
  StoryStickerLayer,
  StoryTextLayer,
} from '../types';

export const STORY_CANVAS_W = 1080;
export const STORY_CANVAS_H = 1920;

export interface BgPreset {
  id: string;
  label: string;
  css: string;
  colors: [string, string];
}

export const CANVAS_BG_PRESETS: BgPreset[] = [
  { id: 'obsidian', label: 'Midnight', css: 'linear-gradient(160deg, #090D16 0%, #162033 100%)', colors: ['#090D16', '#162033'] },
  { id: 'royal', label: 'Ikirezi Blue', css: 'linear-gradient(155deg, #0B3B8C 0%, #0066FF 55%, #38BDF8 100%)', colors: ['#0B3B8C', '#0066FF'] },
  { id: 'sunset', label: 'Golden Hour', css: 'linear-gradient(160deg, #9A3412 0%, #EA580C 50%, #F59E0B 100%)', colors: ['#9A3412', '#F59E0B'] },
  { id: 'emerald', label: 'Forest', css: 'linear-gradient(160deg, #064E3B 0%, #059669 60%, #34D399 100%)', colors: ['#064E3B', '#10B981'] },
  { id: 'rose', label: 'Crimson', css: 'linear-gradient(160deg, #881337 0%, #E11D48 55%, #FB7185 100%)', colors: ['#881337', '#FB7185'] },
  { id: 'slate', label: 'Graphite', css: 'linear-gradient(160deg, #1E293B 0%, #475569 100%)', colors: ['#1E293B', '#475569'] },
  { id: 'warm', label: 'Sand', css: 'linear-gradient(160deg, #78716C 0%, #D6D3D1 100%)', colors: ['#78716C', '#D6D3D1'] },
  { id: 'black', label: 'Pure Black', css: '#000000', colors: ['#000000', '#000000'] },
  { id: 'blur', label: 'Auto Blur', css: 'linear-gradient(160deg, #111827 0%, #1E293B 100%)', colors: ['#111827', '#1E293B'] },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#0F172A',
  '#0066FF',
  '#38BDF8',
  '#10B981',
  '#F59E0B',
  '#EF4444',
  '#EC4899',
  '#8B5CF6',
  '#FDE047',
];

export const STORY_FONTS: { id: StoryFontId; label: string; cssFamily: string; canvasFamily: string; defaultWeight: number }[] = [
  { id: 'modern', label: 'Modern', cssFamily: '"DM Sans", system-ui, sans-serif', canvasFamily: '"DM Sans", sans-serif', defaultWeight: 600 },
  { id: 'bold', label: 'Display', cssFamily: '"Plus Jakarta Sans", system-ui, sans-serif', canvasFamily: '"Plus Jakarta Sans", sans-serif', defaultWeight: 800 },
  { id: 'serif', label: 'Classic', cssFamily: '"Playfair Display", Georgia, serif', canvasFamily: '"Playfair Display", Georgia, serif', defaultWeight: 700 },
  { id: 'script', label: 'Script', cssFamily: '"Caveat", cursive', canvasFamily: '"Caveat", cursive', defaultWeight: 700 },
  { id: 'mono', label: 'Typewriter', cssFamily: '"JetBrains Mono", monospace', canvasFamily: '"JetBrains Mono", monospace', defaultWeight: 600 },
  { id: 'editorial', label: 'Editorial', cssFamily: 'Georgia, serif', canvasFamily: 'Georgia, serif', defaultWeight: 500 },
];

export interface StickerTemplate {
  stickerId: string;
  category: StoryStickerCategory;
  label: string;
  sublabel?: string;
  glyph: string;
  accent: string;
  animation?: 'pulse' | 'spin' | 'bounce' | 'float' | 'wave' | 'none';
}

export const STICKER_CATEGORIES: { id: StoryStickerCategory; label: string }[] = [
  { id: 'emoji', label: 'Emoji' },
  { id: 'animated', label: 'Animated' },
  { id: 'love', label: 'Love' },
  { id: 'funny', label: 'Funny' },
  { id: 'celebration', label: 'Celebrate' },
  { id: 'location', label: 'Location' },
  { id: 'datetime', label: 'Time & Date' },
];

export const STICKER_LIBRARY: StickerTemplate[] = [
  // Emoji
  { stickerId: 'em_fire', category: 'emoji', label: '', glyph: '🔥', accent: '#F97316', animation: 'none' },
  { stickerId: 'em_100', category: 'emoji', label: '', glyph: '💯', accent: '#EF4444', animation: 'none' },
  { stickerId: 'em_cool', category: 'emoji', label: '', glyph: '😎', accent: '#3B82F6', animation: 'none' },
  { stickerId: 'em_star', category: 'emoji', label: '', glyph: '🤩', accent: '#EAB308', animation: 'none' },
  { stickerId: 'em_clap', category: 'emoji', label: '', glyph: '👏', accent: '#F59E0B', animation: 'none' },
  { stickerId: 'em_crown', category: 'emoji', label: '', glyph: '👑', accent: '#FACC15', animation: 'none' },
  { stickerId: 'em_rw', category: 'emoji', label: '', glyph: '🇷🇼', accent: '#0066FF', animation: 'none' },
  { stickerId: 'em_cam', category: 'emoji', label: '', glyph: '📸', accent: '#0EA5E9', animation: 'none' },
  { stickerId: 'em_books', category: 'emoji', label: '', glyph: '📚', accent: '#6366F1', animation: 'none' },
  { stickerId: 'em_ball', category: 'emoji', label: '', glyph: '⚽', accent: '#10B981', animation: 'none' },
  { stickerId: 'em_coffee', category: 'emoji', label: '', glyph: '☕', accent: '#92400E', animation: 'none' },
  { stickerId: 'em_wave', category: 'emoji', label: '', glyph: '👋', accent: '#F59E0B', animation: 'none' },

  // Animated (pure SVG/CSS motion stickers — zero external GIF failures)
  { stickerId: 'an_heart', category: 'animated', label: 'LOVE', glyph: '❤️', accent: '#EF4444', animation: 'pulse' },
  { stickerId: 'an_vinyl', category: 'animated', label: 'PLAYING', glyph: '💿', accent: '#38BDF8', animation: 'spin' },
  { stickerId: 'an_fire', category: 'animated', label: 'HOT', glyph: '🔥', accent: '#F97316', animation: 'bounce' },
  { stickerId: 'an_notes', category: 'animated', label: 'VIBE', glyph: '🎶', accent: '#60A5FA', animation: 'float' },
  { stickerId: 'an_star', category: 'animated', label: 'TOP', glyph: '⭐', accent: '#FACC15', animation: 'pulse' },
  { stickerId: 'an_wave', category: 'animated', label: 'HEY!', glyph: '🙌', accent: '#10B981', animation: 'wave' },

  // Love
  { stickerId: 'lv_my_heart', category: 'love', label: 'So Much Love', glyph: '❤️', accent: '#E11D48', animation: 'pulse' },
  { stickerId: 'lv_forever', category: 'love', label: 'Forever', glyph: '💕', accent: '#EC4899', animation: 'none' },
  { stickerId: 'lv_blessed', category: 'love', label: 'Blessed', glyph: '🙏', accent: '#F43F5E', animation: 'none' },
  { stickerId: 'lv_miss', category: 'love', label: 'Miss You', glyph: '🥺', accent: '#FB7185', animation: 'none' },
  { stickerId: 'lv_family', category: 'love', label: 'Family', glyph: '🫂', accent: '#BE123C', animation: 'none' },
  { stickerId: 'lv_bestie', category: 'love', label: 'Besties', glyph: '💖', accent: '#DB2777', animation: 'none' },

  // Funny
  { stickerId: 'fn_lol', category: 'funny', label: 'WAIT WHAT?!', glyph: '😂', accent: '#F59E0B', animation: 'bounce' },
  { stickerId: 'fn_dead', category: 'funny', label: 'I Cannot', glyph: '🤣', accent: '#D97706', animation: 'none' },
  { stickerId: 'fn_mood', category: 'funny', label: 'Big Mood', glyph: '😤', accent: '#EA580C', animation: 'none' },
  { stickerId: 'fn_sus', category: 'funny', label: 'Side Eye', glyph: '👀', accent: '#0284C7', animation: 'none' },
  { stickerId: 'fn_sleep', category: 'funny', label: 'Need Sleep', glyph: '😴', accent: '#4F46E5', animation: 'none' },
  { stickerId: 'fn_no_way', category: 'funny', label: 'No Way', glyph: '😱', accent: '#DC2626', animation: 'none' },

  // Celebration
  { stickerId: 'cb_party', category: 'celebration', label: 'Party Time', glyph: '🎉', accent: '#F59E0B', animation: 'bounce' },
  { stickerId: 'cb_bday', category: 'celebration', label: 'Happy Birthday', glyph: '🎂', accent: '#EC4899', animation: 'none' },
  { stickerId: 'cb_congrats', category: 'celebration', label: 'Congrats!', glyph: '🥳', accent: '#0066FF', animation: 'none' },
  { stickerId: 'cb_win', category: 'celebration', label: 'Winner', glyph: '🏆', accent: '#EAB308', animation: 'pulse' },
  { stickerId: 'cb_grad', category: 'celebration', label: 'We Made It', glyph: '🎓', accent: '#0EA5E9', animation: 'none' },
  { stickerId: 'cb_bravo', category: 'celebration', label: 'Bravo!', glyph: '🎊', accent: '#10B981', animation: 'none' },

  // Music
  { stickerId: 'mu_card', category: 'music', label: 'Now Playing', sublabel: 'Local Track', glyph: '🎵', accent: '#0066FF', animation: 'float' },
  { stickerId: 'mu_disc', category: 'music', label: 'On Repeat', sublabel: 'Story Sound', glyph: '💿', accent: '#1E293B', animation: 'spin' },
  { stickerId: 'mu_vibe', category: 'music', label: 'Good Vibes', sublabel: 'Audio Clip', glyph: '🎧', accent: '#0284C7', animation: 'none' },

  // Location
  { stickerId: 'lc_ruhango', category: 'location', label: 'Lycée de Ruhango', glyph: '📍', accent: '#0066FF', animation: 'none' },
  { stickerId: 'lc_rwanda', category: 'location', label: 'Ruhango, Rwanda', glyph: '📍', accent: '#10B981', animation: 'none' },
  { stickerId: 'lc_campus', category: 'location', label: 'On Campus', glyph: '📍', accent: '#E11D48', animation: 'none' },
  { stickerId: 'lc_kigali', category: 'location', label: 'Kigali', glyph: '📍', accent: '#F59E0B', animation: 'none' },

  // Date & Time
  { stickerId: 'dt_time', category: 'datetime', label: 'CLOCK', glyph: '🕒', accent: '#0F172A', animation: 'none' },
  { stickerId: 'dt_date', category: 'datetime', label: 'DATE', glyph: '📅', accent: '#0066FF', animation: 'none' },
  { stickerId: 'dt_day', category: 'datetime', label: 'DAY', glyph: '☀️', accent: '#F59E0B', animation: 'none' },
];

export function formatStickerDynamicValue(sticker: Pick<StoryStickerLayer, 'stickerId' | 'label'>): string {
  const now = new Date();
  if (sticker.stickerId === 'dt_time') {
    return now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (sticker.stickerId === 'dt_date') {
    return now.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  }
  if (sticker.stickerId === 'dt_day') {
    return now.toLocaleDateString([], { weekday: 'long' });
  }
  return sticker.label;
}

export interface RenderStoryOptions {
  bgId: string;
  mediaScale: number;
  mediaOffsetX: number; // normalized -1..1 of width
  mediaOffsetY: number; // normalized -1..1 of height
  layers: StoryLayer[];
  mediaEl: HTMLImageElement | HTMLVideoElement | null;
  animTimeSec?: number;
  musicLabel?: string;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const paragraphs = text.split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    if (!para) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxW || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawBg(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  bgId: string,
  mediaEl: HTMLImageElement | HTMLVideoElement | null
) {
  const preset = CANVAS_BG_PRESETS.find((b) => b.id === bgId) || CANVAS_BG_PRESETS[0];
  if (bgId === 'blur' && mediaEl) {
    const mw = mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth : mediaEl.naturalWidth;
    const mh = mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight : mediaEl.naturalHeight;
    if (mw > 0 && mh > 0) {
      ctx.save();
      try {
        ctx.filter = 'blur(42px) brightness(0.65)';
      } catch {
        // Older mobile browsers may not support CanvasRenderingContext2D.filter
      }
      const cover = Math.max(w / mw, h / mh) * 1.15;
      const dw = mw * cover;
      const dh = mh * cover;
      try {
        ctx.drawImage(mediaEl, (w - dw) / 2, (h - dh) / 2, dw, dh);
      } catch {
        ctx.restore();
        const fallbackGrad = ctx.createLinearGradient(0, 0, w * 0.4, h);
        fallbackGrad.addColorStop(0, preset.colors[0]);
        fallbackGrad.addColorStop(1, preset.colors[1]);
        ctx.fillStyle = fallbackGrad;
        ctx.fillRect(0, 0, w, h);
        return;
      }
      ctx.restore();
      return;
    }
  }
  const grad = ctx.createLinearGradient(0, 0, w * 0.4, h);
  grad.addColorStop(0, preset.colors[0]);
  grad.addColorStop(1, preset.colors[1]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  layer: StoryTextLayer
) {
  const fontDef = STORY_FONTS.find((f) => f.id === layer.fontId) || STORY_FONTS[0];
  const scaleFactor = w / 360;
  const px = Math.max(12, layer.fontSize * scaleFactor);
  const weight = layer.bold ? 800 : fontDef.defaultWeight;
  const style = layer.italic ? 'italic ' : '';

  ctx.save();
  ctx.translate(layer.x * w, layer.y * h);
  ctx.rotate((layer.rotation * Math.PI) / 180);
  ctx.scale(layer.scale || 1, layer.scale || 1);
  ctx.font = `${style}${weight} ${px}px ${fontDef.canvasFamily}`;
  ctx.textBaseline = 'middle';

  const maxLineW = w * 0.82;
  const lines = wrapTextLines(ctx, layer.text || ' ', maxLineW);
  const lineH = px * 1.24;
  const maxTextW = Math.max(...lines.map((l) => ctx.measureText(l).width), px);
  const padX = layer.bgMode === 'none' ? 0 : px * 0.52;
  const padY = layer.bgMode === 'none' ? 0 : px * 0.34;
  const boxW = maxTextW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;

  if (layer.bgMode !== 'none') {
    ctx.save();
    if (layer.bgMode === 'translucent') {
      ctx.globalAlpha = 0.62;
    }
    ctx.fillStyle = layer.bgColor || '#000000';
    drawRoundedRect(
      ctx,
      -boxW / 2,
      -boxH / 2,
      boxW,
      boxH,
      layer.bgMode === 'pill' ? Math.min(boxH / 2, px * 1.1) : px * 0.35
    );
    ctx.fill();
    ctx.restore();
  }

  ctx.textAlign = layer.align;
  if (layer.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.58)';
    ctx.shadowBlur = px * 0.28;
    ctx.shadowOffsetY = px * 0.08;
  }

  ctx.fillStyle = layer.color || '#FFFFFF';
  const startY = -((lines.length - 1) * lineH) / 2;
  lines.forEach((line, idx) => {
    const lx =
      layer.align === 'left'
        ? -boxW / 2 + padX
        : layer.align === 'right'
          ? boxW / 2 - padX
          : 0;
    ctx.fillText(line, lx, startY + idx * lineH);
  });

  ctx.restore();
}

function drawStickerLayer(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  layer: StoryStickerLayer,
  animTimeSec: number,
  musicLabel?: string
) {
  const s = w / 360;
  let animScale = 1;
  let animRot = 0;
  let animY = 0;
  if (layer.animation === 'pulse') {
    animScale = 1 + Math.sin(animTimeSec * 5) * 0.08;
  } else if (layer.animation === 'spin') {
    animRot = (animTimeSec * 90) % 360;
  } else if (layer.animation === 'bounce') {
    animY = -Math.abs(Math.sin(animTimeSec * 4.5)) * 10 * s;
  } else if (layer.animation === 'float') {
    animY = Math.sin(animTimeSec * 2.5) * 6 * s;
  } else if (layer.animation === 'wave') {
    animRot = Math.sin(animTimeSec * 5) * 9;
  }

  ctx.save();
  ctx.translate(layer.x * w, layer.y * h + animY);
  ctx.rotate(((layer.rotation + animRot) * Math.PI) / 180);
  ctx.scale((layer.scale || 1) * animScale, (layer.scale || 1) * animScale);

  if (layer.category === 'emoji') {
    ctx.font = `${64 * s}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layer.glyph || '✨', 0, 0);
    ctx.restore();
    return;
  }

  if (layer.category === 'location') {
    const label = (layer.label || 'Lycée de Ruhango').toUpperCase();
    ctx.font = `700 ${15 * s}px "Plus Jakarta Sans", sans-serif`;
    const tw = ctx.measureText(label).width;
    const bw = tw + 46 * s;
    const bh = 36 * s;
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.shadowColor = 'rgba(0,0,0,0.28)';
    ctx.shadowBlur = 16 * s;
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 12 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `${16 * s}px sans-serif`;
    ctx.fillText('📍', -bw / 2 + 12 * s, 1 * s);
    ctx.fillStyle = layer.accent || '#0066FF';
    ctx.font = `800 ${14 * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(label, -bw / 2 + 34 * s, 1 * s);
    ctx.restore();
    return;
  }

  if (layer.category === 'music') {
    const title = (musicLabel || layer.sublabel || layer.label || 'Story Sound').slice(0, 26);
    const bw = 228 * s;
    const bh = 58 * s;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = 18 * s;
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 16 * s);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();

    // Album glyph box
    ctx.fillStyle = layer.accent || '#0066FF';
    drawRoundedRect(ctx, -bw / 2 + 9 * s, -bh / 2 + 9 * s, 40 * s, 40 * s, 10 * s);
    ctx.fill();
    ctx.font = `${20 * s}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(layer.glyph || '🎵', -bw / 2 + 29 * s, 0);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${13 * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(title, -bw / 2 + 58 * s, -7 * s);
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `600 ${11 * s}px "DM Sans", sans-serif`;
    ctx.fillText(layer.label || 'Now Playing', -bw / 2 + 58 * s, 11 * s);

    // Animated EQ bars
    for (let i = 0; i < 3; i += 1) {
      const barH = (8 + Math.abs(Math.sin(animTimeSec * 6 + i * 1.4)) * 16) * s;
      ctx.fillStyle = '#38BDF8';
      drawRoundedRect(ctx, bw / 2 - (26 - i * 7) * s, -barH / 2, 4 * s, barH, 2 * s);
      ctx.fill();
    }
    ctx.restore();
    return;
  }

  if (layer.category === 'datetime') {
    const val = formatStickerDynamicValue(layer);
    ctx.font = `800 ${18 * s}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(val).width;
    const bw = tw + 36 * s;
    const bh = 38 * s;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 12 * s);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(val, 0, 1 * s);
    ctx.restore();
    return;
  }

  // Stylized graphic badge (animated, love, funny, celebration)
  const label = (layer.label || '').toUpperCase();
  ctx.font = `800 ${14 * s}px "Plus Jakarta Sans", sans-serif`;
  const tw = label ? ctx.measureText(label).width : 0;
  const bw = Math.max(76 * s, tw + 56 * s);
  const bh = 46 * s;
  ctx.fillStyle = layer.accent || '#0066FF';
  ctx.shadowColor = 'rgba(0,0,0,0.3)';
  ctx.shadowBlur = 16 * s;
  drawRoundedRect(ctx, -bw / 2, -bh / 2, bw, bh, 18 * s);
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 2 * s;
  ctx.stroke();

  ctx.textBaseline = 'middle';
  if (label) {
    ctx.textAlign = 'left';
    ctx.font = `${22 * s}px sans-serif`;
    ctx.fillText(layer.glyph || '✨', -bw / 2 + 12 * s, 1 * s);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${13 * s}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(label, -bw / 2 + 40 * s, 1 * s);
  } else {
    ctx.textAlign = 'center';
    ctx.font = `${28 * s}px sans-serif`;
    ctx.fillText(layer.glyph || '✨', 0, 1 * s);
  }
  ctx.restore();
}

export function renderStoryToCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: RenderStoryOptions
) {
  ctx.clearRect(0, 0, w, h);
  drawBg(ctx, w, h, opts.bgId, opts.mediaEl);

  if (opts.mediaEl) {
    const mw =
      opts.mediaEl instanceof HTMLVideoElement
        ? opts.mediaEl.videoWidth
        : opts.mediaEl.naturalWidth;
    const mh =
      opts.mediaEl instanceof HTMLVideoElement
        ? opts.mediaEl.videoHeight
        : opts.mediaEl.naturalHeight;
    if (mw > 0 && mh > 0) {
      const baseScale = opts.bgId === 'blur' ? Math.min(w / mw, h / mh) : Math.max(w / mw, h / mh);
      const drawW = mw * baseScale * Math.max(0.4, opts.mediaScale);
      const drawH = mh * baseScale * Math.max(0.4, opts.mediaScale);
      const cx = w / 2 + opts.mediaOffsetX * w;
      const cy = h / 2 + opts.mediaOffsetY * h;
      ctx.drawImage(opts.mediaEl, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
    }
  }

  const animTime = opts.animTimeSec || 0;
  for (const layer of opts.layers) {
    if (!layer.visible) continue;
    if (layer.kind === 'text') {
      drawTextLayer(ctx, w, h, layer);
    } else {
      drawStickerLayer(ctx, w, h, layer, animTime, opts.musicLabel);
    }
  }
}

export async function exportStoryImageDataUrl(
  opts: RenderStoryOptions,
  targetW = 720,
  targetH = 1280,
  quality = 0.82
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas rendering is not supported in this browser.');
  renderStoryToCanvas(ctx, targetW, targetH, opts);
  try {
    return canvas.toDataURL('image/jpeg', quality);
  } catch {
    return canvas.toDataURL('image/png');
  }
}

/**
 * Renders an animated 9:16 story video (with mixed trimmed Web Audio music when provided)
 * using HTML Canvas captureStream + MediaRecorder. Gracefully returns null if unsupported.
 */
export async function renderMixedStoryVideoBlob(params: {
  opts: RenderStoryOptions;
  durationSec: number;
  audioBuffer?: AudioBuffer | null;
  audioStartSec?: number;
  onProgress?: (pct: number) => void;
}): Promise<Blob | null> {
  if (
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined' ||
    !('captureStream' in HTMLCanvasElement.prototype)
  ) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 720;
  canvas.height = 1280;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const stream = canvas.captureStream(24);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  if (params.audioBuffer) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = params.audioBuffer;
        const gain = audioCtx.createGain();
        gain.gain.value = 0.9;
        audioSource.connect(gain);
        gain.connect(dest);
        dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      }
    } catch {
      // Proceed silently without mixed audio track
    }
  }

  // Also capture original video audio track if present and no replacement audio track
  if (
    !params.audioBuffer &&
    params.opts.mediaEl instanceof HTMLVideoElement &&
    'captureStream' in params.opts.mediaEl
  ) {
    try {
      const vidStream = (params.opts.mediaEl as HTMLVideoElement & { captureStream: () => MediaStream }).captureStream();
      vidStream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch {
      // Ignore CORS/capture errors
    }
  }

  const preferredMime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find(
    (m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }
  );

  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, preferredMime ? { mimeType: preferredMime, videoBitsPerSecond: 1_800_000 } : undefined);
  } catch {
    audioCtx?.close().catch(() => {});
    return null;
  }

  const chunks: Blob[] = [];
  const totalMs = Math.max(2000, Math.min(30000, params.durationSec * 1000));

  return new Promise<Blob | null>((resolve) => {
    let rafId = 0;
    let settled = false;
    let safetyTimer = 0;
    const startTs = performance.now();

    const finish = (result: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(safetyTimer);
      cancelAnimationFrame(rafId);
      try {
        audioSource?.stop();
      } catch {
        // Ignore
      }
      audioCtx?.close().catch(() => {});
      resolve(result);
    };

    safetyTimer = window.setTimeout(() => {
      try {
        if (recorder.state === 'recording') recorder.stop();
      } catch {
        // Ignore
      }
      finish(chunks.length ? new Blob(chunks, { type: recorder.mimeType || 'video/webm' }) : null);
    }, totalMs + 6000);

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onerror = () => {
      finish(null);
    };
    recorder.onstop = () => {
      finish(chunks.length ? new Blob(chunks, { type: recorder.mimeType || 'video/webm' }) : null);
    };

    const drawFrame = (now: number) => {
      if (settled) return;
      const elapsedMs = now - startTs;
      const pct = Math.min(100, Math.round((elapsedMs / totalMs) * 100));
      params.onProgress?.(pct);
      try {
        renderStoryToCanvas(ctx, canvas.width, canvas.height, {
          ...params.opts,
          animTimeSec: elapsedMs / 1000,
        });
      } catch {
        finish(null);
        return;
      }
      if (elapsedMs < totalMs) {
        rafId = requestAnimationFrame(drawFrame);
      } else if (recorder.state === 'recording') {
        try {
          recorder.stop();
        } catch {
          finish(chunks.length ? new Blob(chunks, { type: recorder.mimeType || 'video/webm' }) : null);
        }
      }
    };

    if (params.opts.mediaEl instanceof HTMLVideoElement) {
      try {
        params.opts.mediaEl.currentTime = 0;
        params.opts.mediaEl.muted = Boolean(params.audioBuffer);
        params.opts.mediaEl.play().catch(() => {});
      } catch {
        // Ignore
      }
    }

    try {
      recorder.start(250);
    } catch {
      finish(null);
      return;
    }
    if (audioSource && params.audioBuffer) {
      const offset = Math.max(0, Math.min(params.audioStartSec || 0, params.audioBuffer.duration - 0.5));
      try {
        audioSource.start(0, offset, params.durationSec);
      } catch {
        // Ignore
      }
    }
    rafId = requestAnimationFrame(drawFrame);
  });
}
