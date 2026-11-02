"use client";

import * as React from "react";
import { ImageIcon } from "lucide-react";
import { cn } from "cn";

export interface FixtureImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  /** Extra classes for the neutral placeholder icon. */
  iconClassName?: string;
}

/**
 * Product image with a neutral placeholder.
 *
 * The image is always contained (never cropped) so the product aspect ratio is
 * preserved. When no image has been uploaded a quiet, non-photographic
 * placeholder is shown instead of a stock image.
 */
export function FixtureImage({
  src,
  alt,
  className,
  iconClassName,
}: FixtureImageProps) {
  const [errorSrc, setErrorSrc] = React.useState<string | null>(null);
  const hasError = src ? errorSrc === src : false;

  if (src && !hasError) {
    return (
      // Product images are user uploads / remote URLs and may be blob: URLs
      // from IndexedDB, so the Next.js image optimiser cannot handle them.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setErrorSrc(src)}
        className={cn("object-contain", className)}
      />
    );
  }

  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-md border border-dashed bg-muted/40 text-muted-foreground",
        className,
      )}
      aria-label={`${alt} — no product image`}
      role="img"
    >
      <ImageIcon className={cn("size-4 opacity-60", iconClassName)} aria-hidden />
    </div>
  );
}
