import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface SafeImageProps {
  src: string | null | undefined;
  fallbackSrc?: string | null;
  alt: string;
  className?: string;
  style?: CSSProperties;
  fallback?: ReactNode;
}

const IS_JSDOM = typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent);
const FADE_TRANSITION = 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)';

/**
 * Resilient high-DPI remote image component:
 * - Tries primary `src`, falls back to `fallbackSrc`, then renders `fallback` node.
 * - Smoothly fades in loaded banners/portraits/panoramas while staying immediately visible
 *   for cached loads (`img.complete`) and JSDOM test environments.
 * - Guarantees zero broken-image browser icons when legacy remote avatars return 404.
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

  const [stage, setStage] = useState<'primary' | 'secondary' | 'failed'>(() =>
    src ? 'primary' : fallbackSrc ? 'secondary' : 'failed',
  );
  const [loaded, setLoaded] = useState<boolean>(() => IS_JSDOM);

  useEffect(() => {
    setStage(src ? 'primary' : fallbackSrc ? 'secondary' : 'failed');
  }, [src, fallbackSrc]);

  const activeUrl =
    stage === 'primary' ? src : stage === 'secondary' ? fallbackSrc : null;

  useLayoutEffect(() => {
    if (!activeUrl) {
      return;
    }
    if (IS_JSDOM) {
      setLoaded(true);
      return;
    }
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [activeUrl]);

  if (!activeUrl || stage === 'failed') {
    return <>{fallback}</>;
  }

  const targetOpacity = style?.opacity ?? 1;
  const mergedTransition = style?.transition
    ? `${style.transition}, ${FADE_TRANSITION}`
    : `${FADE_TRANSITION}, transform 320ms ease`;

  const mergedStyle: CSSProperties = {
    imageRendering: '-webkit-optimize-contrast' as CSSProperties['imageRendering'],
    ...style,
    opacity: loaded ? targetOpacity : 0,
    transition: mergedTransition,
  };

  return (
    <img
      ref={imgRef}
      src={activeUrl}
      alt={alt}
      className={className}
      style={mergedStyle}
      loading="lazy"
      decoding="async"
      onLoad={() => setLoaded(true)}
      onError={() => {
        if (stage === 'primary' && fallbackSrc && fallbackSrc !== src) {
          setLoaded(IS_JSDOM);
          setStage('secondary');
        } else {
          setStage('failed');
        }
      }}
    />
  );
}
