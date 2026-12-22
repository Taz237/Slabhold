import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImageConfigContext } from "next/dist/shared/lib/image-config-context.shared-runtime";
import { imageConfigDefault } from "next/dist/shared/lib/image-config";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { addDays } from "@/lib/chart/range";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { WeekRow, WeekStrip, WeekStripView, weekStripMovers } from "@/components/week-strip";
import { recapDayFromRow, weekRecap, type RecapDay } from "@/lib/collection/week-recap";
import { mapCardRow, type CardRow } from "@/lib/social/cards";
import nextConfig from "@/next.config";
import type { SportsCard } from "@/lib/types";

const END = "2026-11-28";
const START = "2026-11-21";
const PHOTO = "https://knuwflptobyutrauxblj.supabase.co/storage/v1/object/public/card-photos/u1/a.jpg";

function card(id: string, player: string, partial: Partial<CardRow> = {}): SportsCard {
  return mapCardRow({
    id,
    user_id: "owner-fixture",
    player,
    year: 2024,
    set: "Prizm",
    grade: "PSA 10",
    parallel: "Base",
    paid_price: null,
    estimated_value: 0,
    image_url: PHOTO,
    card_number: "1",
    sport: "Football",
    purchase_date: null,
    sell_price: null,
    sell_date: null,
    notes: null,
    accent: "#7c3aed",
    is_public: false,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: null,
    ...partial,
  });
}

function pair(cardId: string, from: number, to: number): RecapDay[] {
  const row = { cardId, nSales: 4, selfReported: false, status: "ok", held: true };
  return [
    { ...row, date: START, median: from },
    { ...row, date: END, median: to },
  ];
}

function render(element: ReactElement) {
  return renderToStaticMarkup(
    createElement(ImageConfigContext.Provider, { value: { ...imageConfigDefault, ...nextConfig.images } }, element),
  );
}

const nabers = card("nabers", "Malik Nabers");
const flagg = card("flagg", "Cooper Flagg");

describe("where the week shows", () => {
  const days = () => {
    const end = addDays(snapshotDateInNewYork(), -1);
    const row = { cardId: "nabers", nSales: 4, selfReported: false, status: "ok", held: true };
    return [{ ...row, date: addDays(end, -7), median: 100 }, { ...row, date: end, median: 110 }];
  };
  const at = (query: string, place: "top" | "row") =>
    render(
      createElement(
        SearchParamsContext.Provider,
        { value: new URLSearchParams(query) as never },
        createElement(WeekStrip, { cards: [nabers], days: days(), place }),
      ),
    );

  it("everyday: one row under the value, nothing at the top", () => {
    assert.equal(at("", "top"), "");
    assert.match(at("", "row"), /data-week-row="up"/);
  });

  it("from the weekly push: the full strip at the top, drawn by the server, and no row", () => {
    assert.match(at("week=1", "top"), /data-week-strip="up"/);
    assert.equal(at("week=1", "row"), "");
  });

  it("a card edited mid-week is not a price move", () => {
    const [from, to] = days();
    const recap = weekRecap([{ ...from, queryKey: "2024|prizm|raw" }, { ...to, queryKey: "2024|prizm|psa 10" }], to.date);
    assert.equal(recap?.priced, 0);
    assert.equal(weekRecap([{ ...from, queryKey: "k" }, { ...to, queryKey: "k" }], to.date)?.priced, 1);
    const saved = (player: string) =>
      recapDayFromRow({ card_id: "a", snapshot_date: to.date, median: 5, n_sales: 3, self_reported: false, status: "ok", held: true, query_key: "k", player })?.queryKey;
    assert.notEqual(saved("Malik Nabers"), saved("Drake Maye"), "a corrected player is another card too");
    assert.equal(saved("Malik Nabers"), saved(" malik nabers "));
  });
});

describe("This week strip", () => {
  it("an up week: the total in green, then the biggest gain and the biggest drop as cards", () => {
    const recap = weekRecap([...pair("nabers", 100, 150), ...pair("flagg", 80, 72)], END);
    const html = render(<WeekStripView recap={recap} cards={[nabers, flagg]} />);
    assert.match(html, /data-week-strip="up"/);
    assert.match(html, /This week/);
    assert.match(html, /\+\$42\.00/);
    assert.match(html, /text-emerald-/);
    assert.doesNotMatch(html, /teal/);
    assert.match(html, /Nov 21 – Nov 28/);
    assert.match(html, /data-layout="pair"/);
    assert.match(html, /Biggest gain/);
    assert.match(html, /Biggest drop/);
    assert.match(html, /href="\/cards\/nabers"/);
    assert.match(html, /href="\/cards\/flagg"/);
    assert.match(html, /\+50\.0%/);
    assert.match(html, /−10\.0%/);
    // The real photo, in the app's slab art.
    assert.match(html, /card-photos/);
    assert.match(html, /Malik Nabers/);
  });

  it("a down week: the total in red", () => {
    const recap = weekRecap([...pair("nabers", 100, 70), ...pair("flagg", 80, 84)], END);
    const html = render(<WeekStripView recap={recap} cards={[nabers, flagg]} />);
    assert.match(html, /data-week-strip="down"/);
    assert.match(html, /−\$26\.00/);
    assert.match(html, /text-rose-/);
    assert.match(html, /Down \$26\.00 this week/);
  });

  it("one card: one wide mover, never an empty second slot", () => {
    const recap = weekRecap(pair("nabers", 20, 25), END);
    const html = render(<WeekStripView recap={recap} cards={[nabers]} />);
    assert.match(html, /data-layout="one"/);
    assert.match(html, /Biggest gain/);
    assert.doesNotMatch(html, /Biggest drop/);
    assert.match(html, /1 up/);
    assert.match(html, /Sold prices via Trawl · 1 of 1 card with 2\+ sales/);
  });

  it("50 cards: still two movers, and the counts", () => {
    const rows: RecapDay[] = [];
    const cards: SportsCard[] = [];
    for (let i = 1; i <= 50; i += 1) {
      rows.push(...pair(`c${i}`, 100, i % 2 ? 100 + i : 100 - i));
      cards.push(card(`c${i}`, `Player ${i}`));
    }
    const html = render(<WeekStripView recap={weekRecap(rows, END)} cards={cards} />);
    assert.match(html, /data-layout="pair"/);
    assert.equal(html.match(/data-mover=/g)?.length, 2);
    assert.match(html, /25 up/);
    assert.match(html, /25 down/);
    assert.match(html, /href="\/cards\/c49"/);
    assert.match(html, /href="\/cards\/c50"/);
  });

  it("a mover that is no longer in the collection gives way to the next one", () => {
    const recap = weekRecap([...pair("gone", 100, 300), ...pair("nabers", 100, 120)], END);
    assert.ok(recap);
    assert.equal(weekStripMovers(recap, [nabers]).up?.card.id, "nabers");
    const sold = card("sold", "Sold Guy", { sell_price: 50, sell_date: "2026-11-27" });
    assert.equal(weekStripMovers(recap, [nabers, { ...sold, id: "gone" }]).up?.card.id, "nabers");
  });

  it("draws nothing for a week with no movement, unless the push opened it", () => {
    const flat = weekRecap(pair("nabers", 100, 100), END);
    assert.equal(render(<WeekStripView recap={flat} cards={[nabers]} />), "");
    assert.equal(render(<WeekStripView recap={null} cards={[nabers]} />), "");
    const opened = render(<WeekStripView recap={flat} cards={[nabers]} opened />);
    assert.match(opened, /data-week-strip="quiet"/);
    assert.match(opened, /No movement this week/);
    const early = render(<WeekStripView recap={null} cards={[nabers]} opened />);
    assert.match(early, /Your first week is still coming in/);
  });

  it("everyday, is one quiet row: no red, no big number, and it says it opens", () => {
    const recap = weekRecap([...pair("nabers", 100, 70), ...pair("flagg", 80, 84)], END);
    assert.ok(recap);
    const html = render(<WeekRow recap={recap} open={false} onToggle={() => {}} />);
    assert.match(html, /This week/);
    assert.match(html, /1 up · 1 down/);
    assert.match(html, /−\$26\.00/);
    assert.match(html, /aria-expanded="false"/);
    assert.doesNotMatch(html, /rose-|emerald-|text-\[2/);
  });

  it("has names for every control and no broken slots", () => {
    const recap = weekRecap([...pair("nabers", 100, 150), ...pair("flagg", 80, 72)], END);
    const html = render(<WeekStripView recap={recap} cards={[nabers, flagg]} onHide={() => {}} />);
    assert.match(html, /aria-label="Hide this week"/);
    assert.match(html, /aria-labelledby="week-strip-title"/);
    assert.match(html, /Up \$42\.00 this week/);
    // One short line, at 13px.
    assert.match(html, /<p class="[^"]*text-13 leading-5[^"]*">Sold prices via Trawl · 2 of 2 cards with 2\+ sales<\/p>/);
    assert.doesNotMatch(html, /A card counts once/);
    assert.doesNotMatch(html, /eBay/i);
    assert.doesNotMatch(html, /font-bold/);
  });
});
