import {
  AlertCircle,
  Check,
  Copy,
  Laptop,
  Loader2,
  RefreshCw,
  Smartphone,
  Unplug,
  Wifi,
  X,
} from 'lucide-react';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { SavedLanHost } from '../utils/apiBase';
import { LanInfo } from '../utils/lanRemote';

interface Props {
  open: boolean;
  accentHex: string;
  isNativeApp: boolean;
  lanInfo: LanInfo | null;
  connectedHostUrl: string;
  connectedHostName: string;
  remoteStatus: 'disconnected' | 'connecting' | 'connected' | 'reconnecting';
  connectedRemotesCount: number;
  recentHosts: SavedLanHost[];
  onConnectToHost: (rawAddress: string) => Promise<void>;
  onDisconnectHost: () => void;
  onRefreshLanInfo: () => void;
  onClose: () => void;
}

function formatHostDisplay(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
}

function formatLastConnected(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(ts).toLocaleDateString();
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below handles non-HTTPS LAN origins where navigator.clipboard is restricted.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function LanConnectModal({
  open,
  accentHex,
  isNativeApp,
  lanInfo,
  connectedHostUrl,
  connectedHostName,
  remoteStatus,
  connectedRemotesCount,
  recentHosts,
  onConnectToHost,
  onDisconnectHost,
  onRefreshLanInfo,
  onClose,
}: Props) {
  const defaultTab = (): 'connect' | 'host' => {
    if (isNativeApp || connectedHostUrl) return 'connect';
    if (typeof window !== 'undefined' && window.innerWidth < 768) return 'connect';
    return 'host';
  };

  const [tab, setTab] = useState<'connect' | 'host'>(defaultTab);
  const [address, setAddress] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(defaultTab());
    setError(null);
    if (!address && recentHosts[0]?.url && !connectedHostUrl) {
      setAddress(formatHostDisplay(recentHosts[0].url));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  if (!open) return null;

  const activeTab: 'connect' | 'host' = isNativeApp ? 'connect' : tab;

  const hostAddresses: string[] = (() => {
    if (!lanInfo) return [];
    if (lanInfo.ips.length > 0) {
      const port = lanInfo.port || 4173;
      return lanInfo.ips.map((ip) => `${ip}:${port}`);
    }
    return lanInfo.urls.map(formatHostDisplay);
  })();

  const handleConnect = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setError('Enter your PC LAN address (for example, 192.168.1.42).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConnectToHost(trimmed);
      setAddress('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach Cadence on that address.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void handleConnect(address);
  };

  const handleCopy = async (value: string) => {
    const ok = await copyText(value);
    if (!ok) return;
    setCopiedKey(value);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null);
    }, 1800);
  };

  const statusMeta =
    remoteStatus === 'connected'
      ? {
          dotClass: 'bg-emerald-400',
          heading: `Connected to ${connectedHostName || 'Cadence PC'}`,
          subtitle: 'Controlling PC playback',
        }
      : remoteStatus === 'reconnecting'
        ? {
            dotClass: 'bg-amber-400',
            heading: `Reconnecting to ${connectedHostName || 'Cadence PC'}`,
            subtitle: 'Waiting for PC on Wi-Fi…',
          }
        : {
            dotClass: 'bg-sky-400',
            heading: `Connecting to ${connectedHostName || 'Cadence PC'}`,
            subtitle: 'Opening LAN remote session…',
          };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="LAN Remote Connect"
      onClick={onClose}
      className="fixed inset-0 z-50 menu-backdrop flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="command-surface rounded-2xl w-full max-w-[480px] overflow-hidden flex flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="h-8 w-8 rounded-xl flex items-center justify-center border border-white/12 bg-white/[0.06] shrink-0"
              style={{ color: accentHex }}
            >
              <Wifi className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-white tracking-tight truncate">LAN Remote</h2>
              <p className="text-[11px] text-white/55 truncate">Control Cadence across devices on the same Wi-Fi</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close LAN Remote dialog"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Switcher (desktop / web) */}
        {!isNativeApp && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.05] border border-white/10">
              <button
                type="button"
                onClick={() => setTab('host')}
                aria-pressed={activeTab === 'host'}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-medium transition ${
                  activeTab === 'host'
                    ? 'bg-white/14 text-white shadow-sm'
                    : 'text-white/60 hover:text-white/85'
                }`}
              >
                <Laptop className="h-3.5 w-3.5" />
                <span>This Device</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('connect')}
                aria-pressed={activeTab === 'connect'}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-3 text-xs font-medium transition ${
                  activeTab === 'connect'
                    ? 'bg-white/14 text-white shadow-sm'
                    : 'text-white/60 hover:text-white/85'
                }`}
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>Connect to PC</span>
              </button>
            </div>
          </div>
        )}

        {/* Body */}
        <div className="p-5 flex flex-col gap-4 max-h-[72vh] overflow-y-auto">
          {activeTab === 'connect' ? (
            <>
              {/* Active Remote Connection Card */}
              {connectedHostUrl && (
                <div className="rounded-xl border border-emerald-400/28 bg-emerald-500/[0.1] p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full shrink-0 ${statusMeta.dotClass}`} />
                        <span className="text-sm font-semibold text-white truncate">{statusMeta.heading}</span>
                      </div>
                      <p className="text-xs font-mono-num text-emerald-200/85 mt-1 truncate">
                        {formatHostDisplay(connectedHostUrl)}
                      </p>
                      <p className="text-[11px] text-white/65 mt-0.5">{statusMeta.subtitle}</p>
                    </div>

                    <button
                      type="button"
                      onClick={onDisconnectHost}
                      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/18 text-white border border-white/15 transition shrink-0"
                    >
                      <Unplug className="h-3.5 w-3.5" />
                      <span>Disconnect</span>
                    </button>
                  </div>
                </div>
              )}

              {/* LAN IP Entry Form */}
              <form onSubmit={handleSubmit} className="flex flex-col gap-2.5">
                <label htmlFor="lan-host-input" className="text-xs font-medium text-white/80">
                  PC LAN IP Address
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="lan-host-input"
                    type="text"
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder="192.168.1.42 or 192.168.1.42:4173"
                    inputMode="url"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    disabled={submitting}
                    className="flex-1 min-w-0 rounded-xl bg-white/[0.06] border border-white/14 px-3.5 py-2.5 text-sm font-mono-num text-white placeholder:text-white/35 focus:outline-none focus:border-white/35 transition disabled:opacity-60"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !address.trim()}
                    style={{ backgroundColor: accentHex }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-950 hover:brightness-110 transition disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>Connecting</span>
                      </>
                    ) : (
                      <span>Connect</span>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-white/45">
                  Port <span className="font-mono-num text-white/65">4173</span> is added automatically if omitted.
                </p>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-3 flex items-start gap-2.5 text-xs text-rose-100"
                  >
                    <AlertCircle className="h-4 w-4 text-rose-300 shrink-0 mt-0.5" />
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="font-medium text-rose-100">{error}</span>
                      <span className="text-[11px] text-rose-200/75 leading-relaxed">
                        Check that both devices are on the same Wi-Fi network and Windows Firewall allows Cadence.
                      </span>
                    </div>
                  </div>
                )}
              </form>

              {/* Recent PCs */}
              {recentHosts.length > 0 && (
                <div className="flex flex-col gap-2 pt-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-white/70">Recent PCs</span>
                    <span className="text-[11px] text-white/40">Tap to reconnect</span>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {recentHosts.map((host) => {
                      const isCurrent = connectedHostUrl === host.url;
                      return (
                        <button
                          key={host.url}
                          type="button"
                          disabled={submitting || isCurrent}
                          onClick={() => void handleConnect(host.url)}
                          className={`w-full rounded-xl px-3.5 py-2.5 border text-left flex items-center justify-between gap-3 transition ${
                            isCurrent
                              ? 'border-emerald-400/30 bg-emerald-500/[0.08] cursor-default'
                              : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08] hover:border-white/20'
                          } disabled:opacity-75`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Laptop className="h-4 w-4 text-white/55 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-medium text-white truncate">{host.hostname}</div>
                              <div className="text-[11px] font-mono-num text-white/55 truncate">
                                {formatHostDisplay(host.url)}
                              </div>
                            </div>
                          </div>
                          <span className="text-[11px] text-white/45 shrink-0">
                            {isCurrent ? 'Active' : formatLastConnected(host.lastConnectedAt)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* This Device (Host Info) */
            <>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full bg-emerald-400 shrink-0" />
                  <span className="text-xs text-white/80 truncate">
                    Listening on same Wi-Fi · {connectedRemotesCount}{' '}
                    {connectedRemotesCount === 1 ? 'remote' : 'remotes'} connected
                  </span>
                </div>
                <button
                  type="button"
                  onClick={onRefreshLanInfo}
                  aria-label="Refresh LAN addresses"
                  className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-white/70 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition shrink-0"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Refresh</span>
                </button>
              </div>

              {hostAddresses.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {hostAddresses.map((addr) => {
                    const isCopied = copiedKey === addr;
                    return (
                      <div
                        key={addr}
                        className="rounded-xl border border-white/12 bg-white/[0.05] px-4 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          {lanInfo?.hostname && (
                            <div className="text-[11px] text-white/50 truncate mb-0.5">{lanInfo.hostname}</div>
                          )}
                          <div className="text-xl sm:text-2xl font-semibold tracking-tight font-mono-num text-white truncate">
                            {addr}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopy(addr)}
                          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium bg-white/10 hover:bg-white/18 text-white border border-white/14 transition shrink-0"
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-300" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 bg-white/[0.04] p-4 text-xs text-white/65 leading-relaxed">
                  No local Wi-Fi IP address detected yet. Connect this PC to Wi-Fi and click Refresh.
                </div>
              )}

              <p className="text-xs text-white/60 leading-relaxed">
                Open Cadence on your Android phone or tablet on the same Wi-Fi and enter this address.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
