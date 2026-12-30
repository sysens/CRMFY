import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ExternalLink, Loader2, Map as MapIcon, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ViewOnMapProps {
  locationName?: string;
  address?: string;
  mapImageUrl?: string;
  className?: string;
  isOutgoing?: boolean;
}

interface Coordinates {
  lat: number;
  lng: number;
}

function validCoordinates(lat: number, lng: number): Coordinates | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

function decodeLocationValue(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function extractCoordinates(value: string): Coordinates | null {
  const decoded = decodeLocationValue(value.trim());
  const coordinatePatterns = [
    /(?:[?&](?:q|query|ll|center)=|geo:|@)(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)/i,
    /^(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/,
  ];

  for (const pattern of coordinatePatterns) {
    const match = decoded.match(pattern);
    if (!match) continue;
    const lat = Number(match[1]);
    const lng = Number(match[2]);
    const coordinates = validCoordinates(lat, lng);
    if (coordinates) return coordinates;
  }

  return null;
}

function buildOpenMapUrl(address: string, coordinates: Coordinates | null): string {
  if (coordinates) {
    return `https://www.google.com/maps?q=${coordinates.lat},${coordinates.lng}`;
  }

  if (/^https?:\/\//i.test(address)) {
    return address;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

function buildEmbedMapUrl(address: string, coordinates: Coordinates | null): string {
  if (!coordinates) {
    return "";
  }

  const latDelta = 0.004;
  const lngDelta = 0.006;
  const minLng = coordinates.lng - lngDelta;
  const minLat = coordinates.lat - latDelta;
  const maxLng = coordinates.lng + lngDelta;
  const maxLat = coordinates.lat + latDelta;

  return [
    'https://www.openstreetmap.org/export/embed.html',
    `?bbox=${minLng},${minLat},${maxLng},${maxLat}`,
    '&layer=mapnik',
    `&marker=${coordinates.lat},${coordinates.lng}`,
  ].join('');
}

export const ViewOnMap: React.FC<ViewOnMapProps> = ({
  address = 'Boston Public Garden',
  className = '',
  isOutgoing = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMapLoaded, setIsMapLoaded] = useState(false);
  const coordinates = useMemo(() => extractCoordinates(address), [address]);
  const openMapUrl = useMemo(() => buildOpenMapUrl(address, coordinates), [address, coordinates]);
  const embedMapUrl = useMemo(() => buildEmbedMapUrl(address, coordinates), [address, coordinates]);

  const toggleOpen = () => {
    setIsOpen(!isOpen);
    if (isOpen) setIsMapLoaded(false);
  };

  const springConfig = {
    type: 'spring' as const,
    stiffness: 400,
    damping: 30,
    mass: 0.8,
  };

  return (
    <div className={cn('relative flex max-w-full items-center justify-center', className)}>
      <AnimatePresence mode="popLayout">
        {!isOpen ? (
          <motion.button
            type="button"
            key="button"
            layoutId="map-container"
            onClick={toggleOpen}
            className={cn(
              'group relative inline-flex h-12 min-w-[180px] cursor-pointer items-center justify-center gap-3 overflow-hidden rounded-full bg-neutral-950 px-5 text-white shadow-sm transition-colors duration-300 hover:bg-neutral-900',
              isOutgoing && 'shadow-none'
            )}
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            transition={springConfig}
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
          >
            <MapIcon className="h-5 w-5 text-neutral-200" />
            <span className="text-base font-semibold tracking-tight">
              Xaritada ko&apos;rish
            </span>
          </motion.button>
        ) : (
          <motion.div
            key="map"
            layoutId="map-container"
            className="relative aspect-square w-[min(calc(100vw-48px),380px)] overflow-hidden bg-neutral-200 shadow-lg transition-colors duration-300 dark:bg-neutral-900"
            style={{ borderRadius: 32 }}
            transition={springConfig}
          >
            <a
              href={openMapUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute left-3 top-3 z-50 inline-flex items-center gap-1 rounded-md bg-white/92 px-3 py-1.5 text-sm font-medium text-neutral-700 shadow-sm hover:bg-white"
            >
              Xaritada ochish
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.15 }}
              className="absolute inset-0 h-full w-full brightness-[1.02] contrast-[1.05] grayscale-[0.55] saturate-[0.9]"
            >
              {embedMapUrl ? (
                <iframe
                  title="Xarita"
                  width="100%"
                  height="100%"
                  style={{ border: 0 }}
                  src={embedMapUrl}
                  allowFullScreen
                  referrerPolicy="no-referrer-when-downgrade"
                  onLoad={() => setIsMapLoaded(true)}
                  className={`transition-opacity duration-700 ${isMapLoaded ? 'opacity-100' : 'opacity-0'}`}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-neutral-100 px-8 text-center dark:bg-neutral-900">
                  <a
                    href={openMapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-full bg-neutral-950 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-neutral-900"
                  >
                    <MapIcon className="h-5 w-5" />
                    Xaritada ko&apos;rish
                  </a>
                </div>
              )}
            </motion.div>

            {embedMapUrl && !isMapLoaded && (
              <div className="absolute inset-0 flex items-center justify-center bg-neutral-200 transition-colors dark:bg-neutral-900">
                <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
              </div>
            )}

            <motion.button
              type="button"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              onClick={toggleOpen}
              aria-label="Xaritani yopish"
              className="absolute top-4 right-4 z-50 flex h-10 w-10 items-center justify-center rounded-full bg-neutral-50 text-neutral-500 shadow-lg transition-all hover:bg-neutral-100 active:scale-90 sm:top-6 sm:right-6 sm:h-11 sm:w-11 dark:bg-neutral-800 dark:text-neutral-50 dark:hover:bg-neutral-700"
            >
              <X className="h-5 w-5 sm:h-6 sm:w-6" strokeWidth={3} />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
