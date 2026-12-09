import { LoadingRows } from "@/components/status";
import type { ProfileTab } from "@/lib/social/profile-tabs";

/**
 * The rows a profile tab shows while it loads: before the full load, and
 * until the tab's own code (profile-panel.tsx) is in. Kept apart from that
 * file so it is on the first load and the chunk is not.
 */
export function ProfilePanelLoading({ tab }: { tab: ProfileTab }) {
  return tab === "replies" ? <LoadingRows /> : <LoadingRows count={3} />;
}
