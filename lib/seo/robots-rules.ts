import type { MetadataRoute } from "next";

/**
 * Path prefixes search engines must stay out of: the API, auth hand-offs,
 * and every screen that needs an account. Public card pages live under
 * /u/<username>/cards/, so blocking /cards/ only covers the owner's pages.
 * Keep in step with lib/auth/route-access.ts.
 */
export const ROBOTS_DISALLOW = [
  "/api/",
  "/auth/",
  "/admin",
  "/settings",
  "/messages",
  "/notifications",
  "/collection",
  "/portfolio",
  "/cards/",
  "/compose",
  "/scan",
  "/more",
  "/achievements",
  "/profile",
] as const;

/** True when robots.txt keeps crawlers off this path. Plain prefix match, as crawlers do it. */
export function robotsBlocks(pathname: string): boolean {
  const path = pathname.split("?")[0]?.split("#")[0] || "/";
  return ROBOTS_DISALLOW.some((rule) => path.startsWith(rule));
}

export function robotsFile(origin: string): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOW] },
    sitemap: `${origin}/sitemap.xml`,
  };
}
