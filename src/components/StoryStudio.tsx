import {
  ChangeEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
  WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  Camera,
  Check,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  Italic,
  Layers,
  Lock,
  Music,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Search,
  Send,
  ShieldBan,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { UserAvatar } from './BrandMark';
import { StoryMusicPanel } from './StoryMusicPanel';
import {
  blobToDataUrl,
  decodeLocalAudioFile,
  formatAudioTime,
  MAX_STORY_DURATION_SEC,
  MIN_STORY_DURATION_SEC,
  sliceAudioBufferToWavBlob,
  supportsMediaRecorderMux,
  type LocalAudioTrack,
} from '../utils/storyAudio';
import {
  CANVAS_BG_PRESETS,
  exportStoryImageDataUrl,
  formatStickerDynamicValue,
  renderMixedStoryVideoBlob,
  STICKER_CATEGORIES,
  STICKER_LIBRARY,
  STORY_FONTS,
  STORY_TEXT_COLORS,
  type StickerTemplate,
} from '../utils/storyRenderer';
import { MAX_VIDEO_BYTES, MAX_VIDEO_SECONDS } from '../utils/media';
import type {
  StoryLayer,
  StoryPrivacy,
  StoryStickerCategory,
  StoryStickerLayer,
  StoryTextBgMode,
  StoryTextLayer,
  UserProfile,
} from '../types';

export interface StoryPublishPayload {
  mediaType: 'image' | 'video';
  src: string;
  renderedBlob?: Blob | null;
  caption: string;
  durationSec: number;
  privacy: StoryPrivacy;
  allowedUserIds: string[];
  excludedUserIds: string[];
  bgStyle: string;
  musicLabel?: string;
  musicBlob?: Blob | null;
  musicDataUrl?: string | null;
  musicStartSec?: number;
  musicDurationSec?: number;
  hasMixedAudio?: boolean;
}

type ToolTab = 'media' | 'text' | 'stickers' | 'music' | 'layers' | 'privacy';

interface EditorSnapshot {
  bgId: string;
  mediaScale: number;
  mediaOffsetX: number;
  mediaOffsetY: number;
  layers: StoryLayer[];
}

const makeLayerId = (prefix: string) =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

const DRAFT_LAYERS_KEY = 'ikirezi_story_studio_draft_v1';

export function StoryStudio({
  open,
  currentUserId,
  users,
  blockedUserIds,
  onToggleBlockUser,
  onClose,
  onPublish,
  onToast,
}: {
  open: boolean;
  currentUserId: string;
  users: Record<string, UserProfile>;
  blockedUserIds: string[];
  onToggleBlockUser: (userId: string) => void;
  onClose: () => void;
  onPublish: (payload: StoryPublishPayload) => Promise<void>;
  onToast: (msg: string) => void;
}) {
  // Media state
  const [mediaType, setMediaType] = useState<'image' | 'video' | null>(null);
  const [mediaSrc, setMediaSrc] = useState<string>('');
  const [videoDurationSec, setVideoDurationSec] = useState<number>(10);
  const [cameraOpen, setCameraOpen] = useState(false);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);

  // Canvas transform & layer state
  const [bgId, setBgId] = useState<string>('royal');
  const [mediaScale, setMediaScale] = useState<number>(1);
  const [mediaOffsetX, setMediaOffsetX] = useState<number>(0);
  const [mediaOffsetY, setMediaOffsetY] = useState<number>(0);
  const [layers, setLayers] = useState<StoryLayer[]>([]);
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(null);
  const [caption, setCaption] = useState<string>('');
  const [customLocation, setCustomLocation] = useState<string>('Lycée de Ruhango');

  // Undo / Redo history
  const [past, setPast] = useState<EditorSnapshot[]>([]);
  const [future, setFuture] = useState<EditorSnapshot[]>([]);

  // Audio state
  const [tracks, setTracks] = useState<LocalAudioTrack[]>([]);
  const [activeTrackId, setActiveTrackId] = useState<string | null>(null);
  const [trimStartSec, setTrimStartSec] = useState<number>(0);
  const [trimEndSec, setTrimEndSec] = useState<number>(15);
  const [storyDurationSec, setStoryDurationSec] = useState<number>(8);
  const [uploadAudioAllowed, setUploadAudioAllowed] = useState<boolean>(false);
  const [importingAudio, setImportingAudio] = useState<boolean>(false);

  // Privacy state
  const [privacy, setPrivacy] = useState<StoryPrivacy>('contacts');
  const [allowedUserIds, setAllowedUserIds] = useState<string[]>([]);
  const [excludedUserIds, setExcludedUserIds] = useState<string[]>([]);
  const [privacySearch, setPrivacySearch] = useState<string>('');

  // UI state
  const [activeTool, setActiveTool] = useState<ToolTab>('media');
  const [mobileSheetOpen, setMobileSheetOpen] = useState<boolean>(true);
  const [stickerCat, setStickerCat] = useState<StoryStickerCategory>('emoji');
  const [previewMode, setPreviewMode] = useState<boolean>(false);
  const [previewMuted, setPreviewMuted] = useState<boolean>(false);
  const [previewProgress, setPreviewProgress] = useState<number>(0);
  const [publishing, setPublishing] = useState<boolean>(false);
  const [publishStatus, setPublishStatus] = useState<string>('');
  const [publishPct, setPublishPct] = useState<number>(0);
  const [showCenterX, setShowCenterX] = useState<boolean>(false);
  const [showCenterY, setShowCenterY] = useState<boolean>(false);
  const [confirmDiscard, setConfirmDiscard] = useState<boolean>(false);

  // Refs for DOM elements & touch gestures
  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const dragRef = useRef<{
    type: 'layer' | 'media';
    layerId?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const pinchRef = useRef<{
    dist: number;
    angle: number;
    origScale: number;
    origRotation: number;
    targetLayerId: string | null;
  } | null>(null);

  const activeTrack = useMemo(
    () => tracks.find((t) => t.id === activeTrackId) || null,
    [tracks, activeTrackId]
  );

  const effectiveMaxDuration = useMemo(() => {
    if (mediaType === 'video') {
      return Math.max(MIN_STORY_DURATION_SEC, Math.min(MAX_STORY_DURATION_SEC, Math.ceil(videoDurationSec)));
    }
    return MAX_STORY_DURATION_SEC;
  }, [mediaType, videoDurationSec]);

  const effectiveDuration = useMemo(() => {
    if (activeTrack) {
      const len = Math.max(MIN_STORY_DURATION_SEC, trimEndSec - trimStartSec);
      return Math.min(effectiveMaxDuration, len);
    }
    if (mediaType === 'video') {
      return Math.min(effectiveMaxDuration, Math.max(MIN_STORY_DURATION_SEC, storyDurationSec));
    }
    return Math.min(MAX_STORY_DURATION_SEC, Math.max(MIN_STORY_DURATION_SEC, storyDurationSec));
  }, [activeTrack, trimStartSec, trimEndSec, mediaType, storyDurationSec, effectiveMaxDuration]);

  const selectedLayer = useMemo(
    () => layers.find((l) => l.id === selectedLayerId) || null,
    [layers, selectedLayerId]
  );

  const otherUsers = useMemo(
    () =>
      Object.values(users)
        .filter((u) => u.id !== currentUserId)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users, currentUserId]
  );

  const filteredPrivacyUsers = useMemo(() => {
    const q = privacySearch.trim().toLowerCase();
    if (!q) return otherUsers;
    return otherUsers.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.combination || '').toLowerCase().includes(q)
    );
  }, [otherUsers, privacySearch]);

  // Restore saved text/bg/privacy draft on open
  useEffect(() => {
    if (!open) return;
    setPreviewMode(false);
    setConfirmDiscard(false);
    try {
      const raw = localStorage.getItem(DRAFT_LAYERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<EditorSnapshot & { caption?: string; privacy?: StoryPrivacy }>;
        if (parsed.bgId && CANVAS_BG_PRESETS.some((b) => b.id === parsed.bgId)) {
          setBgId(parsed.bgId);
        }
        if (Array.isArray(parsed.layers) && layers.length === 0) {
          setLayers(parsed.layers.slice(0, 20));
        }
        if (parsed.caption && !caption) {
          setCaption(parsed.caption);
        }
        if (parsed.privacy && ['contacts', 'except', 'only'].includes(parsed.privacy)) {
          setPrivacy(parsed.privacy);
        }
      }
    } catch {
      // Ignore corrupt draft
    }
  }, [open]);

  // Auto-save lightweight editing draft
  useEffect(() => {
    if (!open) return;
    try {
      localStorage.setItem(
        DRAFT_LAYERS_KEY,
        JSON.stringify({ bgId, layers, caption, privacy })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [open, bgId, layers, caption, privacy]);

  // Cleanup camera stream when closed
  const stopCamera = useCallback(() => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current = null;
    }
    setCameraOpen(false);
  }, []);

  useEffect(() => {
    if (!open) {
      stopCamera();
      setPreviewMode(false);
      if (previewAudioRef.current) previewAudioRef.current.pause();
    }
  }, [open, stopCamera]);

  // Undo / Redo helpers
  const pushHistory = useCallback(
    (nextSnap?: Partial<EditorSnapshot>) => {
      const current: EditorSnapshot = { bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers };
      setPast((prev) => [...prev.slice(-39), current]);
      setFuture([]);
      if (nextSnap?.bgId !== undefined) setBgId(nextSnap.bgId);
      if (nextSnap?.mediaScale !== undefined) setMediaScale(nextSnap.mediaScale);
      if (nextSnap?.mediaOffsetX !== undefined) setMediaOffsetX(nextSnap.mediaOffsetX);
      if (nextSnap?.mediaOffsetY !== undefined) setMediaOffsetY(nextSnap.mediaOffsetY);
      if (nextSnap?.layers !== undefined) setLayers(nextSnap.layers);
    },
    [bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers]
  );

  const handleUndo = useCallback(() => {
    if (past.length === 0) return;
    const prevSnap = past[past.length - 1];
    const current: EditorSnapshot = { bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers };
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [current, ...f.slice(0, 39)]);
    setBgId(prevSnap.bgId);
    setMediaScale(prevSnap.mediaScale);
    setMediaOffsetX(prevSnap.mediaOffsetX);
    setMediaOffsetY(prevSnap.mediaOffsetY);
    setLayers(prevSnap.layers);
  }, [past, bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers]);

  const handleRedo = useCallback(() => {
    if (future.length === 0) return;
    const nextSnap = future[0];
    const current: EditorSnapshot = { bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers };
    setFuture((f) => f.slice(1));
    setPast((p) => [...p.slice(-39), current]);
    setBgId(nextSnap.bgId);
    setMediaScale(nextSnap.mediaScale);
    setMediaOffsetX(nextSnap.mediaOffsetX);
    setMediaOffsetY(nextSnap.mediaOffsetY);
    setLayers(nextSnap.layers);
  }, [future, bgId, mediaScale, mediaOffsetX, mediaOffsetY, layers]);

  // Keyboard shortcuts (Ctrl+Z, Ctrl+Shift+Z, Delete)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');
      if (inInput) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'Escape') {
        if (previewMode) setPreviewMode(false);
        else setSelectedLayerId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, handleUndo, handleRedo, previewMode]);

  // Synchronized preview playback loop (progress + audio + video)
  useEffect(() => {
    if (!previewMode || !open) {
      if (previewAudioRef.current) previewAudioRef.current.pause();
      setPreviewProgress(0);
      return;
    }

    const totalMs = Math.max(2000, effectiveDuration * 1000);
    let loopStart = performance.now();
    let rafId = 0;

    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      videoRef.current.muted = previewMuted || Boolean(activeTrack);
      videoRef.current.play().catch(() => {});
    }

    if (previewAudioRef.current && activeTrack) {
      previewAudioRef.current.currentTime = trimStartSec;
      previewAudioRef.current.muted = previewMuted;
      previewAudioRef.current.play().catch(() => {});
    }

    const tick = (now: number) => {
      const elapsed = now - loopStart;
      const pct = Math.min(100, (elapsed / totalMs) * 100);
      setPreviewProgress(pct);
      if (elapsed >= totalMs) {
        loopStart = now;
        if (previewAudioRef.current && activeTrack) {
          previewAudioRef.current.currentTime = trimStartSec;
          previewAudioRef.current.play().catch(() => {});
        }
        if (videoRef.current) {
          videoRef.current.currentTime = 0;
          videoRef.current.play().catch(() => {});
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [previewMode, open, effectiveDuration, activeTrack, trimStartSec, previewMuted]);

  if (!open) return null;

  // ---------- Media Import & Camera ----------

  async function handleMediaFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    if (file.type.startsWith('video/')) {
      if (file.size > MAX_VIDEO_BYTES) {
        onToast('Video exceeds the 14 MB limit. Please choose a shorter clip.');
        return;
      }
      const url = URL.createObjectURL(file);
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.onloadedmetadata = () => {
        if (vid.duration > MAX_VIDEO_SECONDS) {
          URL.revokeObjectURL(url);
          onToast('Video must be 60 seconds or shorter.');
          return;
        }
        const reader = new FileReader();
        reader.onload = (ev) => {
          URL.revokeObjectURL(url);
          const dataUrl = String(ev.target?.result || '');
          const dur = Math.max(MIN_STORY_DURATION_SEC, Math.min(MAX_STORY_DURATION_SEC, Math.round(vid.duration)));
          pushHistory({ mediaScale: 1, mediaOffsetX: 0, mediaOffsetY: 0 });
          setMediaType('video');
          setMediaSrc(dataUrl);
          setVideoDurationSec(vid.duration || 10);
          setStoryDurationSec(dur);
          if (activeTrack) {
            setTrimEndSec(Math.min(activeTrack.durationSec, trimStartSec + dur));
          }
          onToast('Video loaded onto 9:16 canvas.');
        };
        reader.onerror = () => {
          URL.revokeObjectURL(url);
          onToast('Could not read video file.');
        };
        reader.readAsDataURL(file);
      };
      vid.onerror = () => {
        URL.revokeObjectURL(url);
        onToast('Unsupported video format in this browser.');
      };
      vid.src = url;
      return;
    }

    if (!file.type.startsWith('image/')) {
      onToast('Please pick a JPG, PNG, WebP, GIF, or MP4 file.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (ev) => {
      const rawUrl = String(ev.target?.result || '');
      if (!rawUrl) return;
      pushHistory({ mediaScale: 1, mediaOffsetX: 0, mediaOffsetY: 0 });
      setMediaType('image');
      setMediaSrc(rawUrl);
      onToast('Photo added! Pinch or drag to frame.');
    };
    reader.onerror = () => onToast('Could not read photo file.');
    reader.readAsDataURL(file);
  }

  async function openLiveCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
      onToast('Live camera is unavailable in this browser. Use the Camera file picker instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: false,
      });
      cameraStreamRef.current = stream;
      setCameraOpen(true);
      requestAnimationFrame(() => {
        if (cameraVideoRef.current) {
          cameraVideoRef.current.srcObject = stream;
          cameraVideoRef.current.play().catch(() => {});
        }
      });
    } catch {
      onToast('Camera permission denied or unavailable. Select media from gallery.');
    }
  }

  function captureCameraPhoto() {
    const vid = cameraVideoRef.current;
    if (!vid || !vid.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = vid.videoWidth;
    c.height = vid.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(vid, 0, 0, c.width, c.height);
    const dataUrl = c.toDataURL('image/jpeg', 0.9);
    stopCamera();
    pushHistory({ mediaScale: 1, mediaOffsetX: 0, mediaOffsetY: 0 });
    setMediaType('image');
    setMediaSrc(dataUrl);
    onToast('Photo captured onto canvas.');
  }

  // ---------- Audio Import ----------

  async function handleImportAudio(file: File) {
    setImportingAudio(true);
    try {
      const track = await decodeLocalAudioFile(file);
      setTracks((prev) => [track, ...prev]);
      setActiveTrackId(track.id);
      const defaultLen = Math.min(effectiveMaxDuration, Math.min(15, Math.max(MIN_STORY_DURATION_SEC, track.durationSec)));
      setTrimStartSec(0);
      setTrimEndSec(Number(defaultLen.toFixed(1)));
      setStoryDurationSec(Math.round(defaultLen));
      setUploadAudioAllowed(false); // Always opt-in!
      onToast(`Loaded "${track.name}" (${formatAudioTime(track.durationSec)}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not import audio file.');
    } finally {
      setImportingAudio(false);
    }
  }

  // ---------- Layer CRUD ----------

  function addTextLayer() {
    const newLayer: StoryTextLayer = {
      id: makeLayerId('txt'),
      kind: 'text',
      text: 'Tap to edit',
      x: 0.5,
      y: 0.48,
      fontId: 'bold',
      bold: true,
      italic: false,
      fontSize: 30,
      color: '#FFFFFF',
      bgMode: 'translucent',
      bgColor: '#0066FF',
      align: 'center',
      rotation: 0,
      shadow: true,
      scale: 1,
      visible: true,
    };
    pushHistory({ layers: [...layers, newLayer] });
    setSelectedLayerId(newLayer.id);
    setActiveTool('text');
  }

  function addStickerLayer(tpl: StickerTemplate, overrideLabel?: string, overrideSublabel?: string) {
    const newLayer: StoryStickerLayer = {
      id: makeLayerId('stk'),
      kind: 'sticker',
      category: tpl.category,
      stickerId: tpl.stickerId,
      label: overrideLabel ?? tpl.label,
      sublabel: overrideSublabel ?? tpl.sublabel,
      glyph: tpl.glyph,
      accent: tpl.accent,
      animation: tpl.animation || 'none',
      x: 0.5,
      y: 0.45 + (Math.random() - 0.5) * 0.14,
      scale: 1,
      rotation: 0,
      visible: true,
    };
    pushHistory({ layers: [...layers, newLayer] });
    setSelectedLayerId(newLayer.id);
  }

  function updateLayer(id: string, patch: Partial<StoryTextLayer> | Partial<StoryStickerLayer>, record = false) {
    const next = layers.map((l) => (l.id === id ? ({ ...l, ...patch } as StoryLayer) : l));
    if (record) pushHistory({ layers: next });
    else setLayers(next);
  }

  function deleteLayer(id: string) {
    pushHistory({ layers: layers.filter((l) => l.id !== id) });
    if (selectedLayerId === id) setSelectedLayerId(null);
  }

  function duplicateLayer(id: string) {
    const src = layers.find((l) => l.id === id);
    if (!src) return;
    const copy: StoryLayer = {
      ...src,
      id: makeLayerId(src.kind === 'text' ? 'txt' : 'stk'),
      x: Math.min(0.88, src.x + 0.05),
      y: Math.min(0.88, src.y + 0.05),
    };
    pushHistory({ layers: [...layers, copy] });
    setSelectedLayerId(copy.id);
  }

  function moveLayerOrder(id: string, dir: 'up' | 'down') {
    const idx = layers.findIndex((l) => l.id === id);
    if (idx < 0) return;
    const target = dir === 'up' ? idx + 1 : idx - 1;
    if (target < 0 || target >= layers.length) return;
    const next = [...layers];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    pushHistory({ layers: next });
  }

  // ---------- Pointer / Touch Gestures ----------

  function onLayerPointerDown(layer: StoryLayer, e: ReactPointerEvent) {
    if (previewMode) return;
    e.stopPropagation();
    setSelectedLayerId(layer.id);
    dragRef.current = {
      type: 'layer',
      layerId: layer.id,
      startX: e.clientX,
      startY: e.clientY,
      origX: layer.x,
      origY: layer.y,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onCanvasPointerDown(e: ReactPointerEvent) {
    if (previewMode) return;
    setSelectedLayerId(null);
    if (!mediaSrc) return;
    dragRef.current = {
      type: 'media',
      startX: e.clientX,
      startY: e.clientY,
      origX: mediaOffsetX,
      origY: mediaOffsetY,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onCanvasPointerMove(e: ReactPointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = canvasBoxRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;

    if (drag.type === 'layer' && drag.layerId) {
      let nx = Math.max(0.06, Math.min(0.94, drag.origX + dx));
      let ny = Math.max(0.06, Math.min(0.94, drag.origY + dy));
      // Snap to horizontal / vertical center
      if (Math.abs(nx - 0.5) < 0.025) {
        nx = 0.5;
        setShowCenterX(true);
      } else {
        setShowCenterX(false);
      }
      if (Math.abs(ny - 0.5) < 0.025) {
        ny = 0.5;
        setShowCenterY(true);
      } else {
        setShowCenterY(false);
      }
      updateLayer(drag.layerId, { x: nx, y: ny }, false);
    } else if (drag.type === 'media') {
      setMediaOffsetX(Math.max(-0.6, Math.min(0.6, drag.origX + dx)));
      setMediaOffsetY(Math.max(-0.6, Math.min(0.6, drag.origY + dy)));
    }
  }

  function onCanvasPointerUp() {
    dragRef.current = null;
    setShowCenterX(false);
    setShowCenterY(false);
  }

  function onCanvasTouchStart(e: ReactTouchEvent) {
    if (e.touches.length === 2) {
      const a = e.touches[0];
      const b = e.touches[1];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const angle = (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI;
      const sel = layers.find((l) => l.id === selectedLayerId);
      pinchRef.current = {
        dist: Math.max(10, dist),
        angle,
        origScale: sel ? sel.scale : mediaScale,
        origRotation: sel ? sel.rotation : 0,
        targetLayerId: sel ? sel.id : null,
      };
    }
  }

  function onCanvasTouchMove(e: ReactTouchEvent) {
    const p = pinchRef.current;
    if (!p || e.touches.length !== 2) return;
    const a = e.touches[0];
    const b = e.touches[1];
    const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
    const angle = (Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX) * 180) / Math.PI;
    const nextScale = Math.max(0.45, Math.min(3.0, p.origScale * (dist / p.dist)));
    if (p.targetLayerId) {
      const nextRot = Math.round(p.origRotation + (angle - p.angle));
      updateLayer(p.targetLayerId, { scale: nextScale, rotation: nextRot }, false);
    } else if (mediaSrc) {
      setMediaScale(nextScale);
    }
  }

  function onCanvasTouchEnd() {
    pinchRef.current = null;
  }

  function onCanvasWheel(e: ReactWheelEvent) {
    if (!mediaSrc && !selectedLayerId) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.06 : -0.06;
    if (selectedLayer) {
      updateLayer(selectedLayer.id, { scale: Math.max(0.45, Math.min(3, selectedLayer.scale + delta)) }, false);
    } else {
      setMediaScale((s) => Math.max(0.5, Math.min(3, s + delta)));
    }
  }

  // ---------- Publishing Pipeline ----------

  async function handleSendStory() {
    if (!mediaSrc && layers.length === 0) {
      onToast('Add a photo, video, text, or sticker first.');
      return;
    }
    if (privacy === 'only' && allowedUserIds.length === 0) {
      onToast('Select at least one person for "Only share with".');
      setActiveTool('privacy');
      return;
    }

    setPublishing(true);
    setPublishPct(10);
    setPublishStatus('Rendering 9:16 story...');

    try {
      const mediaEl = mediaType === 'video' ? videoRef.current : imgRef.current;
      const renderOpts = {
        bgId,
        mediaScale,
        mediaOffsetX,
        mediaOffsetY,
        layers,
        mediaEl,
        animTimeSec: 0,
        musicLabel: activeTrack?.name,
      };

      const wantMusicMix = Boolean(activeTrack && uploadAudioAllowed);
      let musicBlob: Blob | null = null;
      let musicDataUrl: string | null = null;

      if (wantMusicMix && activeTrack?.audioBuffer) {
        setPublishStatus('Trimming audio segment...');
        setPublishPct(25);
        musicBlob = sliceAudioBufferToWavBlob(activeTrack.audioBuffer, trimStartSec, trimEndSec, {
          sampleRate: 16000,
          mono: true,
          fadeSec: 0.35,
        });
        if (musicBlob.size <= 240_000) {
          musicDataUrl = await blobToDataUrl(musicBlob).catch(() => null);
        }
      }

      // Compute final excluded list (auto-exclude blocked users!)
      const finalExcluded = Array.from(new Set([...excludedUserIds, ...blockedUserIds]));
      const finalAllowed = privacy === 'only' ? allowedUserIds.filter((id) => !blockedUserIds.includes(id)) : [];

      let outMediaType: 'image' | 'video' = 'image';
      let outSrc = '';
      let outBlob: Blob | null = null;
      let hasMixedAudio = false;

      const hasAnimatedStickers = layers.some(
        (l) => l.visible && l.kind === 'sticker' && l.animation && l.animation !== 'none'
      );

      if (mediaType === 'video' && supportsMediaRecorderMux()) {
        setPublishStatus(wantMusicMix ? 'Mixing video & music...' : 'Rendering video story...');
        const mixed = await renderMixedStoryVideoBlob({
          opts: renderOpts,
          durationSec: Math.min(18, effectiveDuration),
          audioBuffer: wantMusicMix ? activeTrack?.audioBuffer : null,
          audioStartSec: trimStartSec,
          onProgress: (p) => setPublishPct(30 + Math.round(p * 0.45)),
        });
        if (mixed && mixed.size > 0) {
          outMediaType = 'video';
          outBlob = mixed;
          outSrc = mediaSrc;
          hasMixedAudio = wantMusicMix && Boolean(activeTrack?.audioBuffer);
        } else {
          outMediaType = 'video';
          outSrc = mediaSrc;
        }
      } else if (mediaType === 'video') {
        outMediaType = 'video';
        outSrc = mediaSrc;
      } else if (hasAnimatedStickers && wantMusicMix && supportsMediaRecorderMux()) {
        setPublishStatus('Rendering animated story...');
        const mixed = await renderMixedStoryVideoBlob({
          opts: renderOpts,
          durationSec: Math.min(15, effectiveDuration),
          audioBuffer: activeTrack?.audioBuffer || null,
          audioStartSec: trimStartSec,
          onProgress: (p) => setPublishPct(30 + Math.round(p * 0.45)),
        });
        if (mixed && mixed.size > 0) {
          outMediaType = 'video';
          outBlob = mixed;
          hasMixedAudio = Boolean(activeTrack?.audioBuffer);
          // Also keep crisp still fallback if video upload fails without Storage
          outSrc = await exportStoryImageDataUrl(renderOpts, 720, 1280, 0.86);
        } else {
          outSrc = await exportStoryImageDataUrl(renderOpts, 720, 1280, 0.86);
        }
      } else {
        setPublishPct(55);
        outSrc = await exportStoryImageDataUrl(renderOpts, 720, 1280, 0.88);
      }

      setPublishStatus('Uploading & publishing...');
      setPublishPct(82);

      await onPublish({
        mediaType: outMediaType,
        src: outSrc,
        renderedBlob: outBlob,
        caption: caption.trim().slice(0, 240),
        durationSec: Math.round(effectiveDuration),
        privacy,
        allowedUserIds: finalAllowed,
        excludedUserIds: finalExcluded,
        bgStyle: bgId,
        musicLabel: activeTrack ? activeTrack.name : undefined,
        musicBlob: wantMusicMix ? musicBlob : null,
        musicDataUrl: wantMusicMix ? musicDataUrl : null,
        musicStartSec: activeTrack ? Number(trimStartSec.toFixed(1)) : 0,
        musicDurationSec: activeTrack ? Math.round(effectiveDuration) : 0,
        hasMixedAudio,
      });

      setPublishPct(100);
      try {
        localStorage.removeItem(DRAFT_LAYERS_KEY);
      } catch {
        // Ignore
      }
      resetAndClose();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to publish story.');
    } finally {
      setPublishing(false);
      setPublishStatus('');
      setPublishPct(0);
    }
  }

  function resetAndClose() {
    stopCamera();
    tracks.forEach((t) => URL.revokeObjectURL(t.objectUrl));
    setTracks([]);
    setActiveTrackId(null);
    setMediaSrc('');
    setMediaType(null);
    setLayers([]);
    setSelectedLayerId(null);
    setCaption('');
    setPast([]);
    setFuture([]);
    setPreviewMode(false);
    setConfirmDiscard(false);
    onClose();
  }

  function requestClose() {
    if (publishing) return;
    if (mediaSrc || layers.length > 0) {
      setConfirmDiscard(true);
    } else {
      resetAndClose();
    }
  }

  const activeBgPreset = CANVAS_BG_PRESETS.find((b) => b.id === bgId) || CANVAS_BG_PRESETS[0];

  const privacyLabel =
    privacy === 'only'
      ? `Only ${allowedUserIds.length} selected`
      : privacy === 'except'
        ? `Contacts except ${excludedUserIds.length + blockedUserIds.length}`
        : blockedUserIds.length > 0
          ? `My contacts (${blockedUserIds.length} blocked)`
          : 'My contacts';

  const tools: { id: ToolTab; label: string; icon: typeof ImagePlus }[] = [
    { id: 'media', label: 'Media', icon: ImagePlus },
    { id: 'text', label: 'Text', icon: Type },
    { id: 'stickers', label: 'Stickers', icon: Smile },
    { id: 'music', label: 'Music', icon: Music },
    { id: 'layers', label: 'Layers', icon: Layers },
    { id: 'privacy', label: 'Privacy', icon: Lock },
  ];

  // ---------- Tool Inspector Body ----------

  function renderToolBody() {
    if (activeTool === 'media') {
      return (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer tap-bounce">
              <ImagePlus className="w-4 h-4" />
              <span>Gallery</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,image/*,video/*"
                onChange={handleMediaFile}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={openLiveCamera}
              className="min-h-[44px] px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 tap-bounce"
            >
              <Camera className="w-4 h-4" />
              <span>Camera</span>
            </button>
          </div>

          <label className="block text-[11px] text-center text-sky-400 underline underline-offset-2 cursor-pointer">
            Or launch native mobile camera
            <input
              type="file"
              accept="image/*,video/*"
              capture="environment"
              onChange={handleMediaFile}
              className="hidden"
            />
          </label>

          {/* Background presets */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-slate-400">Canvas background</div>
            <div className="grid grid-cols-5 gap-2">
              {CANVAS_BG_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => pushHistory({ bgId: preset.id })}
                  className={`h-10 rounded-xl border-2 transition-transform tap-bounce ${
                    bgId === preset.id ? 'border-[#38BDF8] scale-105' : 'border-white/15'
                  }`}
                  style={{ background: preset.css }}
                  title={preset.label}
                  aria-label={preset.label}
                />
              ))}
            </div>
          </div>

          {mediaSrc && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
                <span>Media zoom</span>
                <span>{Math.round(mediaScale * 100)}%</span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.05}
                  value={mediaScale}
                  onChange={(e) => setMediaScale(Number(e.target.value))}
                  className="flex-1 accent-[#38BDF8]"
                />
                <button
                  type="button"
                  onClick={() => pushHistory({ mediaScale: 1, mediaOffsetX: 0, mediaOffsetY: 0 })}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300"
                >
                  Reset
                </button>
              </div>
            </div>
          )}

          {/* Duration */}
          <div className="space-y-1.5">
            <div className="flex justify-between text-[11px] text-slate-400 tabular-nums">
              <span>Story duration</span>
              <span>{Math.round(effectiveDuration)}s (max {effectiveMaxDuration}s)</span>
            </div>
            <input
              type="range"
              min={MIN_STORY_DURATION_SEC}
              max={effectiveMaxDuration}
              step={1}
              value={Math.round(effectiveDuration)}
              onChange={(e) => {
                const d = Number(e.target.value);
                setStoryDurationSec(d);
                if (activeTrack) {
                  setTrimEndSec(Math.min(activeTrack.durationSec, trimStartSec + d));
                }
              }}
              className="w-full accent-[#38BDF8]"
            />
          </div>

          {/* Caption */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-slate-400">
              Reply caption (optional)
            </label>
            <input
              type="text"
              maxLength={240}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Write a short note for viewers..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#38BDF8]"
            />
          </div>
        </div>
      );
    }

    if (activeTool === 'text') {
      const txt = selectedLayer?.kind === 'text' ? selectedLayer : null;
      return (
        <div className="space-y-3.5">
          <button
            type="button"
            onClick={addTextLayer}
            className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] text-white text-xs font-semibold flex items-center justify-center gap-1.5 tap-bounce"
          >
            <Plus className="w-4 h-4" />
            <span>Add Text Layer</span>
          </button>

          {txt ? (
            <div className="space-y-3">
              <textarea
                rows={2}
                value={txt.text}
                onChange={(e) => updateLayer(txt.id, { text: e.target.value })}
                placeholder="Type your story text..."
                className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-sm text-white focus:outline-none focus:border-[#38BDF8] resize-none"
              />

              {/* Fonts */}
              <div className="grid grid-cols-3 gap-1.5">
                {STORY_FONTS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => updateLayer(txt.id, { fontId: f.id }, true)}
                    className={`min-h-[38px] px-2 rounded-lg text-xs border transition-colors ${
                      txt.fontId === f.id
                        ? 'bg-[#0066FF] border-[#38BDF8] text-white'
                        : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                    }`}
                    style={{ fontFamily: f.cssFamily }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              {/* Bold / Italic / Align / Shadow */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateLayer(txt.id, { bold: !txt.bold }, true)}
                  className={`flex-1 min-h-[38px] rounded-lg flex items-center justify-center border ${
                    txt.bold ? 'bg-[#0066FF] border-[#38BDF8] text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                  aria-label="Bold"
                >
                  <Bold className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => updateLayer(txt.id, { italic: !txt.italic }, true)}
                  className={`flex-1 min-h-[38px] rounded-lg flex items-center justify-center border ${
                    txt.italic ? 'bg-[#0066FF] border-[#38BDF8] text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                  }`}
                  aria-label="Italic"
                >
                  <Italic className="w-4 h-4" />
                </button>
                {(['left', 'center', 'right'] as const).map((al) => {
                  const Icon = al === 'left' ? AlignLeft : al === 'right' ? AlignRight : AlignCenter;
                  return (
                    <button
                      key={al}
                      type="button"
                      onClick={() => updateLayer(txt.id, { align: al }, true)}
                      className={`flex-1 min-h-[38px] rounded-lg flex items-center justify-center border ${
                        txt.align === al ? 'bg-[#0066FF] border-[#38BDF8] text-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                      }`}
                      aria-label={`Align ${al}`}
                    >
                      <Icon className="w-4 h-4" />
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => updateLayer(txt.id, { shadow: !txt.shadow }, true)}
                  className={`flex-1 min-h-[38px] rounded-lg text-[10px] font-bold border ${
                    txt.shadow ? 'bg-[#0066FF] border-[#38BDF8] text-white' : 'bg-slate-900 border-slate-700 text-slate-400'
                  }`}
                  title="Text shadow"
                >
                  Aa
                </button>
              </div>

              {/* Background modes */}
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  ['none', 'Plain'],
                  ['solid', 'Solid'],
                  ['translucent', 'Soft'],
                  ['pill', 'Rounded'],
                ] as [StoryTextBgMode, string][]).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => updateLayer(txt.id, { bgMode: mode }, true)}
                    className={`min-h-[34px] rounded-lg text-[11px] font-semibold border ${
                      txt.bgMode === mode ? 'bg-white text-slate-900 border-white' : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {/* Text color swatches */}
              <div className="space-y-1">
                <span className="text-[10px] text-slate-400">Text color</span>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {STORY_TEXT_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => updateLayer(txt.id, { color: c }, true)}
                      className={`w-6 h-6 rounded-full border-2 ${
                        txt.color === c ? 'border-[#38BDF8] scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={`Text color ${c}`}
                    />
                  ))}
                  <input
                    type="color"
                    value={txt.color}
                    onChange={(e) => updateLayer(txt.id, { color: e.target.value })}
                    className="w-6 h-6 rounded-full bg-transparent cursor-pointer"
                    title="Custom text color"
                  />
                </div>
              </div>

              {txt.bgMode !== 'none' && (
                <div className="space-y-1">
                  <span className="text-[10px] text-slate-400">Box color</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {STORY_TEXT_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => updateLayer(txt.id, { bgColor: c }, true)}
                        className={`w-6 h-6 rounded-full border-2 ${
                          txt.bgColor === c ? 'border-[#38BDF8] scale-110' : 'border-white/25'
                        }`}
                        style={{ backgroundColor: c }}
                        aria-label={`Background color ${c}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* Size & Rotation */}
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>Size</span>
                    <span>{Math.round(txt.fontSize)}px</span>
                  </span>
                  <input
                    type="range"
                    min={16}
                    max={64}
                    value={txt.fontSize}
                    onChange={(e) => updateLayer(txt.id, { fontSize: Number(e.target.value) })}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                    <span>Rotate</span>
                    <span>{Math.round(txt.rotation)}°</span>
                  </span>
                  <input
                    type="range"
                    min={-180}
                    max={180}
                    value={txt.rotation}
                    onChange={(e) => updateLayer(txt.id, { rotation: Number(e.target.value) })}
                    className="w-full accent-[#38BDF8]"
                  />
                </label>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-400 text-center py-4">
              Add a text layer or tap any text on the canvas to style it.
            </p>
          )}
        </div>
      );
    }

    if (activeTool === 'stickers') {
      const catItems = STICKER_LIBRARY.filter((s) => s.category === stickerCat);
      const selStk = selectedLayer?.kind === 'sticker' ? selectedLayer : null;
      return (
        <div className="space-y-3">
          {/* Category tabs */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {STICKER_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setStickerCat(c.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  stickerCat === c.id
                    ? 'bg-[#0066FF] text-white'
                    : 'bg-slate-900 text-slate-300 hover:bg-slate-800'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          {stickerCat === 'location' && (
            <input
              type="text"
              value={customLocation}
              onChange={(e) => setCustomLocation(e.target.value)}
              placeholder="Custom location label..."
              className="w-full px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
            />
          )}

          {/* Sticker Grid */}
          <div className="grid grid-cols-3 gap-2 max-h-56 overflow-y-auto pr-1">
            {catItems.map((tpl) => {
              const animClass =
                tpl.animation && tpl.animation !== 'none'
                  ? `story-anim-${tpl.animation}`
                  : '';
              return (
                <button
                  key={tpl.stickerId}
                  type="button"
                  onClick={() => {
                    if (tpl.category === 'music' && activeTrack) {
                      addStickerLayer(tpl, 'Now Playing', activeTrack.name);
                    } else if (tpl.category === 'location' && customLocation.trim()) {
                      addStickerLayer(tpl, customLocation.trim().slice(0, 32));
                    } else {
                      addStickerLayer(tpl);
                    }
                  }}
                  className="p-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800 flex flex-col items-center justify-center gap-1 tap-bounce"
                >
                  <span className={`text-2xl leading-none ${animClass}`}>{tpl.glyph}</span>
                  {tpl.label && (
                    <span className="text-[10px] font-semibold text-slate-300 truncate max-w-full">
                      {tpl.category === 'datetime'
                        ? formatStickerDynamicValue(tpl)
                        : tpl.label}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {selStk && (
            <div className="pt-2 border-t border-slate-800 grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                  <span>Scale</span>
                  <span>{Math.round(selStk.scale * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0.5}
                  max={2.4}
                  step={0.05}
                  value={selStk.scale}
                  onChange={(e) => updateLayer(selStk.id, { scale: Number(e.target.value) })}
                  className="w-full accent-[#38BDF8]"
                />
              </label>
              <label className="block space-y-1">
                <span className="flex justify-between text-[10px] text-slate-400 tabular-nums">
                  <span>Rotate</span>
                  <span>{Math.round(selStk.rotation)}°</span>
                </span>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  value={selStk.rotation}
                  onChange={(e) => updateLayer(selStk.id, { rotation: Number(e.target.value) })}
                  className="w-full accent-[#38BDF8]"
                />
              </label>
            </div>
          )}
        </div>
      );
    }

    if (activeTool === 'music') {
      return (
        <StoryMusicPanel
          tracks={tracks}
          activeTrackId={activeTrackId}
          trimStartSec={trimStartSec}
          trimEndSec={trimEndSec}
          maxDurationSec={effectiveMaxDuration}
          uploadAudioAllowed={uploadAudioAllowed}
          importing={importingAudio}
          onImportFile={handleImportAudio}
          onSelectTrack={(tid) => {
            setActiveTrackId(tid);
            if (tid) {
              const found = tracks.find((t) => t.id === tid);
              if (found) {
                const len = Math.min(effectiveMaxDuration, Math.min(15, found.durationSec));
                setTrimStartSec(0);
                setTrimEndSec(Number(len.toFixed(1)));
                setStoryDurationSec(Math.round(len));
              }
            }
          }}
          onRemoveTrack={(tid) => {
            setTracks((prev) => {
              const target = prev.find((t) => t.id === tid);
              if (target) URL.revokeObjectURL(target.objectUrl);
              return prev.filter((t) => t.id !== tid);
            });
            if (activeTrackId === tid) setActiveTrackId(null);
          }}
          onTrimChange={(s, e) => {
            setTrimStartSec(s);
            setTrimEndSec(e);
            setStoryDurationSec(Math.max(MIN_STORY_DURATION_SEC, Math.round(e - s)));
          }}
          onToggleUploadAllowed={setUploadAudioAllowed}
          onAddMusicSticker={(track) => {
            const tpl = STICKER_LIBRARY.find((s) => s.stickerId === 'mu_card')!;
            addStickerLayer(tpl, 'Now Playing', track.name);
            onToast('Music sticker added to canvas!');
          }}
        />
      );
    }

    if (activeTool === 'layers') {
      const reversed = [...layers].reverse();
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="font-display font-bold text-sm text-white">
              Layers ({layers.length})
            </h4>
            {layers.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  pushHistory({ layers: [] });
                  setSelectedLayerId(null);
                }}
                className="text-[11px] font-semibold text-red-400 hover:underline"
              >
                Clear all
              </button>
            )}
          </div>

          {reversed.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-700 p-5 text-center text-xs text-slate-400">
              No text or sticker layers yet.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {reversed.map((layer) => {
                const isSel = layer.id === selectedLayerId;
                return (
                  <div
                    key={layer.id}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border ${
                      isSel
                        ? 'bg-[#0066FF]/15 border-[#38BDF8]'
                        : 'bg-slate-900/70 border-slate-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedLayerId(layer.id);
                        setActiveTool(layer.kind === 'text' ? 'text' : 'stickers');
                      }}
                      className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    >
                      <span className="text-base shrink-0">
                        {layer.kind === 'text' ? 'T' : layer.glyph || '✨'}
                      </span>
                      <span className="text-xs font-medium text-white truncate">
                        {layer.kind === 'text'
                          ? layer.text || 'Text layer'
                          : layer.label || layer.category}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => moveLayerOrder(layer.id, 'up')}
                      className="w-7 h-7 rounded-lg hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                      aria-label="Bring forward"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveLayerOrder(layer.id, 'down')}
                      className="w-7 h-7 rounded-lg hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                      aria-label="Send backward"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => updateLayer(layer.id, { visible: !layer.visible }, true)}
                      className="w-7 h-7 rounded-lg hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                      aria-label="Toggle visibility"
                    >
                      {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 text-slate-500" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteLayer(layer.id)}
                      className="w-7 h-7 rounded-lg hover:bg-red-950/70 text-red-400 flex items-center justify-center"
                      aria-label="Delete layer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      );
    }

    // Privacy & Blocked Users
    return (
      <div className="space-y-3.5">
        <div className="space-y-1.5">
          {([
            ['contacts', 'My contacts', 'Share with everyone on Ikirezi (except blocked)'],
            ['except', 'My contacts except...', 'Hide this story from specific people'],
            ['only', 'Only share with...', 'Share only with your chosen close friends'],
          ] as [StoryPrivacy, string, string][]).map(([val, title, desc]) => (
            <button
              key={val}
              type="button"
              onClick={() => setPrivacy(val)}
              className={`w-full text-left px-3 py-2.5 rounded-xl border flex items-start gap-2.5 transition-colors ${
                privacy === val
                  ? 'bg-[#0066FF]/15 border-[#38BDF8]'
                  : 'bg-slate-900 border-slate-800 hover:bg-slate-800'
              }`}
            >
              <span
                className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                  privacy === val ? 'border-[#38BDF8] bg-[#38BDF8]' : 'border-slate-500'
                }`}
              >
                {privacy === val && <Check className="w-2.5 h-2.5 text-slate-950 stroke-[3]" />}
              </span>
              <div className="min-w-0">
                <div className="text-xs font-bold text-white">{title}</div>
                <div className="text-[11px] text-slate-400">{desc}</div>
              </div>
            </button>
          ))}
        </div>

        {/* Search & User Checklist */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={privacySearch}
            onChange={(e) => setPrivacySearch(e.target.value)}
            placeholder="Search people or block user..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
          />
        </div>

        <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
          {filteredPrivacyUsers.map((u) => {
            const isBlocked = blockedUserIds.includes(u.id);
            const isAllowed = allowedUserIds.includes(u.id);
            const isExcluded = excludedUserIds.includes(u.id);

            return (
              <div
                key={u.id}
                className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-slate-900/70 border border-slate-800"
              >
                <UserAvatar src={u.avatar} name={u.name} size="xs" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-white truncate">{u.name}</div>
                  <div className="text-[10px] text-slate-400 truncate">
                    @{u.username}
                    {isBlocked ? ' · Blocked' : ''}
                  </div>
                </div>

                {privacy === 'only' && !isBlocked && (
                  <button
                    type="button"
                    onClick={() =>
                      setAllowedUserIds((prev) =>
                        prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${
                      isAllowed ? 'bg-[#0066FF] text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {isAllowed ? 'Added' : 'Add'}
                  </button>
                )}

                {privacy === 'except' && !isBlocked && (
                  <button
                    type="button"
                    onClick={() =>
                      setExcludedUserIds((prev) =>
                        prev.includes(u.id) ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                      )
                    }
                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold ${
                      isExcluded ? 'bg-red-600 text-white' : 'bg-slate-800 text-slate-300'
                    }`}
                  >
                    {isExcluded ? 'Hidden' : 'Hide'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleBlockUser(u.id)}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    isBlocked
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-800 text-slate-400 hover:text-red-400'
                  }`}
                  title={isBlocked ? 'Unblock user' : 'Block user'}
                  aria-label={isBlocked ? 'Unblock user' : 'Block user'}
                >
                  <ShieldBan className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {filteredPrivacyUsers.length === 0 && (
            <div className="text-center text-[11px] text-slate-400 py-3">
              No matching users found.
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#070A10] text-white flex flex-col overflow-hidden">
      {/* Hidden synchronized audio element for Story Preview */}
      {activeTrack && (
        <audio
          ref={previewAudioRef}
          src={activeTrack.objectUrl}
          preload="auto"
          className="hidden"
        />
      )}

      {/* Compact Top Bar */}
      <header className="h-14 px-3 sm:px-5 border-b border-slate-800/80 bg-[#0B101B]/95 backdrop-blur-md flex items-center justify-between gap-2 shrink-0 z-30">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={requestClose}
            className="min-h-[40px] min-w-[40px] rounded-full hover:bg-slate-800 flex items-center justify-center text-slate-200 tap-bounce"
            aria-label="Close studio"
          >
            <X className="w-5 h-5" />
          </button>
          <span className="font-display font-bold text-sm sm:text-base whitespace-nowrap truncate">
            {previewMode ? 'Story Preview' : 'Story Studio'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {!previewMode && (
            <>
              <button
                type="button"
                onClick={handleUndo}
                disabled={past.length === 0}
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-slate-800 disabled:opacity-35 flex items-center justify-center tap-bounce"
                aria-label="Undo"
              >
                <Undo2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={future.length === 0}
                className="min-h-[40px] min-w-[40px] rounded-full hover:bg-slate-800 disabled:opacity-35 flex items-center justify-center tap-bounce"
                aria-label="Redo"
              >
                <Redo2 className="w-4 h-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setSelectedLayerId(null);
              setPreviewMode((p) => !p);
            }}
            className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap tap-bounce ${
              previewMode
                ? 'bg-slate-700 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-100'
            }`}
          >
            {previewMode ? (
              <>
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Back to Edit</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Preview</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={publishing}
            onClick={handleSendStory}
            className="min-h-[40px] px-4 rounded-xl bg-[#0066FF] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap tap-bounce"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{publishing ? 'Sending...' : 'SEND'}</span>
          </button>
        </div>
      </header>

      {/* Main Studio Workspace: Desktop 2-column / Mobile Canvas + Bottom Sheet */}
      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden relative">
        {/* Desktop Left Tool Sidebar */}
        {!previewMode && (
          <aside className="hidden lg:flex w-[372px] border-r border-slate-800/80 bg-[#0B101B] flex-col shrink-0">
            <div className="grid grid-cols-6 border-b border-slate-800/80 shrink-0">
              {tools.map((t) => {
                const Icon = t.icon;
                const active = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTool(t.id)}
                    className={`py-3 flex flex-col items-center gap-1 text-[10px] font-semibold transition-colors ${
                      active
                        ? 'text-[#38BDF8] bg-[#0066FF]/12 border-b-2 border-[#38BDF8]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex-1 overflow-y-auto p-4">{renderToolBody()}</div>
            <div className="px-4 py-3 border-t border-slate-800/80 text-[11px] text-slate-400 flex items-center justify-between gap-2 shrink-0">
              <span className="truncate">Audience: {privacyLabel}</span>
              <span className="tabular-nums shrink-0">{Math.round(effectiveDuration)}s · 24h</span>
            </div>
          </aside>
        )}

        {/* Center 9:16 Live Canvas Stage */}
        <div className="flex-1 flex items-center justify-center p-2 sm:p-5 bg-[#070A10] min-h-0 relative overflow-hidden">
          <div
            ref={canvasBoxRef}
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onPointerCancel={onCanvasPointerUp}
            onTouchStart={onCanvasTouchStart}
            onTouchMove={onCanvasTouchMove}
            onTouchEnd={onCanvasTouchEnd}
            onWheel={onCanvasWheel}
            className="relative aspect-[9/16] h-full max-h-[82vh] lg:max-h-[86vh] max-w-full rounded-2xl sm:rounded-3xl overflow-hidden shadow-2xl border border-white/10 select-none touch-none"
            style={{ background: activeBgPreset.css }}
          >
            {/* Media Layer */}
            {mediaSrc && mediaType === 'image' && (
              <>
                {bgId === 'blur' && (
                  <img
                    src={mediaSrc}
                    alt=""
                    aria-hidden="true"
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 brightness-75 pointer-events-none"
                  />
                )}
                <img
                  ref={imgRef}
                  src={mediaSrc}
                  alt="Story canvas"
                  draggable={false}
                  className={`absolute inset-0 w-full h-full pointer-events-none ${
                    bgId === 'blur' ? 'object-contain' : 'object-cover'
                  }`}
                  style={{
                    transform: `translate(${mediaOffsetX * 100}%, ${mediaOffsetY * 100}%) scale(${mediaScale})`,
                  }}
                />
              </>
            )}

            {mediaSrc && mediaType === 'video' && (
              <>
                {bgId === 'blur' && (
                  <video
                    src={mediaSrc}
                    muted
                    playsInline
                    className="absolute inset-0 w-full h-full object-cover blur-2xl scale-110 brightness-75 pointer-events-none"
                  />
                )}
                <video
                  ref={videoRef}
                  src={mediaSrc}
                  playsInline
                  loop
                  muted={!previewMode || previewMuted || Boolean(activeTrack)}
                  autoPlay
                  className={`absolute inset-0 w-full h-full pointer-events-none ${
                    bgId === 'blur' ? 'object-contain' : 'object-cover'
                  }`}
                  style={{
                    transform: `translate(${mediaOffsetX * 100}%, ${mediaOffsetY * 100}%) scale(${mediaScale})`,
                  }}
                />
              </>
            )}

            {/* Empty Canvas Quick Import CTA */}
            {!mediaSrc && layers.length === 0 && !previewMode && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3 z-10">
                <div className="w-14 h-14 rounded-2xl bg-white/15 backdrop-blur flex items-center justify-center">
                  <Sparkles className="w-7 h-7 text-white" />
                </div>
                <h3 className="font-display font-bold text-lg text-white">
                  Create your story
                </h3>
                <p className="text-xs text-white/80 max-w-[210px]">
                  Import a photo or video, trim music from your phone, add text and stickers.
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <label className="min-h-[42px] px-4 rounded-xl bg-white text-slate-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer tap-bounce">
                    <ImagePlus className="w-4 h-4" />
                    <span>Gallery</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime,image/*,video/*"
                      onChange={handleMediaFile}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={openLiveCamera}
                    className="min-h-[42px] px-4 rounded-xl bg-white/20 backdrop-blur text-white text-xs font-bold flex items-center gap-1.5 tap-bounce"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Camera</span>
                  </button>
                </div>
              </div>
            )}

            {/* Snap-to-center guides */}
            {showCenterX && (
              <div className="absolute inset-y-0 left-1/2 w-[1px] bg-sky-300/80 z-30 pointer-events-none" />
            )}
            {showCenterY && (
              <div className="absolute inset-x-0 top-1/2 h-[1px] bg-sky-300/80 z-30 pointer-events-none" />
            )}

            {/* Preview Mode Overlay (Progress bar, Music title, Duration, Mute) */}
            {previewMode && (
              <div className="absolute top-0 inset-x-0 z-40 p-3 bg-gradient-to-b from-black/75 to-transparent pointer-events-none space-y-2">
                <div className="h-1 w-full bg-white/30 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-white rounded-full"
                    style={{ width: `${previewProgress}%` }}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 text-white">
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      {activeTrack ? `♪ ${activeTrack.name}` : 'Preview Mode'}
                    </div>
                    <div className="text-[10px] text-white/80 tabular-nums">
                      {Math.round(effectiveDuration)}s · {privacyLabel}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewMuted((m) => !m)}
                    className="pointer-events-auto w-9 h-9 rounded-full bg-black/50 flex items-center justify-center"
                    aria-label={previewMuted ? 'Unmute preview' : 'Mute preview'}
                  >
                    {previewMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {/* Draggable Text & Sticker Layers */}
            {layers.map((layer) => {
              if (!layer.visible) return null;
              const isSelected = !previewMode && layer.id === selectedLayerId;

              if (layer.kind === 'text') {
                const fontDef = STORY_FONTS.find((f) => f.id === layer.fontId) || STORY_FONTS[0];
                const bgStyleVal =
                  layer.bgMode === 'none'
                    ? 'transparent'
                    : layer.bgMode === 'translucent'
                      ? `${layer.bgColor}9E`
                      : layer.bgColor;
                const radiusClass = layer.bgMode === 'pill' ? 'rounded-full' : 'rounded-xl';

                return (
                  <div
                    key={layer.id}
                    onPointerDown={(e) => onLayerPointerDown(layer, e)}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!previewMode) {
                        setSelectedLayerId(layer.id);
                        setActiveTool('text');
                        setMobileSheetOpen(true);
                      }
                    }}
                    className={`absolute cursor-move z-20 ${
                      isSelected ? 'ring-2 ring-[#38BDF8] ring-offset-2 ring-offset-transparent rounded-xl' : ''
                    }`}
                    style={{
                      left: `${layer.x * 100}%`,
                      top: `${layer.y * 100}%`,
                      maxWidth: '86%',
                      transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale})`,
                    }}
                  >
                    <div
                      className={`px-3 py-1.5 whitespace-pre-wrap break-words leading-snug ${radiusClass}`}
                      style={{
                        fontFamily: fontDef.cssFamily,
                        fontWeight: layer.bold ? 800 : fontDef.defaultWeight,
                        fontStyle: layer.italic ? 'italic' : 'normal',
                        fontSize: `${Math.max(12, layer.fontSize * 0.78)}px`,
                        color: layer.color,
                        backgroundColor: bgStyleVal,
                        textAlign: layer.align,
                        textShadow: layer.shadow ? '0 2px 10px rgba(0,0,0,0.62)' : 'none',
                      }}
                    >
                      {layer.text || ' '}
                    </div>
                  </div>
                );
              }

              // Sticker Layer
              const animClass =
                layer.animation && layer.animation !== 'none'
                  ? `story-anim-${layer.animation}`
                  : '';

              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => onLayerPointerDown(layer, e)}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!previewMode) {
                      setSelectedLayerId(layer.id);
                      setActiveTool('stickers');
                      setMobileSheetOpen(true);
                    }
                  }}
                  className={`absolute cursor-move z-20 ${
                    isSelected ? 'ring-2 ring-[#38BDF8] rounded-2xl p-1' : ''
                  }`}
                  style={{
                    left: `${layer.x * 100}%`,
                    top: `${layer.y * 100}%`,
                    transform: `translate(-50%, -50%) rotate(${layer.rotation}deg) scale(${layer.scale})`,
                  }}
                >
                  <div className={animClass}>
                    {layer.category === 'emoji' ? (
                      <span className="text-5xl leading-none select-none drop-shadow">
                        {layer.glyph}
                      </span>
                    ) : layer.category === 'location' ? (
                      <div className="px-3 py-1.5 rounded-xl bg-white/95 shadow-lg flex items-center gap-1.5 whitespace-nowrap">
                        <span>📍</span>
                        <span
                          className="text-xs font-extrabold uppercase tracking-tight"
                          style={{ color: layer.accent || '#0066FF' }}
                        >
                          {layer.label || 'Lycée de Ruhango'}
                        </span>
                      </div>
                    ) : layer.category === 'music' ? (
                      <div className="px-2.5 py-2 rounded-2xl bg-slate-900/90 border border-white/20 shadow-xl flex items-center gap-2.5 min-w-[180px]">
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center text-lg shrink-0"
                          style={{ backgroundColor: layer.accent || '#0066FF' }}
                        >
                          {layer.glyph || '🎵'}
                        </div>
                        <div className="min-w-0 flex-1 text-left">
                          <div className="text-[11px] font-bold text-white truncate max-w-[115px]">
                            {activeTrack?.name || layer.sublabel || 'Story Sound'}
                          </div>
                          <div className="text-[9px] text-white/70 truncate">{layer.label}</div>
                        </div>
                        <div className="flex items-end gap-[2px] h-4 shrink-0">
                          <span className="w-[3px] h-full rounded-full bg-sky-400 eq-bar" />
                          <span className="w-[3px] h-full rounded-full bg-sky-400 eq-bar eq-bar-2" />
                          <span className="w-[3px] h-full rounded-full bg-sky-400 eq-bar eq-bar-3" />
                        </div>
                      </div>
                    ) : layer.category === 'datetime' ? (
                      <div className="px-3 py-1.5 rounded-xl bg-slate-900/85 text-white font-mono text-xs font-bold shadow-lg whitespace-nowrap">
                        {formatStickerDynamicValue(layer)}
                      </div>
                    ) : (
                      <div
                        className="px-3 py-1.5 rounded-2xl border-2 border-white/70 shadow-lg flex items-center gap-1.5 whitespace-nowrap"
                        style={{ backgroundColor: layer.accent || '#0066FF' }}
                      >
                        <span className="text-lg leading-none">{layer.glyph}</span>
                        {layer.label && (
                          <span className="text-[11px] font-extrabold text-white uppercase tracking-tight">
                            {layer.label}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Selected Layer Quick Action Bar */}
            {selectedLayer && !previewMode && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 z-40 px-2 py-1.5 rounded-xl bg-black/80 backdrop-blur border border-white/15 flex items-center gap-1"
              >
                <button
                  type="button"
                  onClick={() => duplicateLayer(selectedLayer.id)}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 text-white flex items-center justify-center"
                  title="Duplicate"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveLayerOrder(selectedLayer.id, 'up')}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 text-white flex items-center justify-center"
                  title="Bring forward"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => moveLayerOrder(selectedLayer.id, 'down')}
                  className="w-8 h-8 rounded-lg hover:bg-white/15 text-white flex items-center justify-center"
                  title="Send backward"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => deleteLayer(selectedLayer.id)}
                  className="w-8 h-8 rounded-lg hover:bg-red-500/30 text-red-400 flex items-center justify-center"
                  title="Delete"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Preview Bottom Caption Scrim */}
            {previewMode && caption && (
              <div className="absolute bottom-0 inset-x-0 px-4 py-5 bg-gradient-to-t from-black/85 via-black/40 to-transparent z-30 pointer-events-none">
                <p className="text-white text-sm font-medium leading-snug">{caption}</p>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Bottom Sheet Drawer */}
        {!previewMode && mobileSheetOpen && (
          <div className="lg:hidden bg-[#0B101B]/95 backdrop-blur-md border-t border-slate-800 rounded-t-3xl max-h-[42vh] flex flex-col shrink-0 z-30">
            <div className="flex items-center justify-between px-4 pt-2 pb-1 shrink-0">
              <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto" />
              <button
                type="button"
                onClick={() => setMobileSheetOpen(false)}
                className="text-[11px] font-semibold text-slate-400"
              >
                Hide
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 pb-3">{renderToolBody()}</div>
          </div>
        )}
      </div>

      {/* Mobile Bottom Tool Dock */}
      {!previewMode && (
        <nav className="lg:hidden h-16 border-t border-slate-800 bg-[#0B101B] grid grid-cols-6 shrink-0 z-30">
          {tools.map((t) => {
            const Icon = t.icon;
            const active = activeTool === t.id && mobileSheetOpen;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  if (activeTool === t.id) setMobileSheetOpen((v) => !v);
                  else {
                    setActiveTool(t.id);
                    setMobileSheetOpen(true);
                  }
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold ${
                  active ? 'text-[#38BDF8]' : 'text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </nav>
      )}

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div className="fixed inset-0 z-50 bg-black flex flex-col items-center justify-center p-4">
          <video
            ref={cameraVideoRef}
            playsInline
            muted
            autoPlay
            className="w-full max-w-sm aspect-[9/16] rounded-3xl object-cover bg-slate-900"
          />
          <div className="flex items-center gap-6 mt-5">
            <button
              type="button"
              onClick={stopCamera}
              className="px-4 py-2.5 rounded-xl bg-slate-800 text-white text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={captureCameraPhoto}
              className="w-16 h-16 rounded-full bg-white border-4 border-[#0066FF] tap-bounce"
              aria-label="Capture photo"
            />
          </div>
        </div>
      )}

      {/* Publish Progress Overlay */}
      {publishing && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-xs bg-[#111622] border border-slate-700 rounded-3xl p-6 text-center space-y-3 modal-pop">
            <h4 className="font-display font-bold text-base text-white">Publishing Story</h4>
            <p className="text-xs text-slate-300">{publishStatus || 'Preparing...'}</p>
            <div className="h-2 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0066FF] transition-all duration-200"
                style={{ width: `${publishPct}%` }}
              />
            </div>
            <div className="text-xs font-semibold text-sky-400 tabular-nums">{publishPct}%</div>
          </div>
        </div>
      )}

      {/* Inline Discard Confirmation */}
      {confirmDiscard && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
          <div className="w-full max-w-xs bg-[#111622] border border-slate-700 rounded-3xl p-5 text-center space-y-3 modal-pop">
            <h4 className="font-display font-bold text-base text-white">Leave Story Studio?</h4>
            <p className="text-xs text-slate-400">
              Your text and background draft will stay saved for next time.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmDiscard(false)}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 text-xs font-semibold text-white"
              >
                Keep Editing
              </button>
              <button
                type="button"
                onClick={resetAndClose}
                className="flex-1 py-2.5 rounded-xl bg-red-600 text-xs font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
