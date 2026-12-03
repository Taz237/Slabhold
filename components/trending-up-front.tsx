import { requestTrendingUpFront } from "@/lib/social/trending-up-front";

/**
 * Before the timeline on a full page load: tells the page whether anything is
 * trending, so the rail's space is held only when there is something to show.
 */
export async function TrendingUpFront() {
  const script = await requestTrendingUpFront();
  return script ? <script dangerouslySetInnerHTML={{ __html: script }} /> : null;
}
