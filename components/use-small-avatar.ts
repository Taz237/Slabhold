"use client";

import { useState } from "react";
import { avatarSrcFor } from "@/lib/social/avatar-sizes";

/**
 * The address a small avatar spot should draw, with its error handler.
 * Draws the small copy when the avatar has one. If that won't load, the full
 * photo gets its turn; if that won't either, `src` is null and the caller
 * shows its initials.
 */
export function useSmallAvatar(url: string | null | undefined, boxPx: number) {
  const [step, setStep] = useState<{ url: string; failed: "small" | "all" } | null>(null);
  if (!url) return { src: null, onError: () => {} };
  const failed = step?.url === url ? step.failed : null;
  const small = avatarSrcFor(url, boxPx);
  const src = failed === "all" ? null : failed === "small" ? url : small;
  const onError = () => setStep({ url, failed: src === url ? "all" : "small" });
  return { src, onError };
}
