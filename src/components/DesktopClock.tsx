import { useEffect, useState } from 'react';
import { ClockFontStyle, ClockPosition } from '../types';

interface Props {
  enabled: boolean;
  use24h: boolean;
  showDate: boolean;
  showSeconds: boolean;
  fontStyle: ClockFontStyle;
  sizePx: number;
  opacity: number;
  glassPill: boolean;
  positionOverride: ClockPosition;
  colorHex: string;
  locale?: string;
  align?: 'center' | 'right' | 'left';
  compact?: boolean;
}

export function DesktopClock({
  enabled,
  use24h,
  showDate,
  showSeconds,
  fontStyle,
  sizePx,
  opacity,
  glassPill,
  positionOverride,
  colorHex,
  locale = 'en-US',
  align = 'center',
  compact = false,
}: Props) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (!enabled) return;
    setNow(new Date());
    const id = window.setInterval(() => {
      const next = new Date();
      setNow((prev) => {
        if (showSeconds) {
          return prev.getSeconds() === next.getSeconds() && prev.getMinutes() === next.getMinutes() ? prev : next;
        }
        return prev.getMinutes() === next.getMinutes() && prev.getHours() === next.getHours() ? prev : next;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [enabled, showSeconds]);

  if (!enabled) return null;

  const effectiveAlign = positionOverride === 'auto' ? align : positionOverride;

  const dateLabel = now.toLocaleDateString(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  const hours24 = now.getHours();
  const hours = use24h ? hours24 : hours24 % 12 || 12;
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  const timeStr = `${use24h ? String(hours).padStart(2, '0') : hours}:${minutes}${showSeconds ? `:${seconds}` : ''}`;

  const computedSize = Math.round(compact ? sizePx * 0.78 : sizePx);

  const fontClass =
    fontStyle === 'glass'
      ? 'clock-glass-text font-light'
      : fontStyle === 'outline'
        ? 'clock-outline-text font-light'
        : fontStyle === 'serif'
          ? 'font-editorial italic font-normal'
          : fontStyle === 'mono'
            ? 'font-mono-num font-light tracking-tighter'
            : fontStyle === 'rounded'
              ? 'font-bold tracking-tight'
              : 'font-clock font-light';

  const justifyClass =
    effectiveAlign === 'right'
      ? 'justify-end text-right'
      : effectiveAlign === 'left'
        ? 'justify-start text-left'
        : 'justify-center text-center';

  const itemsClass =
    effectiveAlign === 'right'
      ? 'items-end'
      : effectiveAlign === 'left'
        ? 'items-start'
        : 'items-center';

  return (
    <div className={`pointer-events-none select-none w-full flex ${justifyClass}`}>
      <div
        style={{ opacity, ['--clock-tint' as string]: colorHex }}
        className={`flex flex-col transition-all duration-300 ${itemsClass} ${
          glassPill ? 'glass-panel rounded-3xl px-7 py-3' : ''
        }`}
      >
        {showDate && (
          <span
            className="text-xs font-semibold tracking-[0.16em] uppercase mb-0.5"
            style={{ color: colorHex, opacity: 0.92 }}
          >
            {dateLabel}
          </span>
        )}
        <div
          className={`leading-[0.88] ${fontClass}`}
          style={{
            fontSize: `clamp(48px, ${Math.round(computedSize / 10)}vw, ${computedSize}px)`,
            ...(fontStyle !== 'glass' && fontStyle !== 'outline'
              ? {
                  color: colorHex,
                  textShadow: `0 12px 42px rgba(0, 0, 0, 0.58), 0 0 28px ${colorHex}36`,
                }
              : {}),
          }}
        >
          {timeStr}
        </div>
      </div>
    </div>
  );
}
