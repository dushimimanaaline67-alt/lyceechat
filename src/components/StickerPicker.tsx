export interface StickerDef {
  id: string;
  label: string;
  bg: string;
  accent: string;
  textColor: string;
  badge?: string;
}

export const APP_STICKERS: StickerDef[] = [
  { id: 'stk_muraho', label: 'Muraho!', bg: 'from-blue-500 to-indigo-600', accent: '#60A5FA', textColor: '#FFFFFF', badge: '👋' },
  { id: 'stk_bite', label: 'Bite!', bg: 'from-sky-400 to-blue-600', accent: '#BAE6FD', textColor: '#FFFFFF', badge: '😎' },
  { id: 'stk_sawa', label: 'Sawa!', bg: 'from-emerald-500 to-teal-600', accent: '#A7F3D0', textColor: '#FFFFFF', badge: '👌' },
  { id: 'stk_urakoze', label: 'Urakoze!', bg: 'from-rose-500 to-pink-600', accent: '#FBCFE8', textColor: '#FFFFFF', badge: '🙏' },
  { id: 'stk_bravo', label: 'Bravo!', bg: 'from-amber-400 to-orange-500', accent: '#FEF08A', textColor: '#FFFFFF', badge: '🎉' },
  { id: 'stk_love', label: 'Love', bg: 'from-red-500 to-rose-600', accent: '#FECDD3', textColor: '#FFFFFF', badge: '❤️' },
  { id: 'stk_fire', label: 'Fire!', bg: 'from-orange-500 to-red-600', accent: '#FED7AA', textColor: '#FFFFFF', badge: '🔥' },
  { id: 'stk_haha', label: 'Haha!', bg: 'from-yellow-400 to-amber-500', accent: '#FEF9C3', textColor: '#1E293B', badge: '😂' },
  { id: 'stk_study', label: 'Study Time', bg: 'from-indigo-500 to-violet-600', accent: '#DDD6FE', textColor: '#FFFFFF', badge: '📚' },
  { id: 'stk_music', label: 'Vibe', bg: 'from-fuchsia-500 to-purple-600', accent: '#F5D0FE', textColor: '#FFFFFF', badge: '🎵' },
  { id: 'stk_victory', label: 'Top!', bg: 'from-cyan-500 to-blue-600', accent: '#A5F3FC', textColor: '#FFFFFF', badge: '🏆' },
  { id: 'stk_ruhango', label: 'Lycée!', bg: 'from-[#0066FF] to-[#0B3B8C]', accent: '#93C5FD', textColor: '#FFFFFF', badge: '🇷🇼' },
];

export function getStickerById(id?: string | null): StickerDef | null {
  if (!id) return null;
  return APP_STICKERS.find((s) => s.id === id) || null;
}

export function StickerGraphic({
  stickerId,
  size = 'md',
}: {
  stickerId: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const s = getStickerById(stickerId);
  if (!s) return null;

  const sizeClass =
    size === 'sm'
      ? 'w-14 h-14 text-[10px]'
      : size === 'lg'
        ? 'w-28 h-28 text-sm'
        : 'w-20 h-20 text-[11px]';

  const emojiClass =
    size === 'sm' ? 'text-xl' : size === 'lg' ? 'text-4xl' : 'text-3xl';

  return (
    <div
      className={`${sizeClass} relative rounded-3xl bg-gradient-to-br ${s.bg} shadow-md border-2 border-white/80 dark:border-white/25 flex flex-col items-center justify-center select-none p-1.5 transition-transform hover:scale-105`}
      style={{ color: s.textColor }}
    >
      <span className={`${emojiClass} leading-none drop-shadow-sm`}>{s.badge}</span>
      <span className="font-display font-extrabold tracking-tight leading-tight mt-1 drop-shadow-sm text-center">
        {s.label}
      </span>
    </div>
  );
}

export function StickerPicker({
  onSelect,
}: {
  onSelect: (sticker: StickerDef) => void;
}) {
  return (
    <div className="p-2.5 bg-white dark:bg-[#111622] border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 sm:grid-cols-6 gap-2 max-h-52 overflow-y-auto">
      {APP_STICKERS.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => onSelect(s)}
          className="flex flex-col items-center justify-center p-1 rounded-2xl hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors tap-bounce"
          aria-label={`Send ${s.label} sticker`}
        >
          <StickerGraphic stickerId={s.id} size="sm" />
        </button>
      ))}
    </div>
  );
}
