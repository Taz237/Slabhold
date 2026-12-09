"use client";

import { useSmallAvatar } from "@/components/use-small-avatar";

/** A list-size avatar <img>: the small copy when there is one, the full picture when not. */
export function SmallAvatarImg({
  image,
  className,
  onBroken,
}: {
  image: string;
  className: string;
  onBroken?: () => void;
}) {
  const { src, watch, onError } = useSmallAvatar(image, true, onBroken);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- collector avatars are already hosted urls
    <img
      ref={watch}
      src={src ?? image}
      alt=""
      loading="lazy"
      decoding="async"
      onError={onError}
      className={className}
    />
  );
}
