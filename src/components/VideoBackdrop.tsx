import { Bookmark, Film, RotateCcw, Search, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { VideoWallpaperItem } from '../types';

interface VideoBackdropProps {
  video: VideoWallpaperItem | null;
  enabled: boolean;
  isPlaying: boolean;
  pauseOnAudioPause: boolean;
  dim: number;
  blurPx: number;
  onVideoElement?: (el: HTMLVideoElement | null) => void;
}

export function VideoBackdrop({
  video,
  enabled,
  isPlaying,
  pauseOnAudioPause,
  dim,
  blurPx,
  onVideoElement,
}: VideoBackdropProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [video?.videoUrl]);

  useEffect(() => {
    if (!enabled || !video || !video.videoUrl || failed) {
      onVideoElement?.(null);
      return;
    }
    onVideoElement?.(videoRef.current);
    return () => onVideoElement?.(null);
  }, [enabled, video, failed, loaded, onVideoElement]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !enabled || !video || failed) return;
    if (pauseOnAudioPause && !isPlaying) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  }, [enabled, video, isPlaying, pauseOnAudioPause, failed]);

  if (!enabled || !video || !video.videoUrl || failed) return null;

  const resting = pauseOnAudioPause && !isPlaying;
  const visible = loaded && !resting;

  return (
    <div
      style={{ opacity: visible ? 1 : 0 }}
      className="pointer-events-none fixed inset-0 z-[1] overflow-hidden transition-opacity duration-700"
    >
      <video
        key={video.videoUrl}
        ref={videoRef}
        src={video.videoUrl}
        poster={video.posterUrl}
        autoPlay={!resting}
        loop
        muted
        playsInline
        onCanPlay={() => setLoaded(true)}
        onError={() => setFailed(true)}
        style={{
          filter: blurPx > 0 ? `blur(${blurPx}px) saturate(1.12)` : 'saturate(1.08)',
        }}
        className="h-full w-full object-cover scale-[1.03]"
      />
      <div
        style={{
          background: `radial-gradient(circle at 50% 44%, rgba(6,8,14,${Math.max(0.1, dim * 0.65).toFixed(2)}) 0%, rgba(5,7,12,${Math.min(0.92, dim + 0.25).toFixed(2)}) 100%)`,
        }}
        className="absolute inset-0 transition-all duration-500"
      />
    </div>
  );
}

interface VideoSwitcherModalProps {
  open: boolean;
  videos: VideoWallpaperItem[];
  savedVideos: VideoWallpaperItem[];
  activeVideo: VideoWallpaperItem | null;
  videoEnabled: boolean;
  accentHex: string;
  loading: boolean;
  onSelectVideo: (video: VideoWallpaperItem) => void;
  onToggleSaveVideo: (video: VideoWallpaperItem) => void;
  onRemoveSavedVideo: (id: string) => void;
  onSearchArtistVideos: (query: string) => void;
  onUploadLocalVideo: (file: File) => void;
  onReturnAutoMatch: () => void;
  onToggleVideoEnabled: () => void;
  onClose: () => void;
}

export function VideoSwitcherModal({
  open,
  videos,
  savedVideos,
  activeVideo,
  videoEnabled,
  accentHex,
  loading,
  onSelectVideo,
  onToggleSaveVideo,
  onRemoveSavedVideo,
  onSearchArtistVideos,
  onUploadLocalVideo,
  onReturnAutoMatch,
  onToggleVideoEnabled,
  onClose,
}: VideoSwitcherModalProps) {
  const [query, setQuery] = useState('');
  const fileRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  const isSaved = (id: string) => savedVideos.some((v) => v.id === id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Live video wallpaper switcher and history"
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="command-surface rounded-2xl w-full max-w-[680px] max-h-[84vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/12">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4" style={{ color: accentHex }} />
            <div>
              <h2 className="text-sm font-bold text-white">Live Video Wallpaper & History</h2>
              <p className="text-[11px] text-white/60">
                Switch matching music videos, search any artist, or upload local MP4/WebM
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video switcher"
            className="glass-btn h-8 w-8 rounded-full flex items-center justify-center text-white/80"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim().length >= 2) onSearchArtistVideos(query.trim());
          }}
          className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-white/10"
        >
          <div className="flex-1 min-w-[200px] flex items-center gap-2 rounded-full bg-white/8 border border-white/14 px-3.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-white/55" />
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search music video by artist or song…"
              aria-label="Search music video by artist or song"
              className="flex-1 bg-transparent text-xs text-white placeholder:text-white/45 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            style={{ backgroundColor: accentHex, color: '#06131c' }}
            className="rounded-full px-4 py-1.5 text-xs font-bold shadow"
          >
            Find Videos
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="glass-btn rounded-full px-3.5 py-1.5 text-xs text-white flex items-center gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" /> Local Video
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                onUploadLocalVideo(f);
                onClose();
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={onToggleVideoEnabled}
            className={`glass-btn rounded-full px-3 py-1.5 text-xs font-semibold ${
              videoEnabled ? 'text-rose-300 border-rose-400/35' : 'text-emerald-300 border-emerald-400/35'
            }`}
          >
            {videoEnabled ? 'Turn Off' : 'Turn On'}
          </button>
        </form>

        {activeVideo?.source === 'local' && (
          <div className="mx-5 mt-3 rounded-2xl border border-white/14 bg-white/[0.06] px-3.5 py-2 flex items-center justify-between gap-2 text-xs">
            <span className="truncate text-white">Local video active: <strong>{activeVideo.title}</strong></span>
            <button
              type="button"
              onClick={onReturnAutoMatch}
              className="glass-btn rounded-full px-2.5 py-1 text-[11px] text-white/85 flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="h-3 w-3" /> Auto-Match
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-5">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2.5">
              {loading ? 'Loading music videos…' : `Matching Music Videos (${videos.length})`}
            </div>
            {videos.length === 0 && !loading ? (
              <div className="text-xs text-white/50 py-4 text-center">
                Type an artist name above or upload a local MP4/WebM video.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {videos.map((v) => {
                  const active = v.id === activeVideo?.id;
                  const saved = isSaved(v.id);
                  return (
                    <div
                      key={v.id}
                      style={active ? { borderColor: accentHex } : undefined}
                      className="rounded-2xl border border-white/14 bg-white/[0.04] overflow-hidden group"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectVideo(v)}
                        className="relative block w-full aspect-video overflow-hidden bg-black/50"
                      >
                        {v.posterUrl ? (
                          <img
                            src={v.posterUrl}
                            alt={v.title}
                            className="h-full w-full object-cover group-hover:scale-105 transition"
                          />
                        ) : (
                          <div className="h-full w-full flex items-center justify-center text-white/40">
                            <Film className="h-6 w-6" />
                          </div>
                        )}
                        {active && (
                          <span
                            style={{ backgroundColor: accentHex, color: '#06131c' }}
                            className="absolute top-2 left-2 rounded-full px-2 py-0.5 text-[10px] font-bold"
                          >
                            Live
                          </span>
                        )}
                      </button>
                      <div className="p-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{v.title}</div>
                          <div className="text-[10px] text-white/55 truncate">{v.artist}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onToggleSaveVideo(v)}
                          aria-label={saved ? 'Remove from saved videos' : 'Save video'}
                          className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 transition ${
                            saved ? 'text-amber-400 bg-amber-400/15' : 'text-white/55 hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <Bookmark className={`h-3.5 w-3.5 ${saved ? 'fill-current' : ''}`} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {savedVideos.length > 0 && (
            <div className="pt-3 border-t border-white/10">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-2.5">
                Saved Video History ({savedVideos.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {savedVideos.map((v) => (
                  <div
                    key={v.id}
                    style={v.id === activeVideo?.id ? { borderColor: accentHex } : undefined}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.04] p-2 hover:bg-white/8 transition"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectVideo(v)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                    >
                      {v.posterUrl ? (
                        <img src={v.posterUrl} alt={v.title} className="h-9 w-12 rounded-md object-cover shrink-0" />
                      ) : (
                        <Film className="h-5 w-5 text-white/50 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">{v.title}</div>
                        <div className="text-[10px] text-white/55 truncate">{v.artist}</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSavedVideo(v.id)}
                      aria-label={`Remove ${v.title} from saved history`}
                      title="Remove from saved history"
                      className="h-7 w-7 rounded-full flex items-center justify-center text-white/50 hover:text-rose-300 hover:bg-rose-500/15 shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
