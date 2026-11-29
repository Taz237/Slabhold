import type { MetadataRoute } from "next";
import {
  buildSitemapEntries,
  readSitemapSource,
  type SitemapClient,
} from "@/lib/seo/sitemap-entries";
import { SITE_URL } from "@/lib/site-url";
import { createAnonReader } from "@/lib/supabase/anon";

/** Cached for a day, then rebuilt. */
export const revalidate = 86400;

/**
 * Read as a logged-out visitor, so only what anyone can already see is
 * listed. With no Supabase config (local build) it is the fixed pages only.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const source = await readSitemapSource(createAnonReader() as SitemapClient | null);
  return buildSitemapEntries({ origin: SITE_URL, ...source });
}
