import { FolderUp, Loader2, Search, Sparkles, UserPlus } from 'lucide-react';
import { useRef, useState } from 'react';

interface Props {
  accentHex: string;
  hasHistory?: boolean;
  smartLoading?: boolean;
  onOpenSearch: () => void;
  onOpenAccounts: () => void;
  onImportFiles: (files: FileList | File[]) => void;
  onStartSmartRadio?: () => void;
  children?: React.ReactNode;
}

export function EmptyStage({
  accentHex,
  hasHistory = false,
  smartLoading = false,
  onOpenSearch,
  onOpenAccounts,
  onImportFiles,
  onStartSmartRadio,
  children,
}: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        e.stopPropagation();
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
      className="relative z-10 h-full w-full flex flex-col items-center justify-between px-4 sm:px-9 pt-14 sm:pt-12 pb-10"
    >
      {/* Top clock slot (caller passes live DesktopClock / SkinClock) */}
      <div className="w-full">{children}</div>

      {/* Centered quiet frosted card */}
      <div className="flex-1 w-full flex items-center justify-center">
        <div
          style={dragging ? { borderColor: accentHex } : undefined}
          className={`w-full max-w-[440px] rounded-3xl border bg-[#0d1018]/72 backdrop-blur-2xl px-6 py-7 text-center shadow-[0_24px_64px_rgba(0,0,0,0.48)] transition-colors ${
            dragging ? 'bg-[#121725]/82' : 'border-white/[0.11]'
          }`}
        >
          <h1 className="text-lg font-semibold tracking-tight text-white">
            Your stage is ready
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-white/60 max-w-[340px] mx-auto">
            {dragging
              ? 'Release to add audio files to your queue.'
              : 'Search any song, connect an account to sync your playlists, or drop audio files here.'}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={onOpenSearch}
              style={{ backgroundColor: accentHex, color: '#061018' }}
              className="w-full rounded-2xl px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition hover:brightness-110"
            >
              <Search className="h-3.5 w-3.5" />
              <span>Search music</span>
              <kbd className="ml-1 inline-flex items-center justify-center min-w-[20px] h-[18px] px-1.5 rounded bg-black/15 border border-black/15 font-mono-num text-[10px] font-medium text-[#061018]">
                /
              </kbd>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenAccounts}
                className="rounded-2xl border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] px-3.5 py-2.5 text-xs font-medium text-white/90 flex items-center justify-center gap-1.5 transition"
              >
                <UserPlus className="h-3.5 w-3.5 text-white/65" />
                Connect account
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="rounded-2xl border border-white/10 bg-white/[0.05] hover:bg-white/[0.1] px-3.5 py-2.5 text-xs font-medium text-white/90 flex items-center justify-center gap-1.5 transition"
              >
                <FolderUp className="h-3.5 w-3.5 text-white/65" />
                Import files
              </button>
            </div>
          </div>

          {hasHistory && onStartSmartRadio && (
            <div className="mt-4 pt-4 border-t border-white/[0.08]">
              <button
                type="button"
                disabled={smartLoading}
                onClick={onStartSmartRadio}
                className="w-full rounded-xl px-3 py-2 text-xs font-medium text-white/80 hover:text-white hover:bg-white/[0.06] flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                {smartLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" style={{ color: accentHex }} />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" style={{ color: accentHex }} />
                )}
                {smartLoading ? 'Building Smart Shuffle…' : 'Resume with Smart Shuffle'}
              </button>
            </div>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onImportFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Bottom spacer for visual balance */}
      <div className="h-4 shrink-0" aria-hidden="true" />
    </div>
  );
}
