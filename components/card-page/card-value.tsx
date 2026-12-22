"use client";

import { useMemo, useState, type ReactNode } from "react";
import { SalePlot } from "@/components/card-page/sale-plot";
import { PriceInfo } from "@/components/card-page/price-info";
import {
  PlotEmpty,
  ROUGH_VALUE_NOTE,
  ValueHead,
  cardSection,
  priceInfoLines,
  recentSalesLine,
  valueHeadline,
} from "@/components/card-page/value-head";
import {
  COMP_RANGES,
  TREND_MIN_SALES,
  compRanges,
  salesInCompRange,
  type CompRange,
} from "@/lib/chart/comp-ranges";
import { formatPct, pctTone } from "@/lib/chart/range";
import { saleTrend, splitOutliers, vsDaysAgo, type ChartSale } from "@/lib/chart/sales";
import { MOVE_PILL } from "@/lib/chart/theme";
import { haptic } from "@/lib/ios/haptics";
import { snapshotDateInNewYork } from "@/lib/collection/totals-shared";
import { soldFreshnessLabel } from "@/lib/comps/freshness";
import { middleFifty } from "@/lib/comps/stats";
import { money } from "@/lib/format";
import { useSlidingPill } from "@/lib/ui/sliding-pill";
import { soldBeside } from "@/lib/value/last-sold-place";
import type { PriceRead } from "@/lib/value/price-fallback";
import { saleSpan, saleSpanLabel, type SaleSpan } from "@/lib/value/sale-span";

/** "▲ 4.2% · 30d": the change and what it compares to, in one pill. */
export function ChangePill({ pct }: { pct: number }) {
  const tone = pctTone(pct);
  const text = tone === "up" ? `▲ ${formatPct(pct, false)}` : tone === "down" ? `▼ ${formatPct(pct, false)}` : "0%";
  const said = tone === "flat" ? "No change" : `${tone === "up" ? "Up" : "Down"} ${formatPct(pct, false)}`;
  return (
    <span
      data-change-pill={tone}
      className={`comp-fade shrink-0 rounded-full px-2 py-0.5 text-xs leading-5 font-semibold whitespace-nowrap tabular-nums ${MOVE_PILL[tone]}`}
    >
      <span aria-hidden="true">{text} · 30d</span>
      <span className="sr-only">{said} vs 30 days ago</span>
    </span>
  );
}

/**
 * The card page's value section: the head (one price, one pill, one line, ⓘ)
 * over the sales chart. The price is the median the page worked out from the
 * sales on screen; nothing here changes that math. A shorter range reads its
 * own median, and the figure rolls to it (RollingPrice in value-head).
 */
export function CardValue({
  read,
  amount = null,
  count = 0,
  sales: salesProp,
  selectedSaleId = null,
  onSelectSale,
  fetchedAt,
  live = false,
  sample = false,
  rough,
  span = null,
  children,
}: {
  /** The page's price read (resolvePriceRead). */
  read: PriceRead | null;
  /** The estimate in dollars, when the read is an estimate. */
  amount?: number | null;
  /** How many sales the read is built from. */
  count?: number;
  /** The live sales listed under the chart, one dot each. */
  sales?: ChartSale[] | null;
  selectedSaleId?: string | null;
  onSelectSale?: (id: string | null) => void;
  /** When we last checked for sales. */
  fetchedAt?: string | null;
  /** Real sold prices are on screen, so ⓘ carries the credit. */
  live?: boolean;
  sample?: boolean;
  /** The caller's call on thin data. Defaults to 1 to 4 sales. */
  rough?: boolean;
  /**
   * The count and dates of the sales the read stands on (priceReadSpan). Left
   * out, the live sales are dated when they are exactly the `count` priced.
   */
  span?: SaleSpan | null;
  /** Under an empty plot: the sold-search link, when it helps. */
  children?: ReactNode;
}) {
  const today = snapshotDateInNewYork();
  const allSales = useMemo<ChartSale[]>(() => (live ? (salesProp ?? []) : []), [live, salesProp]);
  const ranges = useMemo(() => compRanges(allSales, today), [allSales, today]);
  const [chosenRange, setChosenRange] = useState<CompRange>("all");
  const range: CompRange = ranges.includes(chosenRange) ? chosenRange : "all";
  const zoomed = range !== "all";
  const rangeRow = useSlidingPill(range);
  const sales = useMemo(() => salesInCompRange(allSales, range, today), [allSales, range, today]);
  // A shorter range reads its own median. All is exactly the page's read.
  const windowRead = useMemo(() => (zoomed ? middleFifty(sales.map((sale) => sale.price)) : null), [zoomed, sales]);
  const split = useMemo(() => splitOutliers(sales), [sales]);
  const hollowIds = useMemo(() => new Set(split.outliers.map((sale) => sale.id)), [split]);

  const isEstimate = read?.kind === "estimate";
  const median = isEstimate ? (windowRead ? windowRead.median : amount) : null;
  const n = windowRead ? sales.length : count;
  const estimateShown = isEstimate && median != null && n > 0;
  // The pill needs enough sales for a 30-day comparison. The trend is only this number, never a drawn line.
  const trend = useMemo(
    () => (split.inliers.length >= TREND_MIN_SALES ? saleTrend(split.inliers) : []),
    [split],
  );
  const vs = estimateShown && median != null ? vsDaysAgo(trend, median, 30, today) : null;
  const isRough = rough ?? (n > 0 && n < 5);

  const base = valueHeadline(read);
  const phrase = COMP_RANGES.find((item) => item.id === range)?.phrase ?? "";
  // "5 sales, Sep 12 to Dec 1" (fix 10): a shorter range dates its own sales; All dates the sales priced.
  const shownSpan: SaleSpan | null = zoomed
    ? saleSpan(sales.map((sale) => ({ soldAt: sale.date })))
    : (span ?? (allSales.length > 0 && allSales.length === count ? saleSpan(allSales.map((sale) => ({ soldAt: sale.date }))) : null));
  const spanText = shownSpan && shownSpan.count === n ? saleSpanLabel(shownSpan) : "";
  const lineBody = sample
    ? "Sample estimate"
    : recentSalesLine(n, {
        rough: isRough && (isEstimate || read?.kind === "range"),
        note: zoomed ? phrase : base?.note,
        span: spanText,
      });
  // A span already carries the day and drops the note, so the marketplace follows that day.
  const line =
    !sample && spanText && read?.kind === "last_sale" ? soldBeside(lineBody, read.marketplace) : lineBody;
  // "Newest sale Sep 30 · checked 7 hours ago", the same words the sold list used to carry.
  const freshness = live ? soldFreshnessLabel(allSales.map((sale) => ({ soldDate: sale.date })), fetchedAt) : "";
  const info = live
    ? priceInfoLines([
        estimateShown ? "The value is the middle price of the recent sales below" : null,
        vs != null ? "The change compares it with 30 days ago" : null,
        isRough ? ROUGH_VALUE_NOTE : null,
        split.outliers.length ? "Hollow dots are outliers, left off the line" : null,
        freshness || null,
      ])
    : [];
  const ariaLabel = `Recent sales${estimateShown && median != null ? `, value ${money(median)}` : ""}, ${sales.length} sale${
    sales.length === 1 ? "" : "s"
  }${vs == null ? "" : `, ${pctTone(vs) === "flat" ? "unchanged" : `${pctTone(vs)} ${formatPct(vs, false)}`} vs 30 days ago`}`;
  const selected = selectedSaleId ? allSales.find((sale) => sale.id === selectedSaleId) : null;

  return (
    <section data-comp-card="" data-slot="sales-chart" className={`comp-reveal ${cardSection}`}>
      <ValueHead
        headline={base}
        // The real figure, right away. A shorter range shows its own median.
        price={estimateShown && median != null ? money(median) : undefined}
        chip={vs != null ? <ChangePill pct={vs} /> : null}
        line={line}
        info={info.length ? <PriceInfo lines={info} /> : null}
        aside={
          ranges.length > 1 ? (
            <div ref={rangeRow} role="group" aria-label="Sales range" data-comp-ranges="" className="isolate flex shrink-0 items-center gap-1">
              {COMP_RANGES.filter((item) => ranges.includes(item.id)).map((item) => {
                const on = item.id === range;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={on}
                    data-pill-tab={item.id}
                    onClick={() => {
                      if (!on) haptic("select");
                      onSelectSale?.(null);
                      setChosenRange(item.id);
                    }}
                    className={`hit-44 tap h-8 min-w-11 rounded-full px-2.5 text-xs font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-violet-600 ${
                      on
                        ? "isolate z-0 text-zinc-950 dark:text-zinc-50"
                        : "z-[1] text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                    }`}
                  >
                    {on ? <span data-pill="" aria-hidden="true" className="absolute inset-0 -z-10 rounded-full bg-zinc-950/[0.07] dark:bg-white/10" /> : null}
                    {item.label}
                  </button>
                );
              })}
            </div>
          ) : null
        }
      />
      {sales.length > 0 ? (
        <div className="mt-3">
          <SalePlot
            sales={sales}
            hollowIds={hollowIds}
            value={estimateShown ? median : null}
            selectedId={selectedSaleId}
            onSelect={onSelectSale}
            ariaLabel={ariaLabel}
            drawKey={range}
          />
          {/* Read out to screen readers. The tooltip shows it on screen. */}
          <p className="sr-only" aria-live="polite">
            {selected ? [money(selected.price), selected.grade, selected.date].filter(Boolean).join(", ") : ""}
          </p>
        </div>
      ) : (
        <PlotEmpty>{children}</PlotEmpty>
      )}
    </section>
  );
}
