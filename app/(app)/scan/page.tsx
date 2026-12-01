import { ScanHub } from "@/components/scan/scan-hub";
import { ScanView } from "@/components/scan-view";
import { scanStartFrom } from "@/lib/cards/add-card-sheet";
import { scannerEnabled } from "@/lib/scan/entry";

/**
 * /scan: one Scan flow. Scan the front and the back, see the card and what it sold for, and add it
 * in one tap (or close the sheet if the price was all you wanted). Old /scan?for=comp links land
 * here too. With the scanner off, the photo screen it has always been.
 */
export default async function ScanPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string | string[] }>;
}) {
  if (!scannerEnabled()) return <ScanView />;
  const params = await searchParams;
  return <ScanHub start={scanStartFrom(params.start)} />;
}
