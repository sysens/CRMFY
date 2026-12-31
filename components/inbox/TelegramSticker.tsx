'use client';

import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/** Harakatli stiker: gzip bilan siqilgan Lottie fayli yoki ovozsiz video */
export function isAnimatedSticker(mediaType: string | null | undefined): boolean {
  return mediaType === 'application/x-tgsticker' || mediaType === 'video_sticker';
}

interface AnimatedStickerProps {
  src: string;
  mediaType: string;
  className?: string;
  onError?: () => void;
}

export function AnimatedSticker({ src, mediaType, className, onError }: AnimatedStickerProps) {
  if (mediaType === 'video_sticker') {
    return (
      <video src={src} autoPlay loop muted playsInline onError={onError} className={cn('size-full object-contain', className)} />
    );
  }
  return <LottieSticker key={src} src={src} className={className} onError={onError} />;
}

function LottieSticker({ src, className, onError }: Omit<AnimatedStickerProps, 'mediaType'>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onErrorRef = useRef(onError);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    const controller = new AbortController();
    let stop: (() => void) | undefined;

    const play = async () => {
      const [{ default: lottie }, response] = await Promise.all([
        import('lottie-web/build/player/lottie_light'),
        fetch(src, { signal: controller.signal }),
      ]);
      if (!response.ok || !response.body) throw new Error(`Sticker request failed: ${response.status}`);
      const animationData: unknown = await new Response(
        response.body.pipeThrough(new DecompressionStream('gzip'))
      ).json();
      if (controller.signal.aborted || !containerRef.current) return;

      const animation = lottie.loadAnimation({ container: containerRef.current, renderer: 'svg', loop: true, autoplay: false, animationData });
      // Ekranda ko'rinmayotgan stiker protsessorni band qilmaydi
      const observer = new IntersectionObserver(([entry]) => (entry.isIntersecting ? animation.play() : animation.pause()));
      observer.observe(containerRef.current);
      stop = () => {
        observer.disconnect();
        animation.destroy();
      };
      setIsReady(true);
    };

    play().catch(() => {
      if (!controller.signal.aborted) onErrorRef.current?.();
    });
    return () => {
      controller.abort();
      stop?.();
    };
  }, [src]);

  return (
    <div
      ref={containerRef}
      className={cn('size-full', !isReady && 'animate-pulse rounded-xl bg-black/10 dark:bg-white/10', className)}
    />
  );
}
