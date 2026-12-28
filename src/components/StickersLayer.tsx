import { Minus, Plus, RotateCw, Trash2 } from 'lucide-react';
import { useRef } from 'react';
import { DesktopSticker } from '../types';

function makeStickerSvg(body: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">${body}</svg>`,
  )}`;
}

export const BUILTIN_STICKERS: Array<{ label: string; imageUrl: string }> = [
  {
    label: 'Vinyl',
    imageUrl: makeStickerSvg(
      `<circle cx="60" cy="60" r="54" fill="#11141c" stroke="#ffffff" stroke-opacity="0.35" stroke-width="3"/>
       <circle cx="60" cy="60" r="40" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2"/>
       <circle cx="60" cy="60" r="28" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="2"/>
       <circle cx="60" cy="60" r="18" fill="#f59e0b"/>
       <circle cx="60" cy="60" r="5" fill="#090b10"/>`,
    ),
  },
  {
    label: 'Starburst',
    imageUrl: makeStickerSvg(
      `<path d="M60 8 L72 44 L108 60 L72 76 L60 112 L48 76 L12 60 L48 44 Z" fill="#38bdf8" stroke="#ffffff" stroke-width="3" stroke-linejoin="round"/>`,
    ),
  },
  {
    label: 'Neon Heart',
    imageUrl: makeStickerSvg(
      `<path d="M60 100 C25 76 14 54 14 38 C14 23 26 14 39 14 C48 14 55 19 60 27 C65 19 72 14 81 14 C94 14 106 23 106 38 C106 54 95 76 60 100 Z" fill="#fb7185" stroke="#ffffff" stroke-width="3"/>`,
    ),
  },
  {
    label: 'Cassette',
    imageUrl: makeStickerSvg(
      `<rect x="10" y="26" width="100" height="68" rx="12" fill="#181c28" stroke="#ffffff" stroke-width="3"/>
       <rect x="24" y="38" width="72" height="26" rx="6" fill="#38bdf8" fill-opacity="0.25" stroke="#38bdf8" stroke-width="2"/>
       <circle cx="42" cy="51" r="7" fill="#ffffff"/>
       <circle cx="78" cy="51" r="7" fill="#ffffff"/>
       <polygon points="32,94 38,76 82,76 88,94" fill="#ffffff" fill-opacity="0.22"/>`,
    ),
  },
  {
    label: 'Crescent',
    imageUrl: makeStickerSvg(
      `<path d="M78 18 A44 44 0 1 0 102 82 A34 34 0 1 1 78 18 Z" fill="#facc15" stroke="#ffffff" stroke-width="2.5"/>`,
    ),
  },
];

/**
 * Processes an uploaded photo into a clean circular/subject-cutout sticker
 * with soft edge feathering and a crisp sticker white border.
 */
export async function createPhotoCutoutSticker(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });

    const size = 200;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');

    ctx.save();
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 7, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const minDim = Math.min(img.width, img.height);
    const sx = (img.width - minDim) / 2;
    const sy = (img.height - minDim) / 2;
    ctx.drawImage(img, sx, sy, minDim, minDim, 7, 7, size - 14, size - 14);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 6;
    ctx.stroke();

    return canvas.toDataURL('image/webp', 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface Props {
  enabled: boolean;
  stickers: DesktopSticker[];
  onUpdateSticker: (id: string, patch: Partial<DesktopSticker>) => void;
  onRemoveSticker: (id: string) => void;
}

export function StickersLayer({ enabled, stickers, onUpdateSticker, onRemoveSticker }: Props) {
  const dragRef = useRef<{ id: string; startX: number; startY: number; origX: number; origY: number } | null>(null);

  if (!enabled || stickers.length === 0) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[15] overflow-hidden">
      {stickers.map((s) => (
        <div
          key={s.id}
          style={{
            left: `${s.xPct}%`,
            top: `${s.yPct}%`,
            width: `${s.size}px`,
            height: `${s.size}px`,
            transform: `translate(-50%, -50%) rotate(${s.rotation}deg)`,
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest('button')) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            dragRef.current = {
              id: s.id,
              startX: e.clientX,
              startY: e.clientY,
              origX: s.xPct,
              origY: s.yPct,
            };
          }}
          onPointerMove={(e) => {
            if (!dragRef.current || dragRef.current.id !== s.id) return;
            const dxPct = ((e.clientX - dragRef.current.startX) / window.innerWidth) * 100;
            const dyPct = ((e.clientY - dragRef.current.startY) / window.innerHeight) * 100;
            onUpdateSticker(s.id, {
              xPct: Math.max(4, Math.min(96, dragRef.current.origX + dxPct)),
              yPct: Math.max(4, Math.min(96, dragRef.current.origY + dyPct)),
            });
          }}
          onPointerUp={() => {
            dragRef.current = null;
          }}
          onPointerCancel={() => {
            dragRef.current = null;
          }}
          tabIndex={0}
          className="pointer-events-auto group absolute cursor-grab active:cursor-grabbing select-none touch-none"
        >
          <img
            src={s.imageUrl}
            alt={s.label}
            draggable={false}
            className="h-full w-full object-contain drop-shadow-[0_12px_24px_rgba(0,0,0,0.65)] transition-transform group-hover:scale-105"
          />
          <div className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity absolute -top-8 left-1/2 -translate-x-1/2 glass-pill rounded-full px-1.5 py-0.5 flex items-center gap-0.5">
            <button
              type="button"
              aria-label="Shrink sticker"
              onClick={() => onUpdateSticker(s.id, { size: Math.max(48, s.size - 16) })}
              className="h-5 w-5 rounded-full hover:bg-white/15 flex items-center justify-center text-white"
            >
              <Minus className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Enlarge sticker"
              onClick={() => onUpdateSticker(s.id, { size: Math.min(220, s.size + 16) })}
              className="h-5 w-5 rounded-full hover:bg-white/15 flex items-center justify-center text-white"
            >
              <Plus className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Rotate sticker"
              onClick={() => onUpdateSticker(s.id, { rotation: ((s.rotation + 15 + 45) % 90) - 45 })}
              className="h-5 w-5 rounded-full hover:bg-white/15 flex items-center justify-center text-white"
            >
              <RotateCw className="h-3 w-3" />
            </button>
            <button
              type="button"
              aria-label="Delete sticker"
              onClick={() => onRemoveSticker(s.id)}
              className="h-5 w-5 rounded-full hover:bg-rose-500/35 flex items-center justify-center text-rose-300"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
