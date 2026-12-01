"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Heart, X } from "lucide-react";
import { Badge } from "@/components/badges/badge";
import { CardSlabArt } from "@/components/card-slab-art";
import { ValueChart } from "@/components/charts/value-chart";
import { SAMPLE_SLABS } from "@/components/landing/sample-cards";
import { EASE, canAnimate, countUp, dollars } from "@/components/landing/showcase/motion";
import {
  SAMPLE_ACCOUNTS_LABEL,
  SAMPLE_ACCOUNTS_NOTE,
  SAMPLE_ALERTS,
  SAMPLE_POSTS,
  avatarSrc,
  sampleValueLine,
} from "@/components/landing/showcase/sample-data";
import { BADGE_TIERS, TIER_LABELS } from "@/lib/badges/config";
import { bump, pauseWhenHidden, sparks, tiltAndGlint } from "./effects";

/*
 * The intro's five visuals. Each plays its entrance on mount when `motion`
 * is true; with reduced motion each draws its final frame and nothing moves.
 * Screen 2 is a real card with no prices. Every other number and name is
 * sample data, and the personas are sample accounts.
 */

const NO_PHOTO = { kind: "none" } as const;
const noop = () => {};

/**
 * Screen 2 is the app's own Scan screen drawn at phone size (390 wide) and scaled down to fit,
 * so every size and gap keeps the real screen's proportions.
 */
const SCAN_SCREEN = { width: 390, height: 744 } as const;
const SCAN_SCALE = 0.58;
const SCAN_WIDTH = Math.round(SCAN_SCREEN.width * SCAN_SCALE);
const SCAN_HEIGHT = Math.round(SCAN_SCREEN.height * SCAN_SCALE);

/** The shape each screen's central object takes. The frame morphs between them. */
export const SCREEN_FRAMES: readonly { width: number; height: number; radius: number; visible: boolean }[] = [
  { width: 184, height: 260, radius: 16, visible: false },
  { width: SCAN_WIDTH, height: SCAN_HEIGHT, radius: 20, visible: true },
  { width: 320, height: 304, radius: 20, visible: true },
  { width: 216, height: 232, radius: 16, visible: false },
  { width: 328, height: 304, radius: 24, visible: false },
];

function SampleNote() {
  return (
    <p className="mt-4 flex items-center justify-center gap-2">
      <span className="inline-flex h-6 items-center rounded-full border border-white/15 px-2 font-mono text-11 font-medium text-zinc-300">
        Sample
      </span>
      <span className="text-13 text-zinc-500">{SAMPLE_ACCOUNTS_NOTE}</span>
    </p>
  );
}

/** 1. A graded slab assembles from flying squares, then tilts with a glint. */
export function WelcomeVisual({ motion }: { motion: boolean }) {
  const tilt = useRef<HTMLDivElement>(null);
  const glint = useRef<HTMLSpanElement>(null);
  const slab = useRef<HTMLDivElement>(null);
  const squares = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motion || !canAnimate(slab.current)) return;
    const running: Animation[] = [];
    [...(squares.current?.children ?? [])].forEach((square, index) => {
      const col = index % 3;
      const row = Math.floor(index / 3);
      const fromX = (col - 1) * 150 + (row % 2 ? 40 : -40);
      const fromY = (row - 1.5) * 140 + (col % 2 ? -60 : 60);
      running.push(
        (square as HTMLElement).animate(
          [
            { transform: `translate(${fromX}px, ${fromY}px) rotate(${(index % 4) * 45 - 60}deg) scale(0.4)`, opacity: 0 },
            { transform: "translate(0, 0) rotate(0) scale(1)", opacity: 1, offset: 0.7 },
            { transform: "translate(0, 0) rotate(0) scale(1)", opacity: 0 },
          ],
          { duration: 900, delay: index * 30, easing: EASE, fill: "both" },
        ),
      );
    });
    running.push(
      slab.current!.animate(
        [
          { opacity: 0, transform: "scale(0.94)" },
          { opacity: 1, transform: "scale(1)" },
        ],
        { duration: 400, delay: 650, easing: EASE, fill: "backwards" },
      ),
    );
    let loops: Animation[] = [];
    const timer = window.setTimeout(() => {
      loops = tiltAndGlint(tilt.current, glint.current);
    }, 1050);
    const stopPause = pauseWhenHidden(() => loops);
    return () => {
      window.clearTimeout(timer);
      stopPause();
      for (const animation of [...running, ...loops]) animation.cancel();
    };
  }, [motion]);

  return (
    <div className="relative w-[184px] [perspective:900px]">
      <div ref={tilt} className="relative [transform-style:preserve-3d]">
        <div ref={slab}>
          <CardSlabArt card={SAMPLE_SLABS[0]} label="sample" index={9} source={NO_PHOTO} status="loading" onStatus={noop} sizes="184px" />
        </div>
        {motion ? (
          <span aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[14px]">
            <span
              ref={glint}
              className="absolute inset-0 -translate-x-full bg-[linear-gradient(105deg,transparent_35%,rgb(255_255_255/0.22)_50%,transparent_65%)]"
            />
          </span>
        ) : null}
      </div>
      {motion ? (
        <div ref={squares} aria-hidden className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-4 gap-1">
          {Array.from({ length: 12 }, (_, index) => (
            <span
              key={index}
              className={`rounded-[4px] opacity-0 ${index % 3 === 1 ? "bg-[#7C3AED]" : index % 2 ? "bg-[#A78BFA]/60" : "bg-white/20"}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * The scanned card: the PSA 10 slab from the welcome hero (lib/landing/media.ts HERO_SLAB_FILE), a
 * team member's own 2023 Donruss Optic Puka Nacua Stars #238, used with their OK. The same file,
 * shown whole: never cropped, framed or re-encoded (public/landing/README.md).
 */
const SCAN_SLAB = { src: "/landing/puka-nacua-psa10-slab.webp", width: 720, height: 1209 } as const;

/** components/scan/scan-hub.tsx FRAME_CORNERS, as they are. */
const SCAN_FRAME_CORNERS = [
  "top-0 left-0 rounded-tl-[1.75rem] border-t-2 border-l-2",
  "top-0 right-0 rounded-tr-[1.75rem] border-t-2 border-r-2",
  "bottom-0 left-0 rounded-bl-[1.75rem] border-b-2 border-l-2",
  "right-0 bottom-0 rounded-br-[1.75rem] border-r-2 border-b-2",
] as const;

/** The band of light the scan page's frame and the sheet's hero card both use, played once. */
const SCAN_SWEEP =
  "absolute -inset-y-[10%] left-0 w-[42%] bg-gradient-to-r from-transparent via-white/40 to-transparent opacity-0 mix-blend-screen animate-[reveal-sweep-final_900ms_cubic-bezier(0.22,1,0.36,1)_both]";

/** components/scan/sheet-parts.tsx heroTag. */
const SCAN_TAG = "inline-flex h-7 items-center rounded-full px-3 font-mono text-xs font-medium tabular-nums";

/** When each beat starts: the card slides in, the sweep crosses it, the sheet comes up, its card shines. */
const SCAN_BEATS = { card: 300, sweep: 900, sheet: 1900, shine: 2500 } as const;

/**
 * 2. Scan: the card slides into the scan page's frame, a band of light crosses it, and the
 * "Your card" sheet slides up over it.
 *
 * The markup and classes are the live ones, in their dark form (the intro is always dark, and the
 * app's `dark:` classes follow the phone's setting): the frame from components/scan/scan-hub.tsx
 * ScanFrame, the sheet from components/scan/sheet-parts.tsx SheetFrame ("scene") and CardHero, the
 * value card, sale rows and Add bar from components/scan/comp-sheet.tsx. Copied, not imported: the
 * real sheet is a full-screen dialog with live buttons that prices from a lookup.
 *
 * The repo holds no sold prices for this card, so the sale rows are drawn empty: no dates and no
 * dollar amounts. Nothing here is a control: it is one picture.
 */
export function ScanVisual({ motion }: { motion: boolean }) {
  const slab = useRef<HTMLImageElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motion || !canAnimate(slab.current) || !canAnimate(sheet.current)) return;
    const running: Animation[] = [
      slab.current.animate(
        [
          { transform: "translateY(110%)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        { duration: 520, delay: SCAN_BEATS.card, easing: EASE, fill: "backwards" },
      ),
      sheet.current.animate([{ transform: "translateY(100%)" }, { transform: "translateY(0)" }], {
        duration: 520,
        delay: SCAN_BEATS.sheet,
        easing: EASE,
        fill: "backwards",
      }),
    ];
    if (canAnimate(scrim.current)) {
      running.push(scrim.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: SCAN_BEATS.sheet, easing: EASE, fill: "backwards" }));
    }
    return () => {
      for (const animation of running) animation.cancel();
    };
  }, [motion]);

  const photo = (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={SCAN_SLAB.src} alt="" width={SCAN_SLAB.width} height={SCAN_SLAB.height} decoding="async" draggable={false} className="h-full w-full object-contain" />
  );

  return (
    <div
      role="img"
      aria-label="A PSA 10 Puka Nacua card in the scanner frame, with the Your card sheet open over it"
      className="relative h-full w-full overflow-hidden rounded-[20px] bg-[#09090B] ring-1 ring-white/10 ring-inset"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute top-0 left-0 origin-top-left select-none"
        style={{ width: SCAN_SCREEN.width, height: SCAN_SCREEN.height, transform: `scale(${SCAN_SCALE})` }}
      >
        {/* The Scan page's frame, with the card in it. */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative flex w-full justify-center">
            <div
              data-frame-glow
              className="absolute top-1/2 left-1/2 aspect-square h-[125%] max-w-full -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(124,58,237,0.5),rgba(91,33,182,0.2)_55%,transparent)] blur-2xl"
            />
            <div data-scan-frame className="relative aspect-[5/7] h-[22rem]">
              <div className="absolute inset-3 overflow-hidden rounded-2xl bg-gradient-to-b from-white/[0.09] to-white/[0.03] shadow-[0_24px_48px_-12px_rgba(9,9,11,0.6)] ring-1 ring-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  ref={slab}
                  src={SCAN_SLAB.src}
                  alt=""
                  width={SCAN_SLAB.width}
                  height={SCAN_SLAB.height}
                  decoding="async"
                  draggable={false}
                  className="h-full w-full object-contain p-2"
                />
                {motion ? <div data-frame-sweep className={SCAN_SWEEP} style={{ animationDelay: `${SCAN_BEATS.sweep}ms` }} /> : null}
              </div>
              {SCAN_FRAME_CORNERS.map((corner) => (
                <span key={corner} data-frame-corner className={`absolute size-9 border-[#A78BFA] ${corner}`} />
              ))}
              <span className="absolute inset-x-6 top-1/2 h-px -translate-y-1/2 bg-gradient-to-r from-transparent via-[#A78BFA]/70 to-transparent" />
            </div>
          </div>
        </div>

        {/* The result sheet over it. */}
        <div ref={scrim} className="absolute inset-0 bg-zinc-950/70 backdrop-blur-xl" />
        <div
          ref={sheet}
          data-scan-sheet
          className="absolute inset-x-0 bottom-0 flex h-[94%] flex-col overflow-hidden rounded-t-[28px] border border-white/10 bg-[#09090B] shadow-[0_-16px_48px_rgba(9,9,11,0.4)]"
        >
          <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-white/20" />
          <div className="flex shrink-0 items-center justify-between gap-2 pt-2 pr-2 pl-5">
            <p className="text-13 font-medium text-zinc-400">Your card</p>
            <span className="inline-flex size-11 items-center justify-center rounded-full text-zinc-400">
              <X className="size-5" />
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden px-5 pt-2 pb-4">
            <div className="space-y-6">
              <div>
                <div data-slot="card-hero" className="relative flex justify-center pt-2 pb-2">
                  <div
                    data-hero-glow
                    className="absolute top-1/2 left-1/2 aspect-square w-[80%] max-w-[22rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgba(124,58,237,0.6),rgba(91,33,182,0.24)_55%,transparent)] blur-2xl"
                  />
                  <div data-hero-card className="relative aspect-[5/7] w-[45%] max-w-[13rem]">
                    {photo}
                    {motion ? (
                      <div className="absolute inset-0 overflow-hidden rounded-2xl">
                        <div data-hero-shine className={SCAN_SWEEP} style={{ animationDelay: `${SCAN_BEATS.shine}ms` }} />
                      </div>
                    ) : null}
                  </div>
                </div>
                <div data-slot="card-name" className="mt-4 flex flex-col items-center text-center">
                  <p data-slot="player" className="text-[1.75rem] leading-8 font-semibold tracking-tight text-balance text-zinc-100">
                    Puka Nacua
                  </p>
                  <p className="mt-2 text-15 leading-5 text-balance text-zinc-400">
                    2023 Donruss Optic <span className="font-mono tabular-nums">#238</span>
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <span className={`${SCAN_TAG} text-zinc-100 ring-1 ring-white/20 ring-inset`}>PSA 10</span>
                    <span className={`${SCAN_TAG} bg-white/[0.06] text-zinc-300`}>RC</span>
                  </div>
                </div>
              </div>

              <div data-slot="value-card" className="rounded-3xl bg-white/[0.035] p-6 ring-1 ring-white/10 ring-inset">
                <p className="text-13 font-medium text-zinc-400">
                  Last sales<span> · Stars</span>
                </p>
                <ul className="mt-2 divide-y divide-white/[0.06]">
                  {[0, 1, 2].map((row) => (
                    <li data-slot="sale-row" key={row} className="flex min-h-11 items-center justify-between gap-4 text-sm">
                      <span className="h-3 w-12 rounded-md bg-white/10" />
                      <span className="h-3 w-16 rounded-md bg-white/[0.14]" />
                    </li>
                  ))}
                </ul>
                <p data-slot="credit" className="mt-4 text-xs leading-4 text-zinc-400">
                  Recent sold prices via Trawl
                </p>
              </div>
            </div>
          </div>
          <div data-slot="add-bar" className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#09090B] from-70% to-transparent px-5 pt-6 pb-4">
            <span className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-violet-600 px-6 text-15 font-semibold text-white shadow-[0_12px_28px_-12px_rgba(124,58,237,0.7)]">
              Add to my collection
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * One straight brand slab: a black case, a purple label and the star from the
 * app icon. The glow breathes and a light sweep crosses it, CSS loops that run
 * only with motion (globals.css also turns them off for reduced motion).
 */
function CollectionSlab({ motion }: { motion: boolean }) {
  return (
    <div data-slab="" aria-hidden="true" className="absolute top-[2px] left-[14px] h-[84px] w-[60px]">
      <span
        className={`collection-slab-glow pointer-events-none absolute inset-1 rounded-[10px] bg-[#7C3AED] opacity-40 blur-[14px] ${motion ? "collection-slab-glow-pulse" : ""}`}
      />
      <div className="relative flex h-full w-full flex-col gap-[3px] overflow-hidden rounded-[8px] border border-white/15 bg-[#09090B] p-[3px]">
        <p className="flex h-[21px] shrink-0 items-center justify-center rounded-[4px] bg-[#7C3AED] text-center text-[8px] leading-[9px] font-semibold tracking-[-0.02em] text-white">
          YOUR COLLECTION
        </p>
        <div className="flex flex-1 items-center justify-center rounded-[4px] border border-white/[0.06] bg-[#18181B]">
          <svg viewBox="11.2 14 9.6 9.2" width="26" height="25" fill="#7C3AED">
            <path d="M16 14.5 17.09 17.55 20.33 17.64 17.76 19.62 18.67 22.73 16 20.9 13.33 22.73 14.24 19.62 11.67 17.64 14.91 17.55Z" />
          </svg>
        </div>
        <span className="pointer-events-none absolute inset-0 bg-[linear-gradient(135deg,transparent_38%,rgb(255_255_255/0.1)_50%,transparent_62%)]" />
        {motion ? (
          <span className="collection-slab-sweep pointer-events-none absolute inset-0 bg-[linear-gradient(105deg,transparent_30%,rgb(255_255_255/0.18)_50%,transparent_70%)]" />
        ) : null}
      </div>
    </div>
  );
}

/** 3. The collection: one slab rises in, the box bumps, and the real chart draws in. */
export function CollectionVisual({ motion }: { motion: boolean }) {
  const stack = useRef<HTMLDivElement>(null);
  const spark = useRef<HTMLSpanElement>(null);
  const value = useRef<HTMLSpanElement>(null);
  const [points] = useState(() => sampleValueLine());
  const last = points[points.length - 1].value;

  useEffect(() => {
    if (!motion || !canAnimate(stack.current)) return;
    const running: Animation[] = [];
    const timers: number[] = [];
    const slab = stack.current!.querySelector("[data-slab]");
    if (canAnimate(slab)) {
      // Rises in straight, overshoots a touch and settles; the box answers with a bump and sparks.
      running.push(
        slab.animate(
          [
            { transform: "translateY(200px)", opacity: 0 },
            { transform: "translateY(-6px)", opacity: 1, offset: 0.75 },
            { transform: "translateY(0)", opacity: 1 },
          ],
          { duration: 520, delay: 300, easing: EASE, fill: "backwards" },
        ),
      );
      timers.push(window.setTimeout(() => bump(stack.current), 720));
      timers.push(window.setTimeout(() => sparks(spark.current), 720));
    }
    // The chart draws itself in (400ms) the first time it is on screen; the value counts up with it.
    const cancelCount = countUp(value.current, points[0].value, last, { duration: 400, delay: 0 });
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
      for (const animation of running) animation.cancel();
      cancelCount();
    };
  }, [motion, points, last]);

  return (
    <div className="flex h-full w-full flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-13 leading-5 text-zinc-400">Collection value</p>
          <p className="text-[2.125rem] leading-10 font-semibold tracking-tight text-white tabular-nums">
            <span ref={value}>{dollars(last)}</span>
          </p>
          <p className="text-sm font-semibold text-[#A78BFA] tabular-nums">+$38 · 10.2%</p>
        </div>
        <div ref={stack} className="relative mr-2 h-[88px] w-[88px] shrink-0">
          <CollectionSlab motion={motion} />
          <span ref={spark} aria-hidden className="pointer-events-none absolute top-1/2 left-1/2" />
        </div>
      </div>
      <div className="mt-auto">
        <ValueChart points={points} tone="accent" height={150} minimal ariaLabel="Sample collection value, up $38 in 90 days" />
      </div>
    </div>
  );
}

type FlowItem = { id: string; kind: "post" } | { id: string; kind: "badge"; tier: (typeof BADGE_TIERS)[number] };

const FLOW_ITEMS: readonly FlowItem[] = [
  { id: "post", kind: "post" },
  ...BADGE_TIERS.map((tier) => ({ id: tier, kind: "badge" as const, tier })),
];

function flowStyle(offset: number): CSSProperties {
  const side = Math.sign(offset);
  const far = Math.abs(offset);
  return {
    transform: `translate(-50%, -50%) translateX(${offset * 92}px) translateZ(${-far * 120}px) rotateY(${-side * 38}deg) scale(${far ? 0.78 : 1})`,
    opacity: far > 2 ? 0 : far ? 0.55 : 1,
    filter: far ? "blur(2px)" : "none",
    zIndex: 10 - far,
  };
}

/** 4. Cover flow: a sample post and the six real badges, the centre one tilting. */
export function SocialVisual({ motion }: { motion: boolean }) {
  const [center, setCenter] = useState(0);
  const tilt = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!motion) return;
    let hidden = false;
    const onVisibility = () => (hidden = document.visibilityState === "hidden");
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => {
      if (!hidden) setCenter((current) => (current + 1) % FLOW_ITEMS.length);
    }, 1700);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [motion]);

  useEffect(() => {
    if (!motion || !canAnimate(tilt.current)) return;
    const loop = tilt.current.animate([{ transform: "rotateY(-10deg)" }, { transform: "rotateY(10deg)" }], {
      duration: 1700,
      iterations: Infinity,
      direction: "alternate",
      easing: EASE,
    });
    const stop = pauseWhenHidden(() => [loop]);
    return () => {
      stop();
      loop.cancel();
    };
  }, [motion, center]);

  const post = SAMPLE_POSTS[0];
  return (
    <div className="w-full min-w-0">
      <div
        role="region"
        aria-label={SAMPLE_ACCOUNTS_LABEL}
        className="relative h-[232px] w-full [perspective:900px] [transform-style:preserve-3d]"
      >
        {FLOW_ITEMS.map((item, index) => {
          const offset = index - center;
          const wrapped = offset > FLOW_ITEMS.length / 2 ? offset - FLOW_ITEMS.length : offset < -FLOW_ITEMS.length / 2 ? offset + FLOW_ITEMS.length : offset;
          return (
            <div
              key={item.id}
              aria-hidden={wrapped !== 0 || undefined}
              className="absolute top-1/2 left-1/2 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
              style={flowStyle(wrapped)}
            >
              <div ref={wrapped === 0 ? tilt : undefined}>
                {item.kind === "post" ? (
                  <article className="w-[216px] rounded-2xl border border-white/10 bg-[#18181B] p-3 text-left">
                    <div className="flex items-center gap-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={avatarSrc(post.persona)}
                        alt=""
                        width={32}
                        height={32}
                        decoding="async"
                        draggable={false}
                        className="h-8 w-8 shrink-0 rounded-full bg-zinc-800 object-cover"
                      />
                      <p className="min-w-0 text-13 leading-4">
                        <span className="block truncate font-semibold text-zinc-100">{post.persona.name}</span>
                        <span className="block truncate text-zinc-500">@{post.persona.handle}</span>
                      </p>
                    </div>
                    <p className="mt-2 text-14 leading-5 text-zinc-100">{post.body}</p>
                    <div className="mt-2 flex items-center gap-3">
                      <div className="w-11 shrink-0">
                        {/* A team member's own card on Jake's kitchen-table post, used with their OK. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/landing/kitchen-table-card.webp" alt="Numbered patch card in a top-loader" width={300} height={420} loading="lazy" decoding="async" draggable={false} className="aspect-[5/7] w-11 rounded-md border border-white/10 object-cover" />
                      </div>
                      <span className="flex items-center gap-1.5 text-13 text-zinc-500 tabular-nums">
                        <Heart aria-hidden size={16} strokeWidth={1.5} />
                        {post.likes}
                      </span>
                    </div>
                  </article>
                ) : (
                  <div className="flex h-[200px] w-[160px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#18181B]">
                    <Badge category="collector" tier={item.tier} size={104} animate={item.tier === "legendary"} label="" />
                    <span className="text-15 font-semibold text-zinc-100">{TIER_LABELS[item.tier]}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <SampleNote />
    </div>
  );
}

/** 5. Alerts: banners drop in one by one and the red count pops each time. */
export function AlertsVisual({ motion }: { motion: boolean }) {
  const [shown, setShown] = useState(motion ? 0 : SAMPLE_ALERTS.length);
  const count = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!motion) return;
    const timers = SAMPLE_ALERTS.map((_, index) => window.setTimeout(() => setShown(index + 1), 400 + index * 700));
    return () => {
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [motion]);

  useEffect(() => {
    if (!motion || shown === 0 || !canAnimate(count.current)) return;
    count.current.animate([{ transform: "scale(0.6)" }, { transform: "scale(1.2)", offset: 0.6 }, { transform: "scale(1)" }], {
      duration: 320,
      easing: EASE,
    });
  }, [motion, shown]);

  const banners = SAMPLE_ALERTS.slice(0, shown).reverse();
  return (
    <div className="flex w-full min-w-0 flex-col items-center">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" width={64} height={64} decoding="async" draggable={false} className="h-16 w-16 rounded-[16px]" />
        <span
          ref={count}
          aria-hidden={shown === 0 || undefined}
          className={`absolute -top-2 -right-2 grid h-6 min-w-6 place-items-center rounded-full bg-[#E5484D] px-1.5 text-13 font-semibold text-white tabular-nums ring-2 ring-[#09090B] ${
            shown === 0 ? "opacity-0" : ""
          }`}
        >
          {shown}
        </span>
      </div>
      <ul role="region" aria-label={SAMPLE_ACCOUNTS_LABEL} className="mt-5 flex h-[264px] w-full flex-col gap-2">
        {banners.map((alert) => (
          <li
            key={alert.id}
            ref={(node) => {
              if (!node || !motion || !canAnimate(node) || node.dataset.in) return;
              node.dataset.in = "1";
              node.animate(
                [
                  { transform: "translateY(-32px)", opacity: 0 },
                  { transform: "translateY(4px)", opacity: 1, offset: 0.7 },
                  { transform: "translateY(0)", opacity: 1 },
                ],
                { duration: 420, easing: EASE },
              );
            }}
            className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#18181B] p-3"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={avatarSrc(alert.persona)}
              alt=""
              width={36}
              height={36}
              decoding="async"
              draggable={false}
              className="h-9 w-9 shrink-0 rounded-full bg-zinc-800 object-cover"
            />
            <div className="min-w-0 flex-1">
              <p className="flex justify-between text-12 leading-4 text-zinc-500">
                <span>Slabhold</span>
                <span>now</span>
              </p>
              <p className="truncate text-14 leading-5 text-zinc-100">
                <span className="font-semibold">{alert.persona.handle}</span> {alert.text}
              </p>
            </div>
          </li>
        ))}
      </ul>
      <SampleNote />
    </div>
  );
}
