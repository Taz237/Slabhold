import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ScanSheetPreview, type PreviewKind } from "@/components/scan/scan-sheet-preview";
import { scanPreviewAllowed } from "@/lib/scan/confirm";

export const metadata: Metadata = {
  title: "Scan preview · Slabhold",
  robots: { index: false, follow: false },
};

const KINDS: readonly PreviewKind[] = [
  "slab",
  "slab-looking",
  "slab-version",
  "slab-grader",
  "slab-grade",
  "comp-slab-grader",
  "slab-version-unavailable",
  "from-sales",
  "comp-from-sales",
  "comp-run-only",
  "comp-unnumbered",
  "comp-no-base",
  "comp-rookie-code",
  "comp-no-list",
  "unclean",
  "flip",
  "comp-flip",
  "raw",
  "numbered",
  "card-value",
  "card-few",
  "matching",
  "reading",
  "reveal",
  "reveal-fast",
  "versions",
  "ask",
  "ask-looking",
  "hit-shatter",
  "hit-storm",
  "hit-pixel",
  "hit-first",
  "hit-late",
  "hit-none",
  "none",
  "miss-read",
  "closest",
  "closest-number",
  "closest-set",
  "guess",
  "pick-other-brand",
  "unpinned",
  "offline",
  "comp",
  "comp-raw",
  "comp-era",
  "comp-none",
  "comp-looking",
  "comp-limited",
  "comp-estimate",
  "new-product",
  "photos",
  "sapphire-ask",
  "sapphire",
  "comp-sapphire-ask",
  "hub",
  "hub-comp",
  "door",
];

/** The confirm sheet on made-up scans, for review. Not in production unless the scanner is on. */
export default async function ScanPreviewPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string | string[] }>;
}) {
  if (!scanPreviewAllowed()) notFound();
  const raw = (await searchParams).state;
  const value = Array.isArray(raw) ? raw[0] : raw;
  const kind = KINDS.find((item) => item === value) ?? "slab";
  return <ScanSheetPreview kind={kind} />;
}
