import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";

/**
 * The link preview for slabhold.app (Home and /welcome): the logo and the
 * headline on the left, the landing hero's two real card photos on the right.
 * Everything that matters stays inside the middle 1100x580 of the 1200x630
 * canvas, so a cropped preview loses nothing.
 */

/** The words drawn in the image. */
export const HOME_OG_COPY = {
  wordmark: "Slabhold",
  headline: "The sports card",
  accent: "timeline.",
  sub: "Post your cards. Talk cards with collectors.",
  site: "slabhold.app",
} as const;

/** The landing hero's own photos (see public/landing/README.md). Real cards, used as supplied. */
export const HOME_OG_PHOTOS = {
  card: "public/landing/hero-card.jpg",
  slab: "public/landing/puka-nacua-psa10-slab.webp",
} as const;

/**
 * The same slab photo as a PNG, 320px wide. The image renderer can't read
 * WebP, and the landing page's file must stay as supplied, so this copy sits
 * beside the fonts. Remake it from the WebP if that photo ever changes.
 */
export const HOME_OG_SLAB_PNG = "assets/og/home-slab.png";

const INK = "#F4F4F5";
const MUTED = "#C9C5D6";
const ACCENT = "#A78BFA";

function dataUrl(bytes: Buffer, mime: string): string {
  return `data:${mime};base64,${bytes.toString("base64")}`;
}

/**
 * Read once per server. A missing file throws, and the caller draws the plain
 * image instead. Each path is written out in full so the deploy bundles
 * exactly these three files with the image routes.
 */
let sources: { icon: string; card: string; slab: string } | null = null;

function homeOgSources() {
  sources ??= {
    icon: dataUrl(readFileSync(join(process.cwd(), "app/apple-icon.png")), "image/png"),
    card: dataUrl(readFileSync(join(process.cwd(), "public/landing/hero-card.jpg")), "image/jpeg"),
    slab: dataUrl(readFileSync(join(process.cwd(), "assets/og/home-slab.png")), "image/png"),
  };
  return sources;
}

// The card in its one-touch, behind and to the left; the slab in front, to the right.
const CARD = { width: 252, height: 390, left: 680, top: 84, turn: -7 };
const SLAB = { width: 240, height: 403, left: 868, top: 142, turn: 5 };

export function homeOgNode(): ReactNode {
  const { icon, card, slab } = homeOgSources();
  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        width: 1200,
        height: 630,
        backgroundColor: "#07050D",
        // One soft purple glow behind the cards. A gradient, not a filter.
        backgroundImage:
          "radial-gradient(circle at 904px 316px, rgba(124, 58, 237, 0.5) 0px, rgba(124, 58, 237, 0.16) 280px, rgba(124, 58, 237, 0) 520px)",
        color: INK,
        fontFamily: "Geist",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          width: 660,
          height: 630,
          padding: "64px 0 64px 72px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={icon} alt="" width={72} height={72} style={{ borderRadius: 18 }} />
          <div style={{ display: "flex", marginLeft: 20, fontSize: 44, fontWeight: 700, letterSpacing: -1 }}>
            {HOME_OG_COPY.wordmark}
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: 70, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2 }}>
            {HOME_OG_COPY.headline}
          </div>
          <div style={{ display: "flex", fontSize: 70, fontWeight: 700, lineHeight: 1.08, letterSpacing: -2, color: ACCENT }}>
            {HOME_OG_COPY.accent}
          </div>
          <div style={{ display: "flex", marginTop: 28, width: 460, fontSize: 34, lineHeight: 1.3, color: MUTED }}>
            {HOME_OG_COPY.sub}
          </div>
        </div>
        <div style={{ display: "flex", fontSize: 34, fontWeight: 700, color: ACCENT }}>{HOME_OG_COPY.site}</div>
      </div>
      <div
        style={{
          position: "absolute",
          display: "flex",
          left: CARD.left,
          top: CARD.top,
          width: CARD.width,
          height: CARD.height,
          borderRadius: 14,
          overflow: "hidden",
          transform: `rotate(${CARD.turn}deg)`,
          boxShadow: "0 28px 56px rgba(0, 0, 0, 0.6)",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={card} alt="" width={CARD.width} height={CARD.height} />
      </div>
      <div
        style={{
          position: "absolute",
          display: "flex",
          left: SLAB.left,
          top: SLAB.top,
          width: SLAB.width,
          height: SLAB.height,
          borderRadius: 16,
          transform: `rotate(${SLAB.turn}deg)`,
          boxShadow: "0 28px 56px rgba(0, 0, 0, 0.6)",
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={slab} alt="" width={SLAB.width} height={SLAB.height} />
      </div>
    </div>
  );
}
