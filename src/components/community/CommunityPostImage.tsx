import { useEffect, useState } from 'react';
import { Image as ImageIcon, Loader2, Maximize2, X } from 'lucide-react';
import { fetchCommunityPostImage } from '@/src/lib/adminApi';

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface CommunityPostImageProps {
  postId: string;
  imageId: string | null;
  alt?: string;
}

export function CommunityPostImage({
  postId,
  imageId,
  alt = 'Community post image',
}: CommunityPostImageProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [sizeBytes, setSizeBytes] = useState(0);
  const [mimeType, setMimeType] = useState('image/jpeg');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(() => {
    if (!postId || !imageId) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchCommunityPostImage(postId, imageId)
      .then((res) => {
        if (cancelled) return;
        if (!SAFE_DATA_IMAGE_RE.test(res.dataUrl)) {
          setError('Unsupported image format.');
          return;
        }
        setSrc(res.dataUrl);
        setSizeBytes(res.sizeBytes);
        setMimeType(res.mimeType);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to load post image.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [postId, imageId]);

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxOpen]);

  if (!imageId) return null;

  if (loading) {
    return (
      <div className="flex h-40 items-center justify-center gap-2 rounded-lg border border-[#272C40] bg-[#131624] text-xs text-[#80879E]">
        <Loader2 className="h-4 w-4 animate-spin text-[#9164FF]" />
        <span>Loading image from Firestore…</span>
      </div>
    );
  }

  if (error || !src) {
    return (
      <div className="flex h-28 flex-col items-center justify-center gap-1 rounded-lg border border-[#272C40] bg-[#131624] px-3 text-center text-[11px] text-[#80879E]">
        <ImageIcon className="h-4 w-4 text-[#6F768C]" />
        <span>{error ?? 'Image unavailable.'}</span>
      </div>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setLightboxOpen(true)}
        className="group relative block w-full overflow-hidden rounded-lg border border-[#272C40] bg-[#0F121D] text-left cursor-pointer hover:border-[#9164FF]/70 transition"
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          className="max-h-72 w-full object-contain bg-[#0F121D]"
        />
        <div className="flex items-center justify-between border-t border-[#272C40] bg-[#131624]/95 px-3 py-1.5 text-[11px] text-[#A5AAB9]">
          <span className="truncate font-mono">{imageId}</span>
          <span className="inline-flex items-center gap-1.5 text-[#80879E]">
            {mimeType}
            {sizeBytes > 0 ? ` · ${formatBytes(sizeBytes)}` : ''}
            <Maximize2 className="h-3 w-3 text-[#B599FF]" />
          </span>
        </div>
      </button>

      {lightboxOpen && (
        <div
          className="fixed inset-0 z-[70] flex flex-col bg-[#06070D]/92 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxOpen(false)}
        >
          <div className="flex items-center justify-between border-b border-[#272C40] bg-[#131624]/95 px-5 py-3 text-xs text-[#F1F3F9]">
            <span className="font-mono">{imageId} · {mimeType}{sizeBytes > 0 ? ` · ${formatBytes(sizeBytes)}` : ''}</span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="rounded-lg p-1.5 text-[#A5AAB9] hover:bg-[#1F2333] hover:text-[#F1F3F9] cursor-pointer"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-1 items-center justify-center overflow-auto p-6">
            <img
              src={src}
              alt={alt}
              onClick={(e) => e.stopPropagation()}
              className="max-h-[82vh] max-w-full rounded-lg border border-[#2F354D] object-contain shadow-2xl"
            />
          </div>
        </div>
      )}
    </>
  );
}
