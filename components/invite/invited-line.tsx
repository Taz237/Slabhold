import { UserPlus } from "lucide-react";
import { invitedLine } from "@/lib/invites/count";

/**
 * "Invited 5 collectors" on a profile, under the counts. Drawn only from 1
 * up, so a profile with no invites holds no empty row. Sized and set like the
 * vouches line above it, so the two read as one block.
 */
export function InvitedLine({ count }: { count: number | null | undefined }) {
  const line = invitedLine(count);
  if (!line) return null;
  return (
    <p data-invited-line="" className="flex min-h-7 items-center gap-1.5 text-sm">
      <UserPlus
        aria-hidden="true"
        className="h-[18px] w-[18px] shrink-0 text-violet-600 dark:text-[#A78BFA]"
        strokeWidth={1.75}
      />
      <span>
        <span className="text-zinc-500">Invited</span>{" "}
        <span className="font-semibold tabular-nums">{line.count}</span>{" "}
        <span className="text-zinc-500">{line.noun}</span>
      </span>
    </p>
  );
}
