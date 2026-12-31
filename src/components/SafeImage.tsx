import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface SafeImageProps {
  src: string | null | undefined;
  fallbackSrc?: string | null;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallback?: ReactNode;
}

type ImageStage = 'primary' | 'secondary' | 'failed';

const IS_JSDOM = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);

function resolveInitialStage(
  src: string | null | undefined,
  fallbackSrc: string | null | undefined,
): ImageStage {
  return src ? 'primary' : fallbackSrc ? 'secondary' : 'failed';
}

function resolveUrlForStage(
  stage: ImageStage,
  src: string | null | undefined,
  fallbackSrc: string | null | undefined,
): string | null {
  if (stage === 'primary') return src ?? null;
  if (stage === 'secondary') return fallbackSrc ?? null;
  return null;
}

/**
 * Resilient high-DPI remote image component:
 * - Tries primary `src`, falls back to `fallbackSrc`, then renders `fallback` node.
 * - Resets stage synchronously during render when `src`/`fallbackSrc` change (zero 1-frame flicker).
 * - Uses `.safe-img` + `.safe-img-loaded` CSS classes without clobbering inline `opacity`/`transition`
 *   once loaded, preserving CSS hover zoom on `.map-card-img` and `.legend-portrait-stage img`.
 * - Starts loaded in JSDOM so tests see images immediately.
 */
export function SafeImage({
  src,
  fallbackSrc,
  alt,
  className,
  style,
  fallback = null,
}: SafeImageProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [prevSrc, setPrevSrc] = useState(src);
  const [prevFallback, setPrevFallback] = useState(fallbackSrc);
  const [stage, setStage] = useState<ImageStage>(() => resolveInitialStage(src, fallbackSrc));
  const [loaded, setLoaded] = useState<boolean>(() => IS_JSDOM);

  let currentStage = stage;
  let currentLoaded = loaded;

  if (src !== prevSrc || fallbackSrc !== prevFallback) {
    const nextStage = resolveInitialStage(src, fallbackSrc);
    const prevActiveUrl = resolveUrlForStage(stage, prevSrc, prevFallback);
    const nextActiveUrl = resolveUrlForStage(nextStage, src, fallbackSrc);

    setPrevSrc(src);
    setPrevFallback(fallbackSrc);
    setStage(nextStage);
    currentStage = nextStage;

    if (nextActiveUrl !== prevActiveUrl) {
      const nextLoaded = IS_JSDOM;
      setLoaded(nextLoaded);
      currentLoaded = nextLoaded;
    }
  }

  const activeUrl = resolveUrlForStage(currentStage, src, fallbackSrc);

  useLayoutEffect(() => {
    if (!activeUrl || IS_JSDOM) {
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeUrl]);

  if (!activeUrl || currentStage === 'failed') {
    return <>{fallback}</>;
  }

  const imgClassName = [
    'safe-img',
    currentLoaded ? 'safe-img-loaded' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  const mergedStyle: CSSProperties = currentLoaded
    ? {
        imageRendering: '-webkit-optimize-contrast' as CSSProperties['imageRendering'],
        ...style,
      }
    : {
        imageRendering: '-webkit-optimize-contrast' as CSSProperties['imageRendering'],
        ...style,
        opacity: 0,
      };

  return (
    <img
      ref={imgRef}
      src={activeUrl}
      alt={alt}
      className={imgClassName}
      style={mergedStyle}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (currentStage === 'primary' && fallbackSrc && fallbackSrc !== src) {
          setLoaded(IS_JSDOM);
          setStage('secondary');
        } else {
          setStage('failed');
        }
      }}
    />
  );
}
