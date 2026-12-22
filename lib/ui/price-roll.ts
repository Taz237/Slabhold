/**
 * A price that rolls to its new figure. The real text is in the page the whole
 * time (screen readers, copy, tests and the server's HTML all see the final
 * price at once); for under half a second a drawn copy sits exactly on top of
 * it, each digit turning on its own little wheel, and is then taken away.
 * Transform and opacity only, so nothing on the page moves.
 */

const ROLL_MS = 440;
const STAGGER_MS = 24;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

const DIGIT = /^\d$/;

/** The first dollar figure in a price ("~$1,250" is 1250), or null. */
function amountIn(text: string): number | null {
  const match = /\d[\d,]*(?:\.\d+)?/.exec(text);
  return match ? Number(match[0].replaceAll(",", "")) : null;
}

export type RollCell = {
  char: string;
  /** What the wheel shows, first to last. Null: the character is the same, so it holds still. */
  strip: string[] | null;
};

/**
 * One cell per character of the new price, lined up with the old one from the
 * right, so cents roll into cents. `from` null is a price landing after its
 * skeleton: each digit slides in once. `down` turns the wheels the other way.
 */
export function rollCells(from: string | null, to: string): { cells: RollCell[]; down: boolean } {
  const before = from == null ? null : amountIn(from);
  const after = amountIn(to);
  const down = before != null && after != null && after < before;
  const shift = (from?.length ?? 0) - to.length;
  const cells = [...to].map((char, index): RollCell => {
    const old = from?.[index + shift] ?? "";
    if (old === char) return { char, strip: null };
    if (!DIGIT.test(char) || !DIGIT.test(old)) return { char, strip: ["", char] };
    const strip = [old];
    for (let digit = Number(old); String(digit) !== char; ) {
      digit = (digit + (down ? 9 : 1)) % 10;
      strip.push(String(digit));
    }
    return { char, strip };
  });
  return { cells, down };
}

/**
 * Roll `node`'s price. `node` holds the new price as its one text node. Returns
 * a stop that takes the drawn copy away and says whether it had finished, or
 * null when it did not run (Reduce Motion, a hidden tab, no layout).
 */
export function rollPrice(node: HTMLElement, from: string | null): (() => boolean) | null {
  const text = node.firstChild;
  if (
    text?.nodeType !== 3 ||
    typeof node.animate !== "function" ||
    document.visibilityState === "hidden" ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  ) {
    return null;
  }
  const { cells, down } = rollCells(from, text.nodeValue ?? "");
  // Read every position first, then write once.
  const box = node.getBoundingClientRect();
  const range = document.createRange();
  const at = cells.map((_, index) => {
    range.setStart(text, index);
    range.setEnd(text, index + 1);
    return range.getBoundingClientRect();
  });
  if (!box.width || at.some((rect) => !rect.height)) return null;
  const style = getComputedStyle(node);
  const { color, position } = style;

  const copy = document.createElement("span");
  copy.setAttribute("aria-hidden", "true");
  copy.dataset.priceRoll = "";
  copy.style.cssText = `position:absolute;inset:0;pointer-events:none;white-space:pre;color:${color}`;
  const moves: [HTMLElement, Keyframe[], number][] = [];
  let turning = 0;
  cells.forEach(({ char, strip }, index) => {
    const rect = at[index];
    const cell = document.createElement("span");
    // Clipped above and below the digit only, so a wide glyph keeps its edges.
    cell.style.cssText = `position:absolute;left:${rect.left - box.left}px;top:${rect.top - box.top}px;height:${rect.height}px;line-height:${rect.height}px;clip-path:inset(0 -4px)`;
    if (!strip) {
      cell.textContent = char;
    } else {
      const wheel = document.createElement("span");
      wheel.style.display = "block";
      for (const shown of down ? [...strip].reverse() : strip) {
        const row = document.createElement("span");
        row.style.cssText = `display:block;height:${rect.height}px`;
        row.textContent = shown;
        wheel.append(row);
      }
      const far = `translate3d(0, ${-(strip.length - 1) * rect.height}px, 0)`;
      const near = "translate3d(0, 0, 0)";
      const enters = strip[0] === "";
      const first: Keyframe = { transform: down ? far : near };
      const end: Keyframe = { transform: down ? near : far };
      if (enters) {
        first.opacity = 0;
        end.opacity = 1;
      }
      moves.push([wheel, [first, end], turning * STAGGER_MS]);
      turning += 1;
      cell.append(wheel);
    }
    copy.append(cell);
  });
  if (!moves.length) return null;

  if (position === "static") node.style.position = "relative";
  node.style.color = "transparent";
  node.append(copy);
  for (const [wheel, frames, delay] of moves) wheel.animate(frames, { duration: ROLL_MS, delay, easing: EASE, fill: "both" });

  let finished = false;
  const clear = () => {
    copy.remove();
    node.style.color = "";
    node.style.position = "";
  };
  const timer = window.setTimeout(() => {
    finished = true;
    clear();
  }, ROLL_MS + (moves.length - 1) * STAGGER_MS);
  return () => {
    if (!finished) {
      window.clearTimeout(timer);
      clear();
    }
    return finished;
  };
}
