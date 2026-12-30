import { useEffect, useState } from 'react';
import { Download, Image as ImageIcon, Loader2, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { fetchSupportAttachment, parseAttachmentPath } from '@/src/lib/adminApi';
import type { SupportAttachment } from '@/src/types/admin';

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function isSafeImageSrc(src: string | undefined): src is string {
  if (!src) return false;
  if (SAFE_DATA_IMAGE_RE.test(src)) return true;
  try {
    const parsed = new URL(src);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return 'Image';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface AttachmentTileProps {
  caseId: string;
  attachment: SupportAttachment;
  onOpen: (item: { src: string; fileName: string; sizeBytes: number; mimeType: string }) => void;
}

function AttachmentTile({ caseId, attachment, onOpen }: AttachmentTileProps) {
  const [src, setSrc] = useState<string | null>(() =>
    isSafeImageSrc(attachment.downloadUrl) ? attachment.downloadUrl : null
  );
  const [loading, setLoading] = useState(!isSafeImageSrc(attachment.downloadUrl));
  const [error, setError] = useState<string | null>(null);
  const [resolvedSize, setResolvedSize] = useState(attachment.sizeBytes);
  const [resolvedName, setResolvedName] = useState(attachment.fileName);

  useEffect(() => {
    if (isSafeImageSrc(attachment.downloadUrl)) {
      setSrc(attachment.downloadUrl);
      setLoading(false);
      setError(null);
      return;
    }

    const parsedPath = attachment.attachmentPath
      ? parseAttachmentPath(attachment.attachmentPath)
      : null;
    const targetCaseId = parsedPath?.caseId || caseId;
    const targetAttachmentId = parsedPath?.attachmentId || attachment.id;

    if (!targetCaseId || !targetAttachmentId) {
      setLoading(false);
      setError('Invalid screenshot reference.');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    fetchSupportAttachment({
      caseId: targetCaseId,
      attachmentId: targetAttachmentId,
      attachmentPath: attachment.attachmentPath,
    })
      .then((payload) => {
        if (cancelled) return;
        if (!isSafeImageSrc(payload.dataUrl)) {
          setError('Unsupported screenshot format.');
          return;
        }
        setSrc(payload.dataUrl);
        if (payload.sizeBytes > 0) setResolvedSize(payload.sizeBytes);
        if (payload.fileName) setResolvedName(payload.fileName);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load screenshot.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [caseId, attachment.id, attachment.attachmentPath, attachment.downloadUrl]);

  if (loading) {
    return (
      <div className="flex h-28 flex-col items-center justify-center gap-1.5 rounded-lg border border-[#272C40] bg-[#131624] text-[10px] text-[#80879E]">
        <Loader2 className="h-4 w-4 animate-spin text-[#9164FF]" />
        <span>Loading image…</span>
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-lg border border-[#2F354D] bg-[#131624] px-2 text-center text-[10px] text-[#80879E]">
        <ImageIcon className="h-4 w-4 text-[#6F768C]" />
        <span className="truncate max-w-full">{resolvedName}</span>
        <span className="text-[#FF7878]">{error ?? 'Unavailable'}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={() =>
        onOpen({
          src,
          fileName: resolvedName,
          sizeBytes: resolvedSize,
          mimeType: attachment.mimeType,
        })
      }
      className="group relative overflow-hidden rounded-lg border border-[#272C40] bg-[#0F121D] text-left transition hover:border-[#9164FF]/70 cursor-pointer"
    >
      <img
        src={src}
        alt={resolvedName}
        loading="lazy"
        className="h-28 w-full object-cover transition duration-200 group-hover:scale-[1.03]"
      />
      <div className="absolute right-1.5 top-1.5 rounded bg-[#06070D]/75 p-1 text-[#F1F3F9] opacity-0 transition group-hover:opacity-100">
        <Maximize2 className="h-3 w-3" />
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-[#272C40] bg-[#131624]/95 px-2 py-1 text-[10px] text-[#A5AAB9]">
        <span className="truncate">{resolvedName}</span>
        <span className="shrink-0 font-mono text-[#6F768C]">{formatBytes(resolvedSize)}</span>
      </div>
    </button>
  );
}

interface SupportAttachmentsProps {
  caseId: string;
  attachments?: SupportAttachment[];
  compact?: boolean;
}

export function SupportAttachments({ caseId, attachments, compact = false }: SupportAttachmentsProps) {
  const [lightbox, setLightbox] = useState<{
    src: string;
    fileName: string;
    sizeBytes: number;
    mimeType: string;
  } | null>(null);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightbox(null);
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox]);

  if (!attachments || attachments.length === 0) return null;

  return (
    <>
      <div className={compact ? 'mt-2.5 grid grid-cols-2 gap-2' : 'mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3'}>
        {attachments.map((att, idx) => (
          <AttachmentTile
            key={att.attachmentPath || att.downloadUrl || `${att.id}_${idx}`}
            caseId={caseId}
            attachment={att}
            onOpen={(item) => {
              setZoomed(false);
              setLightbox(item);
            }}
          />
        ))}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-[#06070D]/92 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Screenshot preview"
          onClick={() => {
            setLightbox(null);
            setZoomed(false);
          }}
        >
          <div
            className="flex items-center justify-between gap-4 border-b border-[#272C40] bg-[#131624]/95 px-5 py-3 text-xs text-[#F1F3F9]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="truncate font-medium">{lightbox.fileName}</p>
              <p className="text-[11px] text-[#80879E]">
                {lightbox.mimeType} · {formatBytes(lightbox.sizeBytes)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2F354D] bg-[#1F2333] px-2.5 py-1.5 text-[11px] text-[#F1F3F9] hover:bg-[#2A3047] cursor-pointer"
              >
                {zoomed ? <ZoomOut className="h-3.5 w-3.5" /> : <ZoomIn className="h-3.5 w-3.5" />}
                <span>{zoomed ? 'Fit' : 'Zoom'}</span>
              </button>
              <a
                href={lightbox.src}
                download={lightbox.fileName}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#2F354D] bg-[#1F2333] px-2.5 py-1.5 text-[11px] text-[#F1F3F9] hover:bg-[#2A3047]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setLightbox(null);
                  setZoomed(false);
                }}
                aria-label="Close screenshot preview"
                className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div
            className="flex flex-1 items-center justify-center overflow-auto p-6"
            onClick={() => {
              setLightbox(null);
              setZoomed(false);
            }}
          >
            <img
              src={lightbox.src}
              alt={lightbox.fileName}
              onClick={(e) => {
                e.stopPropagation();
                setZoomed((z) => !z);
              }}
              className={
                zoomed
                  ? 'max-w-none cursor-zoom-out rounded-lg border border-[#2F354D] shadow-2xl'
                  : 'max-h-[82vh] max-w-full cursor-zoom-in rounded-lg border border-[#2F354D] object-contain shadow-2xl'
              }
            />
          </div>
        </div>
      )}
    </>
  );
}
