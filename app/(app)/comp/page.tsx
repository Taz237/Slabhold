import { redirect } from "next/navigation";

/** The sold-price search is gone: scan the card to see what it sold for. Old /comp links land on Scan. */
export default function CompPage() {
  redirect("/scan");
}
