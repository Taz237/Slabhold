import type { ProductParallel } from "@/lib/cards/product-data";
import { AI_CHECK_NOT_SURE, type AiCheckAnswer, type AiCheckCard } from "./ai-check";

/**
 * What the photo check's model is told and how its answer is shaped (lib/scan/ai-check.ts has the
 * rules). Server only in practice: nothing the phone loads imports this.
 */

function runLabel(option: ProductParallel): string {
  if (option.runVaries) return "numbered, the print run changes card to card";
  return option.serialRun != null ? `numbered to ${option.serialRun}` : "not numbered";
}

/** The answer's shape. The version can only be a name on the list, or "Not sure". */
export function aiCheckSchema(choices: readonly ProductParallel[]) {
  return {
    type: "object",
    properties: {
      version: { type: "string", enum: [...choices.map((option) => option.name), AI_CHECK_NOT_SURE] },
      confident: { type: "boolean" },
    },
    required: ["version", "confident"],
    additionalProperties: false,
  } as const;
}

export const AI_CHECK_SYSTEM = [
  "You help a sports card app work out which version (parallel) of a card is in a photo.",
  "The app has already identified the card itself from its printed text: the player, year, set and card number are known. What the printed text can't show is the version, because many parallels differ only in finish, color or pattern and print no word for it. The collector took the photo with a phone, often through a sleeve or top loader.",
  "You are given the photo of the card's front and the complete list of versions that exist for this exact card. Pick the one version the photo shows, or say \"Not sure\".",
  "A confident answer is shown to the collector as the card's version and decides which sold prices they see, so a wrong version means a wrong price. When you say \"Not sure\" the app simply asks the collector to pick, which costs them one tap. So only be confident when the photo clearly shows one version and rules out the look-alikes on the list. If two listed versions could both fit what you see, the answer is \"Not sure\".",
  "Things that commonly mislead: a single bright streak or hot spot is usually glare from the sleeve or a light, not a refractor finish; a true chrome or prizm finish shows across the card surface and usually shifts through several colors. Phone white balance shifts colors, so near neighbors (orange and gold, blue and purple, red and pink) need a clear look before you separate them. Patterns such as waves, pulsar dots, shimmer, stars, checkerboard, mojo or ice only count when you can actually see the pattern.",
  "A numbered version carries a stamped serial such as 12/99. Only answer with a numbered version when its print run fits a serial you were told the app read; a stamp you can't see is not evidence. An unnumbered version is the right answer when no serial was read and the finish fits.",
  "\"Base\" is on the list when the plain card exists. Answer Base when the card shows the ordinary design with no parallel finish, color or pattern.",
  "Answer with a name exactly as it appears on the list, or \"Not sure\". Never answer with a version that is not on the list, even if you believe the card is something else; in that case answer \"Not sure\". Set confident to true only when you would put your own money on the answer.",
].join("\n\n");

/** The words sent beside the photo: the card as known, and the list. */
export function aiCheckUserText(card: AiCheckCard, choices: readonly ProductParallel[]): string {
  const facts = [
    `Player: ${card.playerName}`,
    card.sport ? `Sport: ${card.sport}` : "",
    `Year: ${card.yearLabel}`,
    `Set: ${[card.setBrand, card.insertName && !card.setBrand.toLowerCase().includes(card.insertName.toLowerCase()) ? card.insertName : ""].filter(Boolean).join(" ")}`,
    card.cardNumber ? `Card number: ${card.cardNumber}` : "Card number: not read",
    card.isAuto ? "The card is an autograph." : "",
    card.serialRun != null ? `Serial read by the app: numbered to ${card.serialRun}` : "Serial read by the app: none",
  ].filter(Boolean);
  const list = choices.map((option) => `- ${option.name} (${runLabel(option)})`);
  return [
    "The card, as already identified:",
    facts.join("\n"),
    "",
    "Every version that exists for this card:",
    list.join("\n"),
    "",
    "Which version does the photo show?",
  ].join("\n");
}

/** The model's reply text as an answer. Null when it isn't the JSON we asked for. */
export function aiCheckAnswerFromText(text: string): AiCheckAnswer {
  try {
    const parsed = JSON.parse(text) as { version?: unknown; confident?: unknown };
    if (!parsed || typeof parsed !== "object" || typeof parsed.version !== "string") return null;
    return { version: parsed.version, confident: parsed.confident === true };
  } catch {
    return null;
  }
}
