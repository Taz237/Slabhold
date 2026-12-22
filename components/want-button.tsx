"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Star } from "lucide-react";
import { useSocial } from "@/components/social-provider";
import { signupPath } from "@/lib/auth/safe-next";
import { cardIdentityKey, type IdentityCard } from "@/lib/social/card-identity";
import { haptic } from "@/lib/ios/haptics";
import { loadSupabaseBrowser } from "@/lib/supabase/browser-lazy";
import { isUuid } from "@/lib/value/card-value-access";
import { money } from "@/lib/format";
import { wantChipLabel, wantLabel } from "@/lib/wants/label";
import { parseTargetPrice } from "@/lib/wants/target-price";
import { friendlyError } from "@/lib/errors/friendly";

type SavedWant = {
  id: string;
  targetPrice: number | null;
};

export function WantButton({
  card,
  fairLow = null,
  fairHigh = null,
  compact = false,
}: {
  /** A 44px star with no words beside it (the label stays for screen readers). */
  compact?: boolean;
  card: IdentityCard & { id: string };
  fairLow?: number | null;
  fairHigh?: number | null;
}) {
  const { user } = useSocial();
  const pathname = usePathname() || "/";
  const [record, setRecord] = useState<{ scope: string; want: SavedWant | null } | null>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Bumped by a save, so the star pops once. 0 for a want that was already saved. */
  const [pop, setPop] = useState(0);

  const cardKey = cardIdentityKey(card);
  const scope = user ? `${user.id}:${cardKey}` : null;
  const want = record && record.scope === scope ? record.want : null;
  const label = wantChipLabel({
    saved: Boolean(want),
    ownerHandle: user?.username ?? null,
    viewerHandle: user?.username ?? null,
  });
  const fairPlaceholder =
    fairLow != null && fairHigh != null
      ? `Fair price ${money(fairLow)}–${money(fairHigh)}`
      : "";
  const autoTarget =
    !draft.trim() && fairLow != null ? `Auto: ${money(fairLow)} (fair price low)` : null;

  useEffect(() => {
    if (!user || !scope) return;
    let cancelled = false;
    void loadSupabaseBrowser()
      .then((supabase) => {
        if (cancelled || !supabase) return null;
        return supabase
          .from("want_list")
          .select("id, target_price")
          .eq("user_id", user.id)
          .eq("card_key", cardKey)
          .maybeSingle();
      })
      .then((result) => {
        if (!result) return;
        const { data } = result;
        if (cancelled) return;
        setRecord({
          scope,
          want: data
            ? {
                id: data.id as string,
                targetPrice: data.target_price == null ? null : Number(data.target_price),
              }
            : null,
        });
      })
      .catch(() => {
        // supabase-js failed to load: the chip shows "not saved", as before the read lands.
      });
    return () => {
      cancelled = true;
    };
  }, [cardKey, scope, user]);

  const compactClass =
    "tap grid h-11 w-11 place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-violet-600";
  const compactIdle =
    "bg-zinc-950/[0.05] text-zinc-600 hover:bg-zinc-950/[0.09] dark:bg-white/[0.08] dark:text-zinc-300 dark:hover:bg-white/[0.12]";

  if (!user && compact) {
    return (
      <Link href={signupPath(pathname)} aria-label={label} title={label} className={`${compactClass} ${compactIdle}`}>
        <Star aria-hidden="true" className="h-5 w-5" strokeWidth={1.5} />
      </Link>
    );
  }

  if (!user) {
    return (
      <Link
        href={signupPath(pathname)}
        aria-label={label}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1.5 text-sm font-semibold text-zinc-700 dark:bg-white/10 dark:text-zinc-200"
      >
        <Star className="h-4 w-4" />
        {label}
      </Link>
    );
  }

  function openEditor() {
    setDraft(want?.targetPrice != null ? String(want.targetPrice) : "");
    setError(null);
    setOpen((current) => !current);
  }

  async function save() {
    const parsed = parseTargetPrice(draft);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    const supabase = await loadSupabaseBrowser();
    if (!supabase) {
      setError("Want list isn't available right now.");
      return;
    }
    setSaving(true);
    const { data, error: saveError } = await supabase
      .from("want_list")
      .upsert(
        {
          user_id: user!.id,
          card_key: cardKey,
          source_card_id: isUuid(card.id) ? card.id : null,
          label: wantLabel(card) || card.playerName || "Card",
          target_price: parsed.value,
        },
        { onConflict: "user_id,card_key" },
      )
      .select("id, target_price")
      .single();
    setSaving(false);
    if (saveError || !data) {
      setError(saveError?.message ?? "Couldn't save that want.");
      return;
    }
    setRecord({
      scope: `${user!.id}:${cardKey}`,
      want: {
        id: data.id as string,
        targetPrice: data.target_price == null ? null : Number(data.target_price),
      },
    });
    haptic("save");
    setPop((count) => count + 1);
    setError(null);
    setOpen(false);
  }

  async function remove() {
    if (!want) return;
    const supabase = await loadSupabaseBrowser();
    if (!supabase) return;
    setSaving(true);
    const { error: deleteError } = await supabase.from("want_list").delete().eq("id", want.id);
    setSaving(false);
    if (deleteError) {
      setError(friendlyError(deleteError, "Couldn't remove that from your want list."));
      return;
    }
    setRecord({ scope: `${user!.id}:${cardKey}`, want: null });
    setDraft("");
    setError(null);
    setOpen(false);
  }

  return (
    <div className="relative">
      {compact ? (
        <button
          type="button"
          data-want-star=""
          aria-pressed={Boolean(want)}
          aria-label={label}
          title={label}
          onClick={openEditor}
          className={`${compactClass} ${
            want ? "bg-violet-500/15 text-violet-700 dark:bg-violet-400/15 dark:text-violet-300" : compactIdle
          }`}
        >
          <Star
            key={pop}
            aria-hidden="true"
            className={`h-5 w-5 ${want ? "fill-current" : ""} ${pop ? "motion-safe:animate-[like-pop_380ms_cubic-bezier(0.2,0.7,0.2,1)]" : ""}`}
            strokeWidth={1.5}
          />
        </button>
      ) : (
      <button
        type="button"
        aria-pressed={Boolean(want)}
        aria-label={label}
        onClick={openEditor}
        className={`inline-flex min-h-11 max-w-[12rem] items-center gap-1.5 rounded-full px-3 py-1.5 text-left text-sm font-semibold leading-5 ${
          want
            ? "bg-amber-400/20 text-amber-800 dark:text-amber-200"
            : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-200 dark:hover:bg-white/15"
        }`}
      >
        <Star className={`h-4 w-4 shrink-0 ${want ? "fill-current" : ""}`} />
        {label}
      </button>
      )}
      {open ? (
        <div className="absolute right-0 z-30 mt-2 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-zinc-200 bg-white p-3 shadow-lg dark:border-white/10 dark:bg-zinc-950">
          <label className="block text-xs font-medium text-zinc-500" htmlFor={`want-price-${card.id}`}>
            Target price (optional)
          </label>
          <input
            id={`want-price-${card.id}`}
            inputMode="decimal"
            value={draft}
            onChange={(event) => {
              setDraft(event.target.value);
              setError(null);
            }}
            placeholder={fairPlaceholder}
            className="mt-1 w-full rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-violet-500 dark:border-white/10"
          />
          {autoTarget ? (
            <p className="mt-1 text-xs text-zinc-500">{autoTarget}</p>
          ) : null}
          {error ? (
            <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{error}</p>
          ) : null}
          <div className="mt-3 flex items-center justify-between gap-2">
            {want ? (
              <button
                type="button"
                onClick={() => void remove()}
                disabled={saving}
                className="text-sm font-semibold text-rose-600 disabled:opacity-40 dark:text-rose-400"
              >
                Remove
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="hit-44 rounded-full bg-zinc-900 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-950"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
