import { Check, Search } from 'lucide-react';
import { CSSProperties, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MusicSource } from '../types';
import { PlatformIcon } from './BrandIcons';

export interface SourcePopoverProps {
  open: boolean;
  activeSource: MusicSource;
  accentHex: string;
  anchorRef?: RefObject<HTMLElement | null>;
  onSelectSource: (source: MusicSource) => void;
  onOpenSearch: () => void;
  onClose: () => void;
  className?: string;
}

interface SourceOption {
  id: MusicSource;
  label: string;
  dotHex: string | 'accent';
}

const SOURCE_OPTIONS: SourceOption[] = [
  { id: 'all', label: 'Automatic', dotHex: 'accent' },
  { id: 'youtube', label: 'YouTube Music', dotHex: '#ff3b30' },
  { id: 'spotify', label: 'Spotify', dotHex: '#1db954' },
  { id: 'apple', label: 'Apple Music', dotHex: '#fa243c' },
  { id: 'soundcloud', label: 'SoundCloud', dotHex: '#ff6b00' },
  { id: 'amazon', label: 'Amazon Music', dotHex: '#00a8e1' },
  { id: 'deezer', label: 'Deezer', dotHex: '#a855f7' },
  { id: 'local', label: 'Local Files', dotHex: '#94a3b8' },
];

const VIEWPORT_PAD = 12;
const ANCHOR_GAP = 10;
const DEFAULT_MENU_W = 224;
const DEFAULT_MENU_H = 348;

export function SourcePopover({
  open,
  activeSource,
  accentHex,
  anchorRef,
  onSelectSource,
  onOpenSearch,
  onClose,
  className = '',
}: SourcePopoverProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [posStyle, setPosStyle] = useState<CSSProperties | null>(null);

  useLayoutEffect(() => {
    if (!open) {
      setPosStyle(null);
      return;
    }

    const updatePosition = () => {
      const rect = anchorRef?.current?.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const menuW = menuRef.current?.offsetWidth || DEFAULT_MENU_W;
      const menuH = menuRef.current?.offsetHeight || DEFAULT_MENU_H;

      if (!rect) {
        setPosStyle({ left: VIEWPORT_PAD, bottom: 84 });
        return;
      }

      const left = Math.max(
        VIEWPORT_PAD,
        Math.min(rect.left, vw - menuW - VIEWPORT_PAD),
      );

      const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_PAD;
      const spaceBelow = vh - rect.bottom - ANCHOR_GAP - VIEWPORT_PAD;

      if (spaceAbove >= menuH || spaceAbove >= spaceBelow) {
        setPosStyle({
          left,
          bottom: Math.max(VIEWPORT_PAD, vh - rect.top + ANCHOR_GAP),
          maxHeight: Math.max(160, spaceAbove),
        });
      } else {
        setPosStyle({
          left,
          top: Math.max(VIEWPORT_PAD, rect.bottom + ANCHOR_GAP),
          maxHeight: Math.max(160, spaceBelow),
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
  }, [open, anchorRef]);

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

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label="Select music source"
      style={posStyle ?? { left: VIEWPORT_PAD, bottom: 84, visibility: 'hidden' }}
      className={`fixed z-50 w-56 command-surface rounded-2xl overflow-y-auto ${className}`}
    >
      <div className="p-1.5">
        <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/45">
          Music Source
        </div>

        <div className="flex flex-col gap-0.5">
          {SOURCE_OPTIONS.map((item) => {
            const active =
              activeSource === item.id ||
              (item.id === 'local' && activeSource === 'library');

            return (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelectSource(item.id);
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-1.5 rounded-xl text-xs transition text-left ${
                  active
                    ? 'bg-white/14 text-white font-semibold'
                    : 'text-white/80 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <PlatformIcon source={item.id} className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {active && (
                  <Check
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: accentHex }}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="mt-1.5 pt-1.5 border-t border-white/10">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onOpenSearch();
            }}
            className="glass-btn w-full flex items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-white/90 hover:text-white"
          >
            <Search className="h-3.5 w-3.5 shrink-0" style={{ color: accentHex }} />
            <span>Search all music…</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
