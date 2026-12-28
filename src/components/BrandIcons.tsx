import { MusicSource } from '../types';

export function CadenceLogo({
  className = 'h-4 w-4',
  accentHex = '#38bdf8',
}: {
  className?: string;
  accentHex?: string;
}) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="9.2"
        stroke={accentHex}
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="44 14"
      />
      <path
        d="M8.5 14.5V9.5M12 16V8M15.5 13.5V10.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

export const SOURCE_BRAND_HEX: Record<MusicSource, string> = {
  all: '#38bdf8',
  youtube: '#ff2d20',
  spotify: '#1db954',
  apple: '#fa243c',
  soundcloud: '#ff6b00',
  amazon: '#00a8e1',
  deezer: '#a238ff',
  local: '#94a3b8',
  library: '#38bdf8',
};

export function PlatformIcon({
  source,
  className = 'h-4 w-4',
}: {
  source: MusicSource;
  className?: string;
}) {
  switch (source) {
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#ff2d20" />
          <circle cx="12" cy="12" r="6.4" fill="none" stroke="#ffffff" strokeWidth="1.4" strokeOpacity="0.9" />
          <polygon points="10.2,9.1 15.6,12 10.2,14.9" fill="#ffffff" />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#1db954" />
          <path
            d="M7.3 9.4c3.1-.9 6.6-.7 9.4.8M8 12.6c2.5-.7 5.4-.5 7.7.7M8.8 15.6c2-.5 4.2-.4 6 .5"
            fill="none"
            stroke="#06160b"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'apple':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#fa243c" />
          <path
            d="M15.8 7.2v7.3a2.1 2.1 0 1 1-1.4-2V9.5l-4.6 1v5a2.1 2.1 0 1 1-1.4-2V8.7l7.4-1.5Z"
            fill="#ffffff"
          />
        </svg>
      );
    case 'soundcloud':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#ff6b00" />
          <path
            d="M6.2 14.8v-2.2M8.3 14.8v-3.6M10.4 14.8V9.7m1.9 5.1h4.6a2.3 2.3 0 0 0 .2-4.6 3.5 3.5 0 0 0-4.8-1.4v6Z"
            fill="#ffffff"
            stroke="#ffffff"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'amazon':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#00a8e1" />
          <path
            d="M6.5 13.8c3.2 2.2 7.8 2.2 11 0M15.4 12.6l2.4.7-.9 2.3M8.4 10.6c1.2-2.2 6-2.2 7.2 0"
            fill="none"
            stroke="#06141d"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'deezer':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#a238ff" />
          <path
            d="M6.5 15.2h2.6M10.7 15.2h2.6M14.9 15.2h2.6M10.7 12.4h2.6M14.9 12.4h2.6M14.9 9.6h2.6"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'local':
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.5" fill="#334155" />
          <path
            d="M7 9.5A1.5 1.5 0 0 1 8.5 8h2.2l1.3 1.4h3.5A1.5 1.5 0 0 1 17 10.9v4.6a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5v-6Z"
            fill="#f8fafc"
          />
        </svg>
      );
    default:
      return <CadenceLogo className={className} accentHex="#38bdf8" />;
  }
}
