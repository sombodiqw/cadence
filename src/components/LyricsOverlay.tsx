import { CloudDownload, Image as ImageIcon, Minus, Music2, Plus, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AppLanguage, LYRIC_STYLES, LyricLine, LyricStyle, Track } from '../types';
import { getStrings } from '../utils/i18n';
import { getActiveLyricIndex } from '../utils/lrc';
import {
  fetchLyricsCandidates,
  getCachedLyricsCandidates,
  LyricsCandidate,
} from '../utils/lyricsAuto';

interface Props {
  open: boolean;
  track: Track;
  currentTime: number;
  style: LyricStyle;
  showAlbum: boolean;
  offsetMs: number;
  accentHex: string;
  language?: AppLanguage;
  onChangeStyle: (s: LyricStyle) => void;
  onToggleShowAlbum: () => void;
  onNudgeOffset: (deltaMs: number) => void;
  onResetOffset: () => void;
  onLoadedExternalLyrics: (trackId: string, lines: LyricLine[]) => void;
  onSeek: (sec: number) => void;
  onClose: () => void;
}

export function LyricsOverlay({
  open,
  track,
  currentTime,
  style,
  showAlbum,
  offsetMs,
  accentHex,
  language = 'en',
  onChangeStyle,
  onToggleShowAlbum,
  onNudgeOffset,
  onResetOffset,
  onLoadedExternalLyrics,
  onSeek,
  onClose,
}: Props) {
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

  // Reset candidates, status, and context menu cleanly whenever active track changes (prevents cross-track overwrite bug)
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

  // Hydrate cached alternate candidates when lyrics are already loaded
  useEffect(() => {
    if (!open || track.id === '__idle__' || track.lyrics.length === 0 || candidates.length > 0) return;
    const cached = getCachedLyricsCandidates(track);
    if (cached && cached.length > 0) {
      setCandidates(cached);
      setCandidateIdx(0);
    }
  }, [open, track, candidates.length]);

  // Automatically fetch synced lyrics when opened and active track has no lyrics yet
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

  // Let Escape dismiss context menu first before closing LyricsOverlay
  useEffect(() => {
    if (!open || !contextMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, contextMenu]);

  if (!open) return null;

  const activeIdx = getActiveLyricIndex(track.lyrics, currentTime, offsetMs);
  const effectiveTime = currentTime + offsetMs / 1000;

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
        setFetchMsg(`Loaded synced lyrics (${valid.length} version${valid.length > 1 ? 's' : ''} found)`);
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
    setFetchMsg(`Switched to version ${next + 1}/${candidates.length}: ${candidates[next].label}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Synced lyrics"
      onClick={() => setContextMenu(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        const menuW = 212;
        const menuH = 238;
        const x = Math.max(8, Math.min(e.clientX, window.innerWidth - menuW - 8));
        const y = Math.max(8, Math.min(e.clientY, window.innerHeight - menuH - 8));
        setContextMenu({ x, y });
      }}
      className="fixed inset-0 z-30 flex flex-col justify-between bg-black/62 backdrop-blur-xl px-5 py-5 sm:px-14"
    >
      {/* Top bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 max-w-2xl">
          {LYRIC_STYLES.map((item) => {
            const active = item.id === style;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onChangeStyle(item.id)}
                style={active ? { backgroundColor: accentHex, color: '#06131c' } : undefined}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  active ? 'shadow-md' : 'glass-btn text-white/75 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="command-surface rounded-full px-3 py-1 flex items-center gap-2 text-xs shrink-0">
            <span className="text-white/60 whitespace-nowrap">Timing</span>
            <button
              type="button"
              onClick={() => onNudgeOffset(-100)}
              aria-label="Nudge lyrics 100ms earlier"
              title="-100ms"
              className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center shrink-0"
            >
              <Minus className="h-3 w-3" />
            </button>
            <span className="font-mono-num text-[11px] min-w-[58px] text-center text-white whitespace-nowrap">
              {offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`}
            </span>
            <button
              type="button"
              onClick={() => onNudgeOffset(100)}
              aria-label="Nudge lyrics 100ms later"
              title="+100ms"
              className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center shrink-0"
            >
              <Plus className="h-3 w-3" />
            </button>
            {offsetMs !== 0 && (
              <button
                type="button"
                onClick={onResetOffset}
                aria-label="Reset lyric timing offset"
                title="Reset timing"
                className="h-6 w-6 rounded-full hover:bg-white/14 flex items-center justify-center text-white/75 shrink-0"
              >
                <RotateCcw className="h-3 w-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleFetchOnline}
            disabled={fetching}
            className="glass-btn rounded-full px-3 py-1.5 text-xs text-white/90 flex items-center gap-1.5 disabled:opacity-50"
          >
            <CloudDownload className="h-3.5 w-3.5" />
            {fetching ? 'Searching…' : ui.findLyrics}
          </button>

          {candidates.length > 1 && (
            <button
              type="button"
              onClick={handleNextCandidate}
              className="glass-btn rounded-full px-3 py-1.5 text-xs text-white/90 flex items-center gap-1.5"
            >
              <RefreshCw className="h-3 w-3" />
              Other lyrics ({candidateIdx + 1}/{candidates.length})
            </button>
          )}

          <button
            type="button"
            onClick={onToggleShowAlbum}
            aria-label={showAlbum ? 'Hide album beside lyrics' : 'Show album beside lyrics'}
            title={showAlbum ? 'Hide album art' : 'Show album art'}
            style={showAlbum ? { borderColor: accentHex } : undefined}
            className="glass-btn h-9 w-9 rounded-full flex items-center justify-center text-white/85"
          >
            <ImageIcon className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close lyrics"
            className="glass-btn h-9 w-9 rounded-full flex items-center justify-center text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {fetchMsg && <div className="text-center text-xs text-white/75 mt-1">{fetchMsg}</div>}

      {/* Main synced lyric stage + optional side album card */}
      <div className="flex-1 flex items-center justify-center gap-10 overflow-hidden max-w-6xl w-full mx-auto min-h-0">
        {showAlbum && (
          <div className="hidden lg:flex flex-col items-center gap-3 w-[240px] shrink-0">
            {track.coverUrl ? (
              <img
                src={track.coverUrl}
                alt={track.title}
                style={{ boxShadow: `0 24px 60px rgba(0,0,0,0.6), 0 0 36px ${accentHex}38` }}
                className="w-56 h-56 rounded-3xl object-cover border border-white/18"
              />
            ) : (
              <div
                style={{ boxShadow: `0 24px 60px rgba(0,0,0,0.6), 0 0 36px ${accentHex}38` }}
                className="w-56 h-56 rounded-3xl border border-white/18 bg-white/[0.06] flex items-center justify-center text-white/40"
              >
                <Music2 className="h-14 w-14" />
              </div>
            )}
            <div className="text-center">
              <div className="text-sm font-bold text-white">{track.title}</div>
              <div className="text-xs text-white/60">{track.artist}</div>
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col items-center justify-center gap-5 overflow-y-auto no-scrollbar py-6">
          {track.lyrics.length === 0 ? (
            fetching ? (
              <div className="command-surface rounded-full px-5 py-2.5 flex items-center gap-2.5 text-sm text-white/80">
                <span
                  style={{ backgroundColor: accentHex, boxShadow: `0 0 10px ${accentHex}aa` }}
                  className="h-2.5 w-2.5 rounded-full animate-pulse shrink-0"
                />
                <span>Finding synced lyrics…</span>
              </div>
            ) : (
              <div className="text-center text-white/70">
                <p className="text-lg font-medium text-white">No synced lyrics yet for this track</p>
                <p className="text-xs mt-1">Click &ldquo;{ui.findLyrics}&rdquo; above to search public synced lyrics.</p>
              </div>
            )
          ) : (
            <>
              {activeIdx === -1 && track.lyrics[0].timeSec > effectiveTime && (
                <div className="flex items-center gap-2 mb-2" aria-label="Instrumental intro">
                  {[0, 1, 2].map((dot) => (
                    <span
                      key={dot}
                      style={{ backgroundColor: accentHex }}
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
                if (Math.abs(dist) > 3) return null;

                let styleClass = 'text-2xl sm:text-4xl font-bold';
                let inlineStyle: React.CSSProperties = {};

                if (style === 'fisheye') {
                  const scale = isActive ? 1.12 : Math.abs(dist) === 1 ? 0.84 : 0.68;
                  inlineStyle = { transform: `scale(${scale})` };
                } else if (style === 'spread') {
                  styleClass = 'text-2xl sm:text-4xl font-semibold tracking-[0.14em] uppercase';
                } else if (style === 'cinema') {
                  styleClass = 'font-editorial italic text-3xl sm:text-5xl';
                } else if (style === 'typewriter') {
                  styleClass = 'font-mono-num text-xl sm:text-3xl';
                } else if (style === 'neon' && isActive) {
                  inlineStyle = {
                    color: accentHex,
                    textShadow: `0 0 18px ${accentHex}, 0 0 42px ${accentHex}88`,
                  };
                } else if (style === 'echo' && isActive) {
                  inlineStyle = {
                    textShadow: `0 12px 24px ${accentHex}66, 0 -8px 20px rgba(255,255,255,0.22)`,
                  };
                } else if (style === 'glitch' && isActive) {
                  styleClass = 'text-2xl sm:text-4xl font-extrabold lyric-glitch';
                } else if (style === 'wave') {
                  inlineStyle = { transform: `translateX(${dist * 18}px)` };
                } else if (style === 'spotlight') {
                  inlineStyle = isActive
                    ? { backgroundColor: `${accentHex}24`, borderRadius: '16px', padding: '10px 22px' }
                    : { opacity: 0.25 };
                } else if (style === 'blur-reveal') {
                  inlineStyle = isActive ? { filter: 'blur(0px)' } : { filter: `blur(${Math.min(5, Math.abs(dist) * 2)}px)` };
                } else if (style === 'flip-3d') {
                  inlineStyle = { transform: `perspective(800px) rotateX(${dist * 18}deg)` };
                } else if (style === 'pulse-beat' && isActive) {
                  styleClass = 'text-3xl sm:text-5xl font-extrabold tracking-tight';
                  inlineStyle = { color: accentHex };
                } else if (style === 'subtitles') {
                  styleClass = 'text-xl sm:text-2xl font-semibold bg-black/70 px-6 py-3 rounded-2xl border border-white/15';
                }

                const nextTime = track.lyrics[idx + 1]?.timeSec ?? track.durationSec;
                const linePct = isActive
                  ? Math.max(0, Math.min(100, ((effectiveTime - line.timeSec) / Math.max(1, nextTime - line.timeSec)) * 100))
                  : isPast
                    ? 100
                    : 0;

                return (
                  <button
                    key={`${line.timeSec}-${idx}`}
                    type="button"
                    onClick={() => onSeek(line.timeSec)}
                    style={inlineStyle}
                    className={`text-center transition-all duration-300 px-4 ${styleClass} ${
                      isActive
                        ? 'text-white opacity-100'
                        : isPast
                          ? 'text-white/35 opacity-55 hover:opacity-80'
                          : 'text-white/50 opacity-65 hover:opacity-90'
                    }`}
                  >
                    {style === 'karaoke' && isActive ? (
                      <span
                        style={{
                          backgroundImage: `linear-gradient(90deg, ${accentHex} ${linePct}%, rgba(255,255,255,0.35) ${linePct}%)`,
                          WebkitBackgroundClip: 'text',
                          color: 'transparent',
                        }}
                      >
                        {line.text}
                      </span>
                    ) : (
                      <span>{line.text}</span>
                    )}
                    {line.adlib && (
                      <span className="block text-sm sm:text-base font-normal italic mt-1" style={{ color: accentHex }}>
                        {line.adlib}
                      </span>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </div>
      </div>

      {/* Viewport-clamped right-click timing nudge context menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 command-surface rounded-2xl p-2 w-52 flex flex-col gap-1 text-xs"
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-white/55">
            Lyrics Timing ({offsetMs >= 0 ? `+${offsetMs}ms` : `${offsetMs}ms`})
          </div>
          {[-200, -100, 100, 200].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => {
                onNudgeOffset(d);
                setContextMenu(null);
              }}
              className="rounded-lg px-2.5 py-1.5 text-left text-white/90 hover:bg-white/14"
            >
              {d < 0 ? `Earlier ${d}ms` : `Later +${d}ms`}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              onResetOffset();
              setContextMenu(null);
            }}
            className="rounded-lg px-2.5 py-1.5 text-left text-rose-300 hover:bg-rose-500/15"
          >
            Reset Timing
          </button>
        </div>
      )}

      <div className="text-center text-xs text-white/55">
        {track.title} · {track.artist} — Click a line to seek · Right-click anywhere to nudge timing
      </div>
    </div>
  );
}
