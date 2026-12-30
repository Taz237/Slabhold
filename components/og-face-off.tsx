import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import { stripUnsupportedOgText } from "@/lib/og/safe-text";
import { callsOf, calledLine, cardOfTheDay, monthDay, weekday, winnerOf, type DayResults, type ResultPair } from "@/lib/face-off/results";
import { percents, PERCENT_FROM, shareOfA, type Side } from "@/lib/face-off/game";

/**
 * A finished day of Face-off as a picture: the link preview (1200x630) and the Story (1080x1920).
 * The same split floor as the game, with the purple on the card that won. No collector's name is
 * ever drawn. The Story made for a player says how many they called, and nothing else about them.
 */

const BG = "#09090B";
const FLOOR = "#18181B";
const FLOOR_2 = "#27272A";
const TEXT = "#F4F4F5";
const MUTED = "#A1A1AA";
const ACCENT = "#A78BFA";
const PURPLE = "#7C3AED";
const MONO = "Geist Mono";

const logoSrc = `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public/logo.svg")).toString("base64")}`;

/** Checked photos by card id. A card with none shows its name. */
export type FaceOffPhotos = ReadonlyMap<string, string>;

const figure = (pair: ResultPair, side: Side) => (pair.votes.a + pair.votes.b < PERCENT_FROM ? String(pair.votes[side]) : `${percents(pair.votes)[side]}%`);

function Photo({ pair, side, photos, width, height, radius }: { pair: ResultPair; side: Side; photos: FaceOffPhotos; width: number; height: number; radius: number }) {
  const card = pair[side];
  const src = photos.get(card.id);
  const lost = winnerOf(pair.votes) !== null && winnerOf(pair.votes) !== side;
  return (
    <div style={{ display: "flex", flexShrink: 0, width, height, borderRadius: radius, overflow: "hidden", backgroundColor: FLOOR_2, alignItems: "center", justifyContent: "center", position: "relative" }}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={width} height={height} style={{ width, height, objectFit: "contain" }} />
      ) : (
        <div style={{ display: "flex", padding: 8, fontSize: Math.max(14, width * 0.12), textAlign: "center", color: MUTED }}>{stripUnsupportedOgText(card.player)}</div>
      )}
      {/* Dimmed by a shade on top, not see-through: the seam behind would show. */}
      {lost ? <div style={{ display: "flex", position: "absolute", left: 0, top: 0, width, height, backgroundColor: "rgba(9,9,11,0.45)" }} /> : null}
    </div>
  );
}

/** The split floor: purple on the winner's side, the seam where the votes fell. */
function Floor({ pair, width, height, radius, children }: { pair: ResultPair; width: number; height: number; radius: number; children: ReactNode }) {
  const won = winnerOf(pair.votes);
  const seam = Math.round(width * Math.min(0.68, Math.max(0.32, shareOfA(pair.votes))));
  const lean = Math.round(height * 0.12);
  return (
    <div style={{ display: "flex", position: "relative", width, height, borderRadius: radius, overflow: "hidden", backgroundColor: won === "b" ? PURPLE : FLOOR_2 }}>
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ position: "absolute", left: 0, top: 0 }}>
        <polygon points={`0,0 ${seam + lean / 2},0 ${seam - lean / 2},${height} 0,${height}`} fill={won === "a" ? PURPLE : FLOOR} />
      </svg>
      {children}
    </div>
  );
}

function Brand({ size }: { size: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoSrc} alt="" width={size} height={size} />
      <div style={{ display: "flex", marginLeft: size * 0.36, fontFamily: MONO, fontSize: size * 0.58, color: MUTED }}>slabhold.app</div>
    </div>
  );
}

/** "I called 4 of 5", or the day when there are no calls to show. */
export function storyHeadline(results: DayResults): string {
  const { called, counted } = callsOf(results.matchups);
  // Called none: that's for them, not for a picture they're about to post.
  if (!results.viewerId || called === 0) return `${weekday(results.day)}'s winners`;
  return calledLine(called, counted).replace(/^You/, "I");
}

/** 1080x1920. Content stays out of the top and bottom 250px, where Instagram draws its own. */
export function faceOffStoryNode(results: DayResults, photos: FaceOffPhotos): ReactNode {
  const pairs = results.matchups.slice(0, 5);
  const row = { width: 936, height: 184 };
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 1080, height: 1920, padding: "270px 72px", backgroundColor: BG, color: TEXT, fontFamily: "Geist", justifyContent: "space-between" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontFamily: MONO, fontSize: 30, color: ACCENT }}>{`Face-off, ${monthDay(results.day)}`}</div>
        <div style={{ display: "flex", marginTop: 12, fontSize: 88, lineHeight: 1.05, fontWeight: 700, letterSpacing: -2.5 }}>{storyHeadline(results)}</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {pairs.map((pair) => (
          <Floor key={pair.id} pair={pair} {...row} radius={28}>
            <div style={{ display: "flex", width: "100%", height: "100%", padding: "0 22px", alignItems: "center", justifyContent: "space-between" }}>
              {(["a", "b"] as const).map((side) => (
                <div key={side} style={{ display: "flex", flexDirection: side === "a" ? "row" : "row-reverse", alignItems: "center", gap: 26 }}>
                  <Photo pair={pair} side={side} photos={photos} width={108} height={151} radius={12} />
                  <div style={{ display: "flex", fontFamily: MONO, fontSize: 52, color: winnerOf(pair.votes) === side ? "#FFFFFF" : MUTED }}>{figure(pair, side)}</div>
                </div>
              ))}
            </div>
          </Floor>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <Brand size={56} />
        <div style={{ display: "flex", fontSize: 32, color: TEXT }}>Which would you rather own?</div>
      </div>
    </div>
  );
}

/** 1200x630: the day's biggest win on the floor, the words beside it. */
export function faceOffPreviewNode(results: DayResults | null, photos: FaceOffPhotos): ReactNode {
  const top = results && cardOfTheDay(results.matchups);
  return (
    <div style={{ display: "flex", width: "100%", height: "100%", padding: 56, backgroundColor: BG, color: TEXT, fontFamily: "Geist", justifyContent: "space-between" }}>
      <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", width: top ? 460 : 900 }}>
        <Brand size={52} />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: MONO, fontSize: 24, color: ACCENT }}>{results ? `Face-off, ${monthDay(results.day)}` : "Face-off"}</div>
          <div style={{ display: "flex", marginTop: 12, fontSize: 64, lineHeight: 1.05, fontWeight: 700, letterSpacing: -2 }}>Which would you rather own?</div>
        </div>
      </div>
      {top ? (
        <Floor pair={top.pair} width={580} height={518} radius={32}>
          <div style={{ display: "flex", width: "100%", height: "100%", padding: 28, justifyContent: "space-between" }}>
            {(["a", "b"] as const).map((side) => (
              <div key={side} style={{ display: "flex", flexDirection: "column", justifyContent: "space-between", alignItems: side === "a" ? "flex-start" : "flex-end" }}>
                <Photo pair={top.pair} side={side} photos={photos} width={250} height={350} radius={18} />
                <div style={{ display: "flex", fontFamily: MONO, fontSize: 64, lineHeight: 1, color: top.side === side ? "#FFFFFF" : MUTED }}>{figure(top.pair, side)}</div>
              </div>
            ))}
          </div>
        </Floor>
      ) : null}
    </div>
  );
}
