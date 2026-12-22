"use client";

import { useId } from "react";

export type SportKind = "football" | "basketball" | "baseball" | "hockey" | "soccer" | "cards";

/** Which object stands for a sport. Anything we don't draw gets a fan of cards. */
export function sportKind(sport: string): SportKind {
  const name = sport.trim().toLowerCase();
  if (/soccer|f[uú]tbol/.test(name)) return "soccer";
  if (/basketball|wnba/.test(name)) return "basketball";
  if (/football/.test(name)) return "football";
  if (/baseball/.test(name)) return "baseball";
  if (/hockey/.test(name)) return "hockey";
  return "cards";
}

/** One piece of gear per sport, drawn here: no leagues, teams or players. */
export function SportObject({ kind, className = "" }: { kind: SportKind; className?: string }) {
  const id = useId();
  const fill = `url(#${id}-body)`;
  const clip = `url(#${id}-clip)`;
  return (
    <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" className={className}>
      {kind === "football" ? (
        <g transform="rotate(-32 60 60)">
          <defs>
            <radialGradient id={`${id}-body`} cx="0.38" cy="0.28" r="0.8">
              <stop offset="0" stopColor="#B8693A" />
              <stop offset="0.55" stopColor="#8A4522" />
              <stop offset="1" stopColor="#552610" />
            </radialGradient>
            <clipPath id={`${id}-clip`}>
              <path d="M4 60C18 34 38 26 60 26s42 8 56 34C102 86 82 94 60 94S18 86 4 60Z" />
            </clipPath>
          </defs>
          <path d="M4 60C18 34 38 26 60 26s42 8 56 34C102 86 82 94 60 94S18 86 4 60Z" fill={fill} />
          <g clipPath={clip} fill="none" stroke="#F1ECE4" strokeWidth="6">
            <path d="M27 20c7 26 7 54 0 80" />
            <path d="M93 20c-7 26-7 54 0 80" />
          </g>
          <path d="M8 60h104" stroke="#3F1B0A" strokeOpacity="0.5" strokeWidth="1.5" />
          <g stroke="#F7F4EE" strokeLinecap="round">
            <path d="M42 52h36" strokeWidth="3.5" />
            <path d="M46 46v12M54 46v12M62 46v12M70 46v12M76 46v12" strokeWidth="3" />
          </g>
        </g>
      ) : null}
      {kind === "basketball" ? (
        <>
          <defs>
            <radialGradient id={`${id}-body`} cx="0.35" cy="0.28" r="0.85">
              <stop offset="0" stopColor="#F2985A" />
              <stop offset="0.55" stopColor="#D96A24" />
              <stop offset="1" stopColor="#8F3E0F" />
            </radialGradient>
            <clipPath id={`${id}-clip`}>
              <circle cx="60" cy="60" r="50" />
            </clipPath>
          </defs>
          <circle cx="60" cy="60" r="50" fill={fill} />
          <g clipPath={clip} fill="none" stroke="#2A1408" strokeWidth="3" transform="rotate(-18 60 60)">
            <path d="M60 6v108M6 60h108" />
            <path d="M22 18c20 24 20 60 0 84M98 18c-20 24-20 60 0 84" />
          </g>
        </>
      ) : null}
      {kind === "baseball" ? (
        <>
          <defs>
            <radialGradient id={`${id}-body`} cx="0.36" cy="0.28" r="0.85">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="0.6" stopColor="#EFEBE2" />
              <stop offset="1" stopColor="#B9B2A4" />
            </radialGradient>
            <clipPath id={`${id}-clip`}>
              <circle cx="60" cy="60" r="50" />
            </clipPath>
          </defs>
          <circle cx="60" cy="60" r="50" fill={fill} />
          <g clipPath={clip} fill="none" transform="rotate(-20 60 60)">
            <path d="M24 8c22 32 22 72 0 104M96 8c-22 32-22 72 0 104" stroke="#C9C2B4" strokeWidth="1.5" />
            <path d="M24 8c22 32 22 72 0 104M96 8c-22 32-22 72 0 104" stroke="#C4342B" strokeWidth="9" strokeDasharray="2 6" />
          </g>
        </>
      ) : null}
      {kind === "hockey" ? (
        <g transform="rotate(-14 60 60)">
          <defs>
            <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0" stopColor="#3A3A40" />
              <stop offset="0.4" stopColor="#1E1E22" />
              <stop offset="1" stopColor="#0E0E11" />
            </linearGradient>
          </defs>
          <path d="M8 50v24c0 13 23 24 52 24s52-11 52-24V50Z" fill={fill} />
          <path d="M14 66v16M22 71v17M31 75v17M41 78v17M51 79v18M61 80v18M71 79v18M81 77v17M91 74v17M100 70v16M107 65v15" stroke="#FFFFFF" strokeOpacity="0.14" strokeWidth="2" />
          <ellipse cx="60" cy="50" rx="52" ry="24" fill="#2B2B31" />
          <ellipse cx="60" cy="50" rx="51" ry="23" fill="none" stroke="#FFFFFF" strokeOpacity="0.22" strokeWidth="1.5" />
          <ellipse cx="60" cy="50" rx="36" ry="15" fill="none" stroke="#FFFFFF" strokeOpacity="0.1" strokeWidth="1.5" />
        </g>
      ) : null}
      {kind === "soccer" ? (
        <>
          <defs>
            <radialGradient id={`${id}-body`} cx="0.36" cy="0.28" r="0.85">
              <stop offset="0" stopColor="#FFFFFF" />
              <stop offset="0.6" stopColor="#ECECEF" />
              <stop offset="1" stopColor="#A8A8B0" />
            </radialGradient>
            <clipPath id={`${id}-clip`}>
              <circle cx="60" cy="60" r="50" />
            </clipPath>
          </defs>
          <circle cx="60" cy="60" r="50" fill={fill} />
          <g clipPath={clip} transform="rotate(10 60 60)">
            <g fill="#1C1C21">
              <path d="M60 42l17 12.4-6.5 20h-21l-6.5-20Z" />
              <path d="M60 6l14 9-6 13H52l-6-13Z" />
              <path d="M114 44l-2 20-15 2-8-15 11-12Z" />
              <path d="M6 44l2 20 15 2 8-15-11-12Z" />
              <path d="M94 104l-17 8-9-11 9-14 15 2Z" />
              <path d="M26 104l17 8 9-11-9-14-15 2Z" />
            </g>
            <g stroke="#1C1C21" strokeWidth="2" strokeOpacity="0.75">
              <path d="M60 42V28M77 54.4l12-3.4M70.5 74.4l6.5 12.6M49.5 74.4L43 87M43 54.4L31 51M68 28l22 11M52 28L30 39M97 66l-5 23M23 66l5 23M68 101H52" />
            </g>
          </g>
        </>
      ) : null}
      {kind === "cards" ? (
        <g stroke="#FFFFFF" strokeWidth="2.5">
          <rect x="34" y="24" width="50" height="70" rx="5" fill="#A1A1AA" transform="rotate(-18 60 100)" />
          <rect x="34" y="20" width="50" height="70" rx="5" fill="#A78BFA" transform="rotate(0 60 100)" />
          <rect x="34" y="24" width="50" height="70" rx="5" fill="#5B21B6" transform="rotate(18 60 100)" />
        </g>
      ) : null}
    </svg>
  );
}
