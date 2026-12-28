import {
  CloudDownload,
  Maximize2,
  Minus,
  Music2,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { CSSProperties, MouseEvent, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AppLanguage, LYRIC_STYLES, LyricLine, LyricStyle, Track } from '../types';
import { getStrings } from '../utils/i18n';
import { getActiveLyricIndex } from '../utils/lrc';
import {
  fetchLyricsCandidates,
  getCachedLyricsCandidates,
  LyricsCandidate,
} from '../utils/lyricsAuto';

export interface InlineStageLyricsProps {
  open?: boolean;
  settingsOpen?: boolean;
  track: Track;
  currentTime: number;
  style: LyricStyle;
  showAlbum: boolean;
  offsetMs: number;
  accentHex: string;
  language?: AppLanguage;
  onChangeStyle: (style: LyricStyle) => void;
  onNudgeOffset: (deltaMs: number) => void;
  onResetOffset: () => void;
  onLoadedExternalLyrics: (trackId: string, lines: LyricLine[]) => void;
  onSeek: (sec: number) => void;
  onExpandFullscreen: () => void;
  onClose: () => void;
}

const LIVE_TEXT_SHADOW =
  '0 4px 24px rgba(0, 0, 0, 0.86), 0 1px 6px rgba(0, 0, 0, 0.94)';

function getLinePresentation(
  style: LyricStyle,
  dist: number,
  isActive: boolean,
  accentHex: string,
): { className: string; inlineStyle: CSSProperties } {
  const baseTextClass = isActive
    ? 'text-2xl sm:text-4xl lg:text-[3rem] leading-[1.12] font-extrabold tracking-tight'
    : 'text-lg sm:text-2xl lg:text-[1.75rem] leading-[1.2] font-bold tracking-tight';

  switch (style) {
    case 'fisheye': {
      const scale = isActive ? 1.1 : Math.abs(dist) === 1 ? 0.84 : 0.68;
      return {
        className: baseTextClass,
        inlineStyle: { transform: `scale(${scale})`, textShadow: LIVE_TEXT_SHADOW },
      };
    }
    case 'spread':
      return {
        className: isActive
          ? 'text-xl sm:text-3xl lg:text-4xl leading-[1.16] font-bold tracking-[0.16em] uppercase'
          : 'text-base sm:text-xl lg:text-2xl leading-[1.25] font-semibold tracking-[0.14em] uppercase',
        inlineStyle: { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'karaoke':
      return {
        className: baseTextClass,
        inlineStyle: isActive ? {} : { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'typewriter':
      return {
        className: isActive
          ? 'font-mono-num text-xl sm:text-3xl lg:text-[2.35rem] leading-[1.18] font-bold'
          : 'font-mono-num text-base sm:text-xl lg:text-2xl leading-[1.25] font-medium',
        inlineStyle: { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'neon':
      return {
        className: baseTextClass,
        inlineStyle: isActive
          ? {
              color: accentHex,
              textShadow: `0 0 18px ${accentHex}, 0 0 42px ${accentHex}99, 0 2px 14px rgba(0, 0, 0, 0.9)`,
            }
          : { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'echo':
      return {
        className: baseTextClass,
        inlineStyle: isActive
          ? {
              textShadow: `0 14px 26px ${accentHex}85, 0 -10px 22px rgba(255, 255, 255, 0.28), 0 3px 16px rgba(0, 0, 0, 0.92)`,
            }
          : { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'glitch':
      return {
        className: isActive
          ? 'text-2xl sm:text-4xl lg:text-[3rem] leading-[1.12] font-black tracking-tight lyric-glitch'
          : 'text-lg sm:text-2xl lg:text-[1.75rem] leading-[1.2] font-bold tracking-tight',
        inlineStyle: { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'cinema':
      return {
        className: isActive
          ? 'font-editorial italic text-3xl sm:text-5xl lg:text-[3.4rem] leading-[1.1] font-semibold'
          : 'font-editorial italic text-xl sm:text-3xl leading-[1.2] font-normal',
        inlineStyle: { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'wave':
      return {
        className: baseTextClass,
        inlineStyle: {
          transform: `translateX(${dist * 22}px)`,
          textShadow: LIVE_TEXT_SHADOW,
        },
      };
    case 'spotlight':
      return {
        className: baseTextClass,
        inlineStyle: isActive
          ? {
              backgroundColor: `${accentHex}28`,
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              borderRadius: '18px',
              padding: '10px 24px',
              boxShadow: `0 12px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.22)`,
              textShadow: LIVE_TEXT_SHADOW,
            }
          : { opacity: 0.24, textShadow: LIVE_TEXT_SHADOW },
      };
    case 'blur-reveal':
      return {
        className: baseTextClass,
        inlineStyle: isActive
          ? { filter: 'blur(0px)', textShadow: LIVE_TEXT_SHADOW }
          : {
              filter: `blur(${Math.min(6, Math.abs(dist) * 2.2)}px)`,
              textShadow: LIVE_TEXT_SHADOW,
            },
      };
    case 'flip-3d':
      return {
        className: baseTextClass,
        inlineStyle: {
          transform: `perspective(900px) rotateX(${dist * 20}deg)`,
          textShadow: LIVE_TEXT_SHADOW,
        },
      };
    case 'pulse-beat':
      return {
        className: isActive
          ? 'text-3xl sm:text-5xl lg:text-[3.3rem] leading-[1.08] font-black tracking-tight'
          : 'text-lg sm:text-2xl lg:text-[1.75rem] leading-[1.2] font-bold tracking-tight',
        inlineStyle: isActive
          ? {
              color: accentHex,
              transform: 'scale(1.06)',
              textShadow: `0 0 28px ${accentHex}66, ${LIVE_TEXT_SHADOW}`,
            }
          : { textShadow: LIVE_TEXT_SHADOW },
      };
    case 'subtitles':
      return {
        className:
          'text-lg sm:text-2xl font-semibold bg-black/74 backdrop-blur-md px-6 py-2.5 rounded-2xl border border-white/15 shadow-2xl',
        inlineStyle: {},
      };
  }
}

export function InlineStageLyrics({
  open = true,
  settingsOpen = false,
  track,
  currentTime,
  style,
  showAlbum,
  offsetMs,
  accentHex,
  language = 'en',
  onChangeStyle,
  onNudgeOffset,
  onResetOffset,
  onLoadedExternalLyrics,
  onSeek,
  onExpandFullscreen,
  onClose,
}: InlineStageLyricsProps) {
  const ui = getStrings(language);
  const [fetching, setFetching] = useState(false);
  const [fetchMsg, setFetchMsg] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<LyricsCandidate[]>([]);
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const autoAttemptedTrackRef = useRef<string | null>(null);
  const onLoadedRef = useRef(onLoadedExternalLyrics);
  onLoadedRef.current = onLoadedExternalLyrics;

  // Reset candidates, status, and context menu whenever track.id changes
  useEffect(() => {
    fetchAbortRef.current?.abort();
    autoAttemptedTrackRef.current = null;
    setCandidates([]);
    setCandidateIdx(0);
    setFetchMsg(null);
    setContextMenu(null);
    setFetching(false);
  }, [track.id]);

  // Abort any in-flight lyrics request on unmount
  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
    };
  }, []);

  // Hydrate cached alternate candidates if lyrics were already loaded (e.g. from fullscreen overlay)
  useEffect(() => {
    if (!open || track.id === '__idle__' || track.lyrics.length === 0 || candidates.length > 0) return;
    const cached = getCachedLyricsCandidates(track);
    if (cached && cached.length > 0) {
      setCandidates(cached);
      setCandidateIdx(0);
    }
  }, [open, track, candidates.length]);

  // Automatically fetch synced lyrics when open and the active track has no lyrics yet
  useEffect(() => {
    if (!open || track.id === '__idle__' || track.lyrics.length > 0) return;
    if (autoAttemptedTrackRef.current === track.id) return;
    autoAttemptedTrackRef.current = track.id;

    fetchAbortRef.current?.abort();
    const ctrl = new AbortController();
    fetchAbortRef.current = ctrl;
    const targetTrackId = track.id;

    setFetching(true);
    setFetchMsg(null);

    fetchLyricsCandidates(track, ctrl.signal)
      .then((valid) => {
        if (ctrl.signal.aborted) return;
        if (valid.length > 0) {
          setCandidates(valid);
          setCandidateIdx(0);
          onLoadedRef.current(targetTrackId, valid[0].lines);
        }
      })
      .catch((err) => {
        if ((err as Error).name !== 'AbortError') {
          setFetchMsg('Could not reach lyrics server right now');
        }
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setFetching(false);
      });
  }, [open, track]);

  // Dismiss timing context menu on outside click or Escape (without closing live lyrics on first Escape)
  useEffect(() => {
    if (!open || !contextMenu) return;
    const onPointerDown = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, contextMenu]);

  if (!open) return null;

  const activeIdx = getActiveLyricIndex(track.lyrics, currentTime, offsetMs);
  const effectiveTime = currentTime + offsetMs / 1000;
  const currentStyleIdx = Math.max(
    0,
    LYRIC_STYLES.findIndex((item) => item.id === style),
  );
  const currentStyleLabel = LYRIC_STYLES[currentStyleIdx]?.label ?? 'Fisheye';

  const handleCycleStyle = () => {
    const next = LYRIC_STYLES[(currentStyleIdx + 1) % LYRIC_STYLES.length];
    onChangeStyle(next.id);
  };

  const handleFetchOnline = async () => {
    if (track.id === '__idle__') return;
    fetchAbortRef.current?.abort();
    const ctrl = new AbortController();
    fetchAbortRef.current = ctrl;
    const targetTrackId = track.id;
    autoAttemptedTrackRef.current = targetTrackId;

    setFetching(true);
    setFetchMsg(null);
    try {
      const valid = await fetchLyricsCandidates(track, ctrl.signal, { force: true });
      if (ctrl.signal.aborted) return;

      if (valid.length > 0) {
        setCandidates(valid);
        setCandidateIdx(0);
        onLoadedExternalLyrics(targetTrackId, valid[0].lines);
        setFetchMsg(
          `Loaded synced lyrics (${valid.length} version${valid.length > 1 ? 's' : ''})`,
        );
      } else {
        setFetchMsg('No synced lyrics found for this title');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setFetchMsg('Could not reach lyrics server right now');
      }
    } finally {
      if (!ctrl.signal.aborted) setFetching(false);
    }
  };

  const handleNextCandidate = () => {
    if (candidates.length <= 1) return;
    const next = (candidateIdx + 1) % candidates.length;
    setCandidateIdx(next);
    onLoadedExternalLyrics(track.id, candidates[next].lines);
    setFetchMsg(`Version ${next + 1}/${candidates.length}: ${candidates[next].label}`);
  };

  const handleStageContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    const menuW = 212;
    const menuH = 238;
    const x = Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8));
    const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8));
    setContextMenu({ x, y });
  };

  return (
    <section
      aria-label="Live desktop lyrics"
      className={`fixed left-0 right-0 top-[152px] sm:top-[168px] bottom-[132px] sm:bottom-[142px] z-[18] pointer-events-none flex flex-col items-center justify-between gap-2 px-4 sm:px-8 overflow-x-hidden transition-[right] duration-500 ease-out ${
        settingsOpen ? 'md:right-[404px]' : ''
      }`}
    >
      {/* Center kinetic lyric stage */}
      <div
        onContextMenu={handleStageContextMenu}
        className={`pointer-events-auto relative flex-1 min-h-0 w-full max-w-3xl mx-auto flex flex-col items-center px-3 py-2 overflow-hidden select-none ${
          style === 'subtitles' ? 'justify-end pb-3' : 'justify-center gap-3 sm:gap-4'
        }`}
      >
        {track.lyrics.length === 0 ? (
          fetching ? (
            <div className="command-surface rounded-full px-5 py-2.5 flex items-center gap-2.5 text-xs text-white/80">
              <span
                style={{ backgroundColor: accentHex, boxShadow: `0 0 10px ${accentHex}aa` }}
                className="h-2 w-2 rounded-full animate-pulse shrink-0"
              />
              <span>Finding synced lyrics…</span>
            </div>
          ) : (
            <div className="command-surface rounded-2xl px-6 py-4 text-center max-w-sm">
              <p className="text-sm font-semibold text-white">No synced lyrics yet for this track</p>
              <p className="text-xs text-white/65 mt-1">
                Search again to load live synced lyrics right over the stage.
              </p>
              <button
                type="button"
                onClick={handleFetchOnline}
                disabled={fetching}
                style={{ backgroundColor: accentHex, color: '#06131c' }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-md transition hover:brightness-110 disabled:opacity-50"
              >
                <CloudDownload className="h-3.5 w-3.5" />
                {ui.findLyrics}
              </button>
            </div>
          )
        ) : (
          <>
            {activeIdx === -1 && track.lyrics[0].timeSec > effectiveTime && (
              <div className="flex items-center gap-2 mb-1" aria-label="Instrumental intro">
                {[0, 1, 2].map((dot) => (
                  <span
                    key={dot}
                    style={{
                      backgroundColor: accentHex,
                      animationDelay: `${dot * 180}ms`,
                      boxShadow: `0 0 12px ${accentHex}aa`,
                    }}
                    className="h-2.5 w-2.5 rounded-full animate-pulse"
                  />
                ))}
              </div>
            )}

            {track.lyrics.map((line, idx) => {
              const dist = idx - activeIdx;
              const isActive = idx === activeIdx;
              const isPast = activeIdx >= 0 && idx < activeIdx;

              if (style === 'subtitles' && !isActive) return null;
              if (activeIdx === -1 && idx > 2) return null;
              if (activeIdx >= 0 && Math.abs(dist) > 2) return null;

              const { className: styleClass, inlineStyle } = getLinePresentation(
                style,
                dist,
                isActive,
                accentHex,
              );

              const nextTime = track.lyrics[idx + 1]?.timeSec ?? track.durationSec;
              const linePct = isActive
                ? Math.max(
                    0,
                    Math.min(
                      100,
                      ((effectiveTime - line.timeSec) / Math.max(0.8, nextTime - line.timeSec)) *
                        100,
                    ),
                  )
                : isPast
                  ? 100
                  : 0;

              const typedCount =
                style === 'typewriter' && isActive
                  ? Math.max(1, Math.round((linePct / 100) * line.text.length))
                  : line.text.length;

              return (
                <button
                  key={`${line.timeSec}-${idx}`}
                  type="button"
                  onClick={() => onSeek(line.timeSec)}
                  style={inlineStyle}
                  className={`text-center transition-all duration-300 px-3 max-w-full cursor-pointer ${styleClass} ${
                    isActive
                      ? 'text-white opacity-100'
                      : isPast
                        ? 'text-white/40 opacity-55 hover:opacity-85'
                        : 'text-white/55 opacity-70 hover:opacity-95'
                  }`}
                >
                  {style === 'karaoke' && isActive ? (
                    <span
                      style={{
                        backgroundImage: `linear-gradient(90deg, ${accentHex} ${linePct}%, rgba(255, 255, 255, 0.38) ${linePct}%)`,
                        WebkitBackgroundClip: 'text',
                        backgroundClip: 'text',
                        color: 'transparent',
                        filter: 'drop-shadow(0 3px 16px rgba(0, 0, 0, 0.85))',
                      }}
                    >
                      {line.text}
                    </span>
                  ) : style === 'typewriter' && isActive ? (
                    <span>
                      <span className="text-white">{line.text.slice(0, typedCount)}</span>
                      <span
                        style={{ backgroundColor: accentHex }}
                        className="inline-block w-[2px] h-[0.9em] align-middle mx-0.5 animate-pulse"
                        aria-hidden="true"
                      />
                      <span className="text-white/30">{line.text.slice(typedCount)}</span>
                    </span>
                  ) : (
                    <span>{line.text}</span>
                  )}

                  {line.adlib && (
                    <span
                      className="block text-sm sm:text-base font-medium italic mt-1"
                      style={{
                        color: accentHex,
                        textShadow: '0 2px 12px rgba(0, 0, 0, 0.9)',
                      }}
                    >
                      {line.adlib}
                    </span>
                  )}
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Bottom-anchored floating mini toolbar (always clear of the Desktop Clock above) */}
      <div className="flex flex-col items-center gap-1.5 max-w-full shrink-0">
        {fetchMsg && (
          <div className="pointer-events-none command-surface rounded-full px-3 py-0.5 text-[11px] text-white/85">
            {fetchMsg}
          </div>
        )}

        <div className="pointer-events-auto command-surface rounded-full px-2.5 py-1 flex flex-wrap items-center justify-center gap-1.5 text-[11px] opacity-65 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
          <button
            type="button"
            onClick={handleFetchOnline}
            disabled={fetching}
            title="Search synced lyrics online"
            className="rounded-full px-2 py-1 text-white/90 hover:bg-white/14 flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap"
          >
            <CloudDownload className="h-3.5 w-3.5 shrink-0" />
            <span>{fetching ? 'Searching…' : ui.findLyrics}</span>
          </button>

          {candidates.length > 1 && (
            <button
              type="button"
              onClick={handleNextCandidate}
              title={candidates[candidateIdx]?.label ?? 'Switch lyrics version'}
              aria-label="Switch to another lyrics version"
              className="rounded-full px-2 py-1 text-white/90 hover:bg-white/14 flex items-center gap-1 transition whitespace-nowrap"
            >
              <RefreshCw className="h-3 w-3 shrink-0" />
              <span>
                Other ({candidateIdx + 1}/{candidates.length})
              </span>
            </button>
          )}

          <span className="h-3.5 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={handleCycleStyle}
            title={`Style: ${currentStyleLabel} (click to cycle)`}
            aria-label={`Lyric style ${currentStyleLabel}, click to cycle`}
            className="rounded-full px-2 py-1 text-white/90 hover:bg-white/14 flex items-center gap-1.5 transition whitespace-nowrap"
          >
            <Sparkles className="h-3 w-3 shrink-0" style={{ color: accentHex }} />
            <span className="font-medium">{currentStyleLabel}</span>
          </button>

          <span className="h-3.5 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onNudgeOffset(-100)}
              aria-label="Nudge lyrics 100ms earlier"
              title="Timing -100ms"
              className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/85 shrink-0"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="font-mono-num text-[11px] min-w-[48px] text-center text-white/90 whitespace-nowrap">
              {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
            </span>
            <button
              type="button"
              onClick={() => onNudgeOffset(100)}
              aria-label="Nudge lyrics 100ms later"
              title="Timing +100ms"
              className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/85 shrink-0"
            >
              <Plus className="h-3 w-3" />
            </button>
            {offsetMs !== 0 && (
              <button
                type="button"
                onClick={onResetOffset}
                aria-label="Reset lyric timing offset"
                title="Reset timing"
                className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/80 shrink-0"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>

          <span className="h-3.5 w-px bg-white/15 shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={onExpandFullscreen}
            aria-label="Expand lyrics to fullscreen"
            title="Expand to fullscreen"
            className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/85 shrink-0"
          >
            <Maximize2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close live lyrics"
            title="Close lyrics"
            className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/85 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Optional floating square album card on the left above the bottom toolbar */}
      {showAlbum && (
        <div className="pointer-events-auto hidden md:flex flex-col items-start absolute left-6 sm:left-8 bottom-12 z-10 w-[132px] lg:w-[148px]">
          <div
            style={{
              boxShadow: `0 18px 44px rgba(0, 0, 0, 0.62), 0 0 28px ${accentHex}38`,
            }}
            className="relative w-[132px] h-[132px] lg:w-[148px] lg:h-[148px] rounded-2xl overflow-hidden border border-white/20 bg-black/40"
          >
            {track.coverUrl ? (
              <img
                src={track.coverUrl}
                alt={`${track.title} album cover`}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center bg-white/[0.06] text-white/40">
                <Music2 className="h-10 w-10" />
              </div>
            )}
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/88 via-black/45 to-transparent px-2.5 pt-6 pb-2">
              <div className="text-[11px] font-bold text-white truncate leading-tight">
                {track.title}
              </div>
              <div className="text-[10px] text-white/70 truncate leading-tight">
                {track.artist}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Viewport-clamped right-click timing nudge context menu (portaled above header/dock) */}
      {contextMenu &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto fixed z-50 command-surface rounded-2xl p-2 w-52 flex flex-col gap-1 text-xs"
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/55">
              Lyrics Timing ({offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`})
            </div>
            {[-200, -100, 100, 200].map((delta) => (
              <button
                key={delta}
                type="button"
                onClick={() => {
                  onNudgeOffset(delta);
                  setContextMenu(null);
                }}
                className="rounded-lg px-2.5 py-1.5 text-left text-white/90 hover:bg-white/14 transition"
              >
                {delta < 0 ? `Earlier ${delta}ms` : `Later +${delta}ms`}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                onResetOffset();
                setContextMenu(null);
              }}
              className="rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-rose-500/15 transition"
            >
              Reset Timing
            </button>
          </div>,
          document.body,
        )}
    </section>
  );
}
