import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Camera,
  CloudUpload,
  Copy,
  Film,
  MoreHorizontal,
  Music,
  Pencil,
  Pin,
  Sticker,
  Trash2,
  X,
} from 'lucide-react';
import { UserAvatar, VerifiedBadge } from './BrandMark';
import { CaptionText } from './CaptionText';
import { AudioTrimmer } from './AudioTrimmer';
import { ImageCropModal, type CropMode } from './ImageCropModal';
import { getStickerById, StickerGraphic, StickerPicker, type StickerDef } from './StickerPicker';
import {
  compressImage,
  copyToClipboard,
  extractAudioFromFile,
  REACTION_EMOJIS,
  timeAgo,
  validateAndReadVideo,
} from '../utils/media';
import {
  LYCEE_COMBINATIONS,
  type PostAudio,
  type PostItem,
  type PostMediaItem,
  type UserProfile,
} from '../types';

export function CreatePostModal({
  open,
  onClose,
  onPublish,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  onPublish: (payload: {
    media: PostMediaItem[];
    caption: string;
    location: string;
    audio: PostAudio | null;
    poll: { question: string; options: { text: string }[] } | null;
  }) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [media, setMedia] = useState<PostMediaItem[]>([]);
  const [caption, setCaption] = useState('');
  const [location, setLocation] = useState('Ruhango, Rwanda');
  const [audio, setAudio] = useState<PostAudio | null>(null);
  const [audioStatus, setAudioStatus] = useState('No song attached.');
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOpt1, setPollOpt1] = useState('');
  const [pollOpt2, setPollOpt2] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  async function handleFiles(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    const next: PostMediaItem[] = [...media];
    for (const file of files) {
      if (next.length >= 6) break;
      if (file.type.startsWith('video/')) {
        try {
          const src = await validateAndReadVideo(file);
          next.push({ type: 'video', src });
        } catch (err) {
          onToast(String(err));
        }
      } else {
        try {
          const src = await compressImage(file, 840, 0.72);
          next.push({ type: 'image', src });
        } catch {
          onToast('Could not read image.');
        }
      }
    }
    setMedia(next);
    e.target.value = '';
  }

  async function handleAudio(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioStatus('Loading & preparing waveform...');
    try {
      const res = await extractAudioFromFile(file);
      setAudio({ src: res.src, label: res.label, startSec: 0, durationSec: 20 });
      setAudioStatus(`Attached: ${res.label}`);
    } catch (err) {
      setAudio(null);
      setAudioStatus('No song attached.');
      onToast(String(err));
    }
    e.target.value = '';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!media.length) return onToast('Select at least one photo or video.');
    setSubmitting(true);
    try {
      const poll =
        pollQuestion.trim() && pollOpt1.trim() && pollOpt2.trim()
          ? {
              question: pollQuestion.trim(),
              options: [{ text: pollOpt1.trim() }, { text: pollOpt2.trim() }],
            }
          : null;
      await onPublish({ media, caption: caption.trim(), location: location.trim(), audio, poll });
      setMedia([]);
      setCaption('');
      setLocation('Ruhango, Rwanda');
      setAudio(null);
      setAudioStatus('No song attached.');
      setPollQuestion('');
      setPollOpt1('');
      setPollOpt2('');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish post.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col modal-pop">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Create Post
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Posts stay active for 10 days
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          <label className="block border-2 border-dashed border-blue-200 dark:border-blue-900/70 rounded-2xl p-5 text-center cursor-pointer hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors">
            <Film className="w-6 h-6 text-[#0066FF] mx-auto mb-1.5" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Select photo(s) or a video
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Video max: 14 MB & 60 seconds
            </div>
            <input
              type="file"
              accept="image/*,video/*"
              multiple
              onChange={handleFiles}
              className="hidden"
            />
          </label>

          {media.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {media.map((m, i) => (
                <div
                  key={i}
                  className="relative w-20 h-20 rounded-xl overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 bg-black"
                >
                  {m.type === 'video' ? (
                    <video src={m.src} className="w-full h-full object-cover" />
                  ) : (
                    <img src={m.src} alt="" className="w-full h-full object-cover" />
                  )}
                  <button
                    type="button"
                    onClick={() => setMedia((prev) => prev.filter((_, idx) => idx !== i))}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/75 text-white flex items-center justify-center"
                    aria-label="Remove media"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            rows={3}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Write a caption... Use #hashtags or @mentions"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
            required
          />

          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location"
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
          />

          {/* Interactive Song Cutter / Trimmer */}
          <div className="p-3.5 rounded-2xl bg-blue-50/60 dark:bg-blue-950/25 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#0066FF] dark:text-[#60A5FA] inline-flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5" /> Add & cut song (up to 20s)
              </span>
              {audio && (
                <button
                  type="button"
                  onClick={() => {
                    setAudio(null);
                    setAudioStatus('No song attached.');
                  }}
                  className="text-xs font-medium text-red-500"
                >
                  Clear
                </button>
              )}
            </div>
            <label className="block py-2 px-3 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-blue-300 dark:border-blue-800 text-center cursor-pointer text-xs font-medium text-slate-700 dark:text-slate-300">
              Choose audio (.mp3, .wav, .m4a) or video sound
              <input
                type="file"
                accept="audio/*,video/*"
                onChange={handleAudio}
                className="hidden"
              />
            </label>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {audioStatus}
            </p>
            {audio && <AudioTrimmer audio={audio} onChange={setAudio} />}
          </div>

          {/* Optional Poll */}
          <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 space-y-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
              <BarChart3 className="w-3.5 h-3.5 text-[#0066FF]" /> Quick Poll (optional)
            </span>
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Poll question..."
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={pollOpt1}
                onChange={(e) => setPollOpt1(e.target.value)}
                placeholder="Option 1"
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={pollOpt2}
                onChange={(e) => setPollOpt2(e.target.value)}
                placeholder="Option 2"
                className="px-3 py-2 rounded-xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-semibold text-sm tap-bounce"
          >
            {submitting ? 'Publishing...' : 'Publish Post'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function CreateStoryModal({
  open,
  onClose,
  onPublish,
  onToast,
}: {
  open: boolean;
  onClose: () => void;
  onPublish: (payload: {
    mediaType: 'image' | 'video';
    src: string;
    caption: string;
  }) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [media, setMedia] = useState<PostMediaItem | null>(null);
  const [caption, setCaption] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  async function handleFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type.startsWith('video/')) {
      try {
        const src = await validateAndReadVideo(file);
        setMedia({ type: 'video', src });
      } catch (err) {
        onToast(String(err));
      }
    } else {
      try {
        const src = await compressImage(file, 840, 0.72);
        setMedia({ type: 'image', src });
      } catch {
        onToast('Could not read photo.');
      }
    }
    e.target.value = '';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!media) return onToast('Choose a photo or video first.');
    setBusy(true);
    try {
      await onPublish({ mediaType: media.type, src: media.src, caption: caption.trim() });
      setMedia(null);
      setCaption('');
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish story.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden modal-pop">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
              Add Story
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Expires automatically after 24 hours
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <label className="block border-2 border-dashed border-blue-200 dark:border-blue-900/70 rounded-2xl p-5 text-center cursor-pointer hover:bg-blue-50/40 dark:hover:bg-blue-950/20">
            <CloudUpload className="w-6 h-6 text-[#0066FF] mx-auto mb-1.5" />
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              Choose a photo or video
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Video max: 14 MB & 60 seconds
            </div>
            <input
              type="file"
              accept="image/*,video/*"
              onChange={handleFile}
              className="hidden"
            />
          </label>

          {media && (
            <div className="rounded-2xl overflow-hidden max-h-56 bg-black flex items-center justify-center">
              {media.type === 'video' ? (
                <video src={media.src} controls className="w-full h-56 object-cover" />
              ) : (
                <img src={media.src} alt="Story preview" className="w-full h-56 object-cover" />
              )}
            </div>
          )}

          <input
            type="text"
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            placeholder="Add a caption..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
          />

          <button
            type="submit"
            disabled={busy}
            className="w-full py-3 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-50 text-white font-semibold text-sm tap-bounce"
          >
            {busy ? 'Publishing...' : 'Publish Story'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function CommentsModal({
  post,
  onClose,
  onSubmit,
}: {
  post: PostItem | null;
  onClose: () => void;
  onSubmit: (postId: string, text: string, sticker?: string | null) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [showStickers, setShowStickers] = useState(false);
  if (!post) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!post || !text.trim()) return;
    const body = text.trim();
    setText('');
    await onSubmit(post.id, body, null);
  }

  async function handleStickerSelect(stk: StickerDef) {
    if (!post) return;
    setShowStickers(false);
    await onSubmit(post.id, stk.label, stk.id);
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-lg bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[82vh] flex flex-col modal-pop">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Comments ({post.comments.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {post.comments.length === 0 ? (
            <p className="text-sm text-slate-400 text-center py-6">No comments yet.</p>
          ) : (
            post.comments.map((c) => (
              <div
                key={c.id}
                className="flex items-start gap-2.5 bg-slate-50 dark:bg-slate-900/70 rounded-2xl px-3.5 py-2.5"
              >
                <UserAvatar src={c.userAvatar} name={c.userName} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-white">
                      {c.userName}
                    </span>
                    <span className="text-[10px] text-slate-400 tabular-nums">
                      {timeAgo(c.createdAt)}
                    </span>
                  </div>
                  {c.sticker && getStickerById(c.sticker) ? (
                    <div className="mt-1.5">
                      <StickerGraphic stickerId={c.sticker} size="md" />
                    </div>
                  ) : (
                    <p className="text-sm text-slate-700 dark:text-slate-300 break-words">
                      {c.text}
                    </p>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {showStickers && <StickerPicker onSelect={handleStickerSelect} />}

        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
        >
          <button
            type="button"
            onClick={() => setShowStickers((v) => !v)}
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors ${
              showStickers
                ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
            aria-label="Send sticker comment"
          >
            <Sticker className="w-5 h-5" />
          </button>
          <input
            type="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Write a comment..."
            className="flex-1 min-w-0 px-4 py-2.5 rounded-full bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0066FF]"
            required
          />
          <button
            type="submit"
            className="px-4 py-2.5 rounded-full bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-sm font-semibold shrink-0 tap-bounce"
          >
            Post
          </button>
        </form>
      </div>
    </div>
  );
}

export function EditPostModal({
  post,
  onClose,
  onSave,
  onToast,
}: {
  post: PostItem | null;
  onClose: () => void;
  onSave: (
    postId: string,
    payload: { caption: string; location: string; audio?: PostAudio | null }
  ) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [caption, setCaption] = useState(post?.caption || '');
  const [location, setLocation] = useState(post?.location || 'Ruhango, Rwanda');
  const [audioDraft, setAudioDraft] = useState<PostAudio | null>(post?.audio || null);
  const [audioTouched, setAudioTouched] = useState(false);

  if (!post) return null;

  async function handleAudio(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await extractAudioFromFile(file);
      setAudioDraft({ src: res.src, label: res.label, startSec: 0, durationSec: 20 });
      setAudioTouched(true);
      onToast(`Audio ready: ${res.label}`);
    } catch (err) {
      onToast(String(err));
    }
    e.target.value = '';
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!post) return;
    await onSave(post.id, {
      caption: caption.trim(),
      location: location.trim(),
      audio: audioTouched ? audioDraft : undefined,
    });
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col modal-pop">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Edit Post
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 overflow-y-auto">
          <textarea
            rows={3}
            value={caption}
            onChange={(e) => setCaption(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
            required
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
            required
          />

          <div className="p-3.5 rounded-2xl bg-blue-50/60 dark:bg-blue-950/25 space-y-2.5">
            <label className="block py-2 px-3 rounded-xl bg-white dark:bg-slate-900 border border-dashed border-blue-300 dark:border-blue-800 text-[#0066FF] dark:text-[#60A5FA] text-xs font-semibold text-center cursor-pointer">
              {audioDraft ? 'Replace song' : 'Add song'}
              <input type="file" accept="audio/*,video/*" onChange={handleAudio} className="hidden" />
            </label>
            {audioDraft && (
              <AudioTrimmer
                audio={audioDraft}
                onChange={(next) => {
                  setAudioDraft(next);
                  setAudioTouched(true);
                }}
              />
            )}
          </div>

          <div className="flex gap-2">
            {audioDraft && (
              <button
                type="button"
                onClick={() => {
                  setAudioDraft(null);
                  setAudioTouched(true);
                  onToast('Audio will be removed on save.');
                }}
                className="px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 tap-bounce"
              >
                Remove Audio
              </button>
            )}
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white font-semibold text-sm tap-bounce"
            >
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function PostViewerModal({
  post,
  currentUserId,
  users,
  onClose,
  onReact,
  onToggleBookmark,
  onTogglePin,
  onOpenEdit,
  onDelete,
  onSearchTag,
  onToast,
}: {
  post: PostItem | null;
  currentUserId: string;
  users: Record<string, UserProfile>;
  onClose: () => void;
  onReact: (postId: string, emoji: string) => void;
  onToggleBookmark: (postId: string) => void;
  onTogglePin: (postId: string) => void;
  onOpenEdit: (postId: string) => void;
  onDelete: (postId: string) => void;
  onSearchTag: (tag: string) => void;
  onToast: (msg: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const viewerAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [post?.id]);

  useEffect(() => {
    const el = viewerAudioRef.current;
    if (!el || !post?.audio) return;
    const startSec = Number(post.audio.startSec || 0);
    const endSec = startSec + Math.min(20, Math.max(5, Number(post.audio.durationSec || 20)));
    const onTimeUpdate = () => {
      if (el.currentTime >= endSec) {
        el.currentTime = startSec;
      }
    };
    const onLoaded = () => {
      el.currentTime = startSec;
      el.play().catch(() => {});
    };
    el.addEventListener('loadedmetadata', onLoaded);
    el.addEventListener('timeupdate', onTimeUpdate);
    if (el.readyState >= 1) onLoaded();
    return () => {
      el.pause();
      el.removeEventListener('loadedmetadata', onLoaded);
      el.removeEventListener('timeupdate', onTimeUpdate);
    };
  }, [post?.id, post?.audio]);

  if (!post) return null;
  const author = users[post.userId];
  const first = post.media[0];
  const isOwner = post.userId === currentUserId;
  const saved = post.bookmarkedBy.includes(currentUserId);

  async function handleCopy() {
    if (!post) return;
    const url = `${window.location.origin}${window.location.pathname}#post-${post.id}`;
    const ok = await copyToClipboard(url);
    onToast(ok ? 'Post link copied.' : 'Could not copy link.');
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={() => setMenuOpen(false)}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl modal-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <UserAvatar src={author?.avatar} name={author?.name || 'Member'} size="sm" />
            <div className="min-w-0">
              <div className="font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-1 truncate">
                {author?.name || 'Member'}
                {author?.verified && <VerifiedBadge className="w-3.5 h-3.5" />}
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {post.location} · {timeAgo(post.createdAt)}
              </div>
            </div>
          </div>

          {/* Three-dot menu + close */}
          <div className="flex items-center gap-1 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 tap-bounce"
                aria-label="Post options"
              >
                <MoreHorizontal className="w-5 h-5" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-10 z-30 w-44 bg-white dark:bg-[#171E2E] border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl py-1.5 menu-pop">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onToggleBookmark(post.id);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <Bookmark className="w-3.5 h-3.5 text-slate-400" />
                    <span>{saved ? 'Remove Saved' : 'Save Post'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      handleCopy();
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    <span>Copy Link</span>
                  </button>
                  {isOwner && (
                    <>
                      <div className="my-1 h-px bg-slate-100 dark:bg-slate-800" />
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onTogglePin(post.id);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                      >
                        <Pin className="w-3.5 h-3.5 text-[#0066FF]" />
                        <span>{post.pinned ? 'Unpin Post' : 'Pin Post'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onClose();
                          onOpenEdit(post.id);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-[#0066FF] dark:text-[#60A5FA] hover:bg-blue-50 dark:hover:bg-blue-950/30 flex items-center gap-2"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Post</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onDelete(post.id);
                          onClose();
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-2"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Post</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {first && (
          <div className="bg-black">
            {first.type === 'video' ? (
              <video src={first.src} controls className="w-full max-h-[460px]" />
            ) : (
              <img
                src={first.src}
                alt={post.caption.slice(0, 80)}
                referrerPolicy="no-referrer"
                className="w-full max-h-[460px] object-contain mx-auto"
              />
            )}
          </div>
        )}

        {post.audio && (
          <div className="p-3 bg-blue-50 dark:bg-blue-950/30 border-b border-slate-200 dark:border-slate-800 space-y-1.5">
            <div className="text-xs font-semibold text-[#0066FF] dark:text-[#60A5FA] flex items-center justify-between gap-1.5">
              <span className="inline-flex items-center gap-1.5 truncate">
                <Music className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{post.audio.label}</span>
              </span>
              <span className="text-[11px] tabular-nums shrink-0">
                {post.audio.startSec}s–{post.audio.startSec + post.audio.durationSec}s
              </span>
            </div>
            <audio ref={viewerAudioRef} src={post.audio.src} controls className="w-full h-9" />
          </div>
        )}

        <div className="p-4 space-y-3">
          <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
            <CaptionText
              text={post.caption}
              onHashtagClick={(tag) => {
                onClose();
                onSearchTag(tag);
              }}
            />
          </p>

          <div className="flex flex-wrap gap-1.5">
            {REACTION_EMOJIS.map((em) => {
              const list = post.reactions[em] || [];
              const active = list.includes(currentUserId);
              return (
                <button
                  key={em}
                  type="button"
                  onClick={() => onReact(post.id, em)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium tabular-nums tap-bounce ${
                    active
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-[#0066FF] dark:text-[#60A5FA]'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {em} {list.length}
                </button>
              );
            })}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {post.comments.length === 0 ? (
              <p className="text-xs text-slate-400">No comments yet.</p>
            ) : (
              post.comments.map((c) => (
                <div
                  key={c.id}
                  className="text-xs bg-slate-50 dark:bg-slate-900 rounded-xl px-3 py-2 text-slate-700 dark:text-slate-300"
                >
                  <span className="font-semibold text-slate-900 dark:text-white mr-1">
                    {c.userName}:
                  </span>
                  {c.sticker && getStickerById(c.sticker) ? (
                    <div className="mt-1">
                      <StickerGraphic stickerId={c.sticker} size="sm" />
                    </div>
                  ) : (
                    c.text
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function EditProfileModal({
  open,
  user,
  onClose,
  onSaveProfile,
  onChangePassword,
  onToast,
}: {
  open: boolean;
  user: UserProfile;
  onClose: () => void;
  onSaveProfile: (payload: {
    name: string;
    username: string;
    bio: string;
    avatar: string;
    coverPhoto: string | null;
    age: number | null;
    combination: string;
  }) => Promise<void>;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [bio, setBio] = useState(user.bio || '');
  const [avatar, setAvatar] = useState(user.avatar || '');
  const [coverPhoto, setCoverPhoto] = useState<string | null>(user.coverPhoto || null);
  const [age, setAge] = useState(user.age ? String(user.age) : '');
  const [combination, setCombination] = useState(user.combination || '');
  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [cropDraft, setCropDraft] = useState<{ src: string; mode: CropMode } | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(user.name);
    setUsername(user.username);
    setBio(user.bio || '');
    setAvatar(user.avatar || '');
    setCoverPhoto(user.coverPhoto || null);
    setAge(user.age ? String(user.age) : '');
    setCombination(user.combination || '');
    setCropDraft(null);
  }, [open, user.id]);

  if (!open) return null;

  function readFileForCrop(file: File, mode: CropMode) {
    if (!file.type.startsWith('image/')) {
      onToast('Hitamo ifoto (JPG, PNG cyangwa WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrl = String(ev.target?.result || '');
      if (!dataUrl) {
        onToast('Could not read photo.');
        return;
      }
      setCropDraft({ src: dataUrl, mode });
    };
    reader.onerror = () => onToast('Could not read photo.');
    reader.readAsDataURL(file);
  }

  function handleAvatarChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) readFileForCrop(file, 'avatar');
    e.target.value = '';
  }

  function handleCoverChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) readFileForCrop(file, 'cover');
    e.target.value = '';
  }

  async function handleProfileSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      await onSaveProfile({
        name: name.trim(),
        username: username.trim(),
        bio: bio.trim(),
        avatar,
        coverPhoto,
        age: age.trim() ? Number(age) : null,
        combination,
      });
      onClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update profile.');
    }
  }

  async function handlePwSubmit(e: FormEvent) {
    e.preventDefault();
    if (newPw.length < 6) {
      return onToast('New password must be at least 6 characters.');
    }
    try {
      await onChangePassword(currentPw, newPw);
      setCurrentPw('');
      setNewPw('');
      onToast('Password updated.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to update password.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white dark:bg-[#111622] border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col modal-pop">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display font-bold text-base text-slate-900 dark:text-white">
            Edit Profile & Security
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 tap-bounce"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          <form onSubmit={handleProfileSubmit} className="space-y-3">
            {/* Cover photo edit/delete */}
            <div className="relative h-24 rounded-2xl overflow-hidden bg-gradient-to-r from-[#0066FF] to-[#1D4ED8]">
              {coverPhoto && (
                <img src={coverPhoto} alt="Cover preview" className="w-full h-full object-cover" />
              )}
              <div className="absolute inset-0 bg-black/30 flex items-center justify-center gap-2">
                <label className="px-3 py-1.5 rounded-xl bg-black/65 hover:bg-black text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer tap-bounce">
                  <Camera className="w-3.5 h-3.5" />
                  <span>{coverPhoto ? 'Change Cover' : 'Add Cover'}</span>
                  <input type="file" accept="image/*" onChange={handleCoverChange} className="hidden" />
                </label>
                {coverPhoto && (
                  <button
                    type="button"
                    onClick={() => setCoverPhoto(null)}
                    className="px-3 py-1.5 rounded-xl bg-red-600/90 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1 tap-bounce"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-3">
              <UserAvatar src={avatar} name={name || user.name} size="lg" />
              <label className="px-3.5 py-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-[#0066FF] dark:text-[#60A5FA] text-xs font-semibold cursor-pointer tap-bounce">
                Change Profile Photo
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
              </label>
            </div>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Full Name"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
              required
            />
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
              required
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="number"
                min={10}
                max={99}
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder="Age (optional)"
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 tabular-nums"
              />
              <select
                value={combination}
                onChange={(e) => setCombination(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
              >
                <option value="">Combination...</option>
                {LYCEE_COMBINATIONS.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <textarea
              rows={2}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Bio"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white font-semibold text-sm tap-bounce"
            >
              Save Profile
            </button>
          </form>

          {user.provider !== 'google' && user.provider !== 'google_local' && (
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              <h4 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                Change Password
              </h4>
              <form onSubmit={handlePwSubmit} className="space-y-2.5">
                <input
                  type="password"
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  placeholder="Current password"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                  required
                />
                <input
                  type="password"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  placeholder="New password (min 6 characters)"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100"
                  required
                />
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold tap-bounce"
                >
                  Update Password
                </button>
              </form>
            </div>
          )}
        </div>
      </div>

      <ImageCropModal
        open={Boolean(cropDraft)}
        src={cropDraft?.src || null}
        mode={cropDraft?.mode || 'avatar'}
        onCancel={() => setCropDraft(null)}
        onConfirm={(croppedDataUrl) => {
          if (cropDraft?.mode === 'avatar') setAvatar(croppedDataUrl);
          else setCoverPhoto(croppedDataUrl);
          setCropDraft(null);
          onToast('Ifoto yatunganyijwe! Kanda Save Profile kugira ngo ibikwe.');
        }}
      />
    </div>
  );
}

export function LightboxModal({
  src,
  onClose,
}: {
  src: string | null;
  onClose: () => void;
}) {
  if (!src) return null;
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] bg-black/95 flex items-center justify-center p-4"
    >
      <img
        src={src}
        alt="Full preview"
        onClick={(e) => e.stopPropagation()}
        className="max-w-full max-h-[90vh] rounded-2xl object-contain modal-pop"
      />
      <button
        type="button"
        onClick={onClose}
        className="absolute top-5 right-5 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center tap-bounce"
        aria-label="Close preview"
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}
