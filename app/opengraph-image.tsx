import { ogContentType, ogSize, renderHomeOg } from "@/components/og-frame";
import { HOME_OG_ALT } from "@/lib/landing/seo";

export const alt = HOME_OG_ALT;
export const size = ogSize;
export const contentType = ogContentType;

export default async function Image() {
  return renderHomeOg();
}
