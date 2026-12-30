import { FolderOpen, Library, ListMusic, Music2, Play, Plus, Save, X } from 'lucide-react';
import { CSSProperties, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MusicSource, Track, UserPlaylist } from '../types';
import { PlatformIcon } from './BrandIcons';

export interface MiniLibraryPopoverProps {
  open: boolean;
  playlists: UserPlaylist[];
  currentQueue: Track[];
  accentHex: string;
  anchorRef?: RefObject<HTMLElement | null>;
  onPlayPlaylist: (playlist: UserPlaylist) => void;
  onSaveQueue: (name: string) => void;
  onCreatePlaylist: (name: string) => void;
  onOpenFullLibrary: (tab?: 'playlists' | 'accounts') => void;
  onClose: () => void;
}

const VIEWPORT_PAD = 12;
const ANCHOR_GAP = 8;
const MENU_W = 288;
const DEFAULT_MENU_H = 380;

function playlistSourceToIcon(source: UserPlaylist['source']): MusicSource {
  if (source === 'youtube' || source === 'spotify' || source === 'deezer') return source;
  if (source === 'file') return 'local';
  return 'all';
}

export function MiniLibraryPopover({
  open,
  playlists,
  currentQueue,
  accentHex,
  anchorRef,
  onPlayPlaylist,
  onSaveQueue,
  onCreatePlaylist,
  onOpenFullLibrary,
  onClose,
}: MiniLibraryPopoverProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [posStyle, setPosStyle] = useState<CSSProperties | null>(null);
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');

  useLayoutEffect(() => {
    if (!open) {
      setPosStyle(null);
      setCreating(false);
      setDraftName('');
      return;
    }

    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = menuRef.current?.offsetWidth || MENU_W;
      const menuH = menuRef.current?.offsetHeight || DEFAULT_MENU_H;

      if (!rect) {
        setPosStyle({ right: VIEWPORT_PAD, top: 56 });
        return;
      }

      const preferredLeft = rect.right - menuW;
      const left = Math.max(VIEWPORT_PAD, Math.min(preferredLeft, vw - menuW - VIEWPORT_PAD));
      const spaceBelow = vh - rect.bottom - ANCHOR_GAP - VIEWPORT_PAD;
      const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_PAD;

      if (spaceBelow >= Math.min(menuH, 240) || spaceBelow >= spaceAbove) {
        setPosStyle({
          left,
          top: Math.max(VIEWPORT_PAD, rect.bottom + ANCHOR_GAP),
          maxHeight: Math.max(180, Math.min(420, spaceBelow)),
        });
      } else {
        setPosStyle({
          left,
          bottom: Math.max(VIEWPORT_PAD, vh - rect.top + ANCHOR_GAP),
          maxHeight: Math.max(180, Math.min(420, spaceAbove)),
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, anchorRef, creating, playlists.length]);

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, anchorRef, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = draftName.trim();
    if (!name) return;
    onCreatePlaylist(name);
    setDraftName('');
    setCreating(false);
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Library playlists"
      style={{
        ...(posStyle ?? { right: VIEWPORT_PAD, top: 56, visibility: 'hidden' }),
        background: 'rgba(10, 13, 22, 0.42)',
        backdropFilter: 'blur(26px) saturate(165%)',
        WebkitBackdropFilter: 'blur(26px) saturate(165%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.18), 0 18px 48px rgba(0,0,0,0.48)',
      }}
      className="fixed z-50 w-72 rounded-2xl border border-white/15 flex flex-col overflow-hidden text-white"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Library className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
          <span className="text-xs font-semibold tracking-tight text-white/95">Library</span>
          <span className="text-[10px] font-mono-num text-white/50">{playlists.length}</span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            title="New playlist"
            aria-label="New playlist"
            className="h-6 w-6 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 transition"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close library menu"
            aria-label="Close library menu"
            className="h-6 w-6 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/12 transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Inline new playlist form */}
      {creating && (
        <form
          onSubmit={handleCreateSubmit}
          className="px-2.5 py-2 border-b border-white/10 flex items-center gap-1.5 shrink-0 bg-white/[0.04]"
        >
          <input
            type="text"
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            placeholder="Playlist name…"
            aria-label="New playlist name"
            className="flex-1 min-w-0 rounded-lg bg-white/[0.08] border border-white/15 focus:border-white/30 px-2.5 py-1 text-xs text-white placeholder:text-white/45 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!draftName.trim()}
            style={{ backgroundColor: accentHex, color: '#061018' }}
            className="rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 transition"
          >
            Add
          </button>
        </form>
      )}

      {/* Playlist list */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5 min-h-[72px]">
        {playlists.length === 0 ? (
          <div className="px-3 py-5 text-center space-y-2">
            <ListMusic className="h-5 w-5 mx-auto text-white/35" />
            <p className="text-[11px] text-white/55">No playlists yet</p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullLibrary('accounts');
              }}
              className="rounded-full border border-white/15 bg-white/[0.08] hover:bg-white/15 px-3 py-1 text-[11px] font-medium text-white/85 transition"
            >
              Import or connect account
            </button>
          </div>
        ) : (
          playlists.map((pl) => {
            const thumb = pl.tracks.find((t) => t.coverUrl)?.coverUrl;
            return (
              <button
                key={pl.id}
                type="button"
                role="menuitem"
                disabled={pl.tracks.length === 0}
                onClick={() => {
                  onPlayPlaylist(pl);
                  onClose();
                }}
                className="group w-full flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-left hover:bg-white/10 transition disabled:opacity-45"
              >
                <div className="relative h-9 w-9 rounded-lg overflow-hidden shrink-0 bg-white/[0.08] border border-white/10 flex items-center justify-center">
                  {thumb ? (
                    <img src={thumb} alt={pl.name} className="h-full w-full object-cover" />
                  ) : pl.source === 'custom' ? (
                    <Music2 className="h-4 w-4 text-white/50" />
                  ) : (
                    <PlatformIcon source={playlistSourceToIcon(pl.source)} className="h-4 w-4" />
                  )}
                  <span className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 flex items-center justify-center transition">
                    <Play className="h-3.5 w-3.5 text-white fill-current ml-0.5" />
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-white/95 truncate">{pl.name}</div>
                  <div className="text-[10px] text-white/55 capitalize truncate">
                    {pl.source} · <span className="font-mono-num">{pl.tracks.length}</span>{' '}
                    {pl.tracks.length === 1 ? 'song' : 'songs'}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Footer actions */}
      <div className="border-t border-white/10 p-1.5 flex items-center gap-1 shrink-0 bg-black/15">
        {currentQueue.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const name = `Queue (${new Date().toLocaleDateString()})`;
              onSaveQueue(name);
            }}
            className="flex-1 flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/85 hover:text-white hover:bg-white/10 transition"
          >
            <Save className="h-3 w-3 shrink-0" style={{ color: accentHex }} />
            <span className="truncate">Save queue</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenFullLibrary('playlists');
          }}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-white/80 hover:text-white hover:bg-white/10 transition"
        >
          <FolderOpen className="h-3 w-3 shrink-0" />
          <span className="truncate">Manage all</span>
        </button>
      </div>
    </div>,
    document.body,
  );
}
