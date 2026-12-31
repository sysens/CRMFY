'use client';

import Lightbox from 'yet-another-react-lightbox';
import Video from 'yet-another-react-lightbox/plugins/video';
import 'yet-another-react-lightbox/styles.css';
import { siteFileUrl } from '@/lib/client/file-url';
import type { MediaItem } from './MessageMedia';

interface MediaLightboxProps {
  items: MediaItem[];
  index: number;
  onClose: () => void;
}

export default function MediaLightbox({ items, index, onClose }: MediaLightboxProps) {
  return (
    <Lightbox
      open
      close={onClose}
      index={index}
      plugins={[Video]}
      slides={items.map(({ kind, src }) => {
        const url = siteFileUrl(src!);
        return kind === 'video'
          ? { type: 'video', autoPlay: true, playsInline: true, sources: [{ src: url, type: 'video/mp4' }] }
          : { src: url };
      })}
      labels={{ Close: 'Yopish', Previous: 'Oldingi', Next: 'Keyingi' }}
      carousel={{ finite: true }}
      render={items.length > 1 ? undefined : { buttonPrev: () => null, buttonNext: () => null }}
    />
  );
}
