import type { MetadataRoute } from "next";
import { robotsFile } from "@/lib/seo/robots-rules";
import { SITE_URL } from "@/lib/site-url";

export default function robots(): MetadataRoute.Robots {
  return robotsFile(SITE_URL);
}
