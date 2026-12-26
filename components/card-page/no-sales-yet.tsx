import { SimilarAside, ValueHead, cardSection } from "@/components/card-page/value-head";
import { EbaySoldLink } from "@/components/ebay-sold-link";
import { NO_SALES_FOUND_LABEL, NO_SALES_YET_LABEL } from "@/lib/value/price-fallback";
import type { CardValueSimilar } from "@/lib/value/types";

/**
 * A card with no sales, said once: the words, what happens next, and a link to
 * look for yourself. Both card pages draw it in place of the value, the chart
 * and the list of sales.
 */
export function NoSalesYet({
  text,
  ebayHref,
  similar,
  slot,
}: {
  /** The price read's own words. */
  text: string | null | undefined;
  ebayHref: string | null;
  similar: CardValueSimilar | null;
  slot?: string;
}) {
  return (
    <section data-slot={slot} data-comp-empty="" className={cardSection}>
      <ValueHead
        headline={{ label: "Recent sales", text: !text || text === NO_SALES_FOUND_LABEL ? NO_SALES_YET_LABEL : text }}
        line={"We'll show a value once this card has a recent sale"}
      />
      {ebayHref ? (
        <EbaySoldLink
          href={ebayHref}
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-violet-700 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:outline-none dark:text-violet-300"
        />
      ) : null}
      {similar ? <SimilarAside offer={similar} /> : null}
    </section>
  );
}
