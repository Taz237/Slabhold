import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadChecklistsFor } from "@/lib/cards/checklist-load";
import { loadProductData } from "@/lib/cards/product-data";
import { SCAN_DIRECTORY } from "@/lib/players/scan-directory";
import { pictureAnswerFromCardSight } from "./cardsight";
import { rankScanMatches, scanChecklistKey, type ScanMatch } from "./match";
import { namedCardFrom, numberDisagreement, withParallelHint, type NamedCard } from "./named-card";
import { PICK_LIST_MAX, pictureAnswerFrom, picturePlan, scanFeedbackFrom, type PictureAnswer, type PictureCard } from "./picture";
import {
  CARDSIGHT_MONTHLY_NOTICE,
  CARDSIGHT_MONTHLY_STOP,
  CARDSIGHT_NOTICE,
  cardSightMonth,
  respondFeedback,
  respondIdentify,
  type IdentifyRouteDeps,
} from "./picture-respond";
import { feedbackFor, pictureStepFrom } from "./picture-step";
import { scanReadFrom, type ScanCapture } from "./session";

/**
 * The picture match, end to end, with CardSight's answers MOCKED: no live call, no key, no sold
 * lookup. The mocked bodies follow CardSight's own response shape (detections[], each with a
 * confidence, a card and, for a slab, grading).
 */

const HASH = "a1b2c3d4e5f60718";

/** A CardSight answer for one card. */
function cardSight(confidence: "High" | "Medium" | "Low", card: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return { success: true, requestId: "req-test", detections: [{ confidence, card, ...extra }], detectedCount: 1, identifiedCount: 1 };
}

const EMBIID = { id: "c-1", year: "2019", manufacturer: "Panini", releaseName: "Prizm Basketball", setName: "Base Set", name: "Joel Embiid", number: "15" };
const NACUA = { id: "c-2", year: "2023", manufacturer: "Panini", releaseName: "Donruss Optic Football", setName: "Base Set", name: "Puka Nacua", number: "238" };

function identifyRequest(fields: { image?: Blob | null; hash?: string | null } = {}): Request {
  const form = new FormData();
  const image = fields.image === undefined ? new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }) : fields.image;
  if (image) form.set("image", image, "front.jpg");
  const hash = fields.hash === undefined ? HASH : fields.hash;
  if (hash) form.set("hash", hash);
  return new Request("http://localhost/api/scan/identify", { method: "POST", body: form });
}

type Calls = { ask: number; remember: number; count: number };

function identifyDeps(overrides: Partial<IdentifyRouteDeps> = {}, calls: Calls = { ask: 0, remember: 0, count: 0 }): IdentifyRouteDeps {
  return {
    enabled: () => true,
    userId: async () => "user-1",
    allow: async () => true,
    isAdmin: () => false,
    apiKey: () => "test-key",
    remember: async () => {
      calls.remember += 1;
      return null;
    },
    count: async () => {
      calls.count += 1;
      return 1;
    },
    ask: async () => {
      calls.ask += 1;
      return cardSight("High", EMBIID);
    },
    now: () => Date.UTC(2026, 11, 15),
    ...overrides,
  };
}

async function identify(deps: IdentifyRouteDeps, request = identifyRequest()) {
  const response = await respondIdentify(request, deps);
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

/** The scan's top card, read and matched the way the app does, against the store's own checklists. */
async function topMatch(capture: ScanCapture): Promise<{ top: ScanMatch | undefined; matches: ScanMatch[]; unpinned: boolean }> {
  const read = scanReadFrom(capture, SCAN_DIRECTORY);
  const key = scanChecklistKey(read, SCAN_DIRECTORY);
  const [products, checklists] = await Promise.all([loadProductData(), key ? loadChecklistsFor(key) : Promise.resolve([])]);
  const result = rankScanMatches(read, [], { directory: SCAN_DIRECTORY, products, soldTitles: [], checklists });
  return { top: result.matches[0], matches: result.matches, unpinned: result.unpinned === true };
}

const stepDeps = {
  directory: SCAN_DIRECTORY,
  checklists: (card: NamedCard) => loadChecklistsFor({ years: [card.yearLabel], setBrand: card.setBrand, ...(card.sport ? { sport: card.sport } : {}) }),
};

const raw = (lines: string[], backLines: string[] | null = null): ScanCapture => ({ lines, backLines, image: null, kind: "card" });

describe("CardSight's answer, mapped to ours", () => {
  it("keeps the card, its confidence, other guesses, parallel hints and the slab", () => {
    const answer = pictureAnswerFromCardSight(
      cardSight(
        "Medium",
        {
          ...EMBIID,
          parallelSuggestions: [{ id: "p-1", name: "Silver", confidence: "Medium" }, { id: "p-2", name: "Hyper" }],
          suggestions: [{ id: "c-9", year: "2019", manufacturer: "Panini", releaseName: "Donruss Optic Basketball", name: "Joel Embiid", number: "77" }],
        },
        { grading: { confidence: "High", company: { name: "PSA" }, grade: { value: "10", condition: "Gem Mint" }, certNumber: "12345678" } },
      ),
    );
    assert.deepEqual(answer, {
      source: "cardsight",
      confidence: "Medium",
      card: { playerName: "Joel Embiid", year: "2019", setBrand: "Prizm", maker: "Panini", sport: "Basketball", cardNumber: "15" },
      alternates: [{ playerName: "Joel Embiid", year: "2019", setBrand: "Donruss Optic", maker: "Panini", sport: "Basketball", cardNumber: "77" }],
      parallelHints: ["Silver", "Hyper"],
      grade: { company: "PSA", grade: "10", cert: "12345678" },
    });
  });

  it("takes the card closest to the camera when the photo holds several", () => {
    const answer = pictureAnswerFromCardSight({
      success: true,
      detections: [
        { confidence: "High", zIndex: -1, card: NACUA },
        { confidence: "High", zIndex: 0, card: EMBIID },
      ],
    });
    assert.equal(answer.source === "cardsight" && answer.card?.playerName, "Joel Embiid");
  });

  it("is no answer for no card, a failed read, or anything we can't read", () => {
    for (const body of [null, "nope", {}, { success: false }, { success: true, detections: [] }, cardSight("High", {}), { success: true, detections: [{ confidence: "Certain", card: EMBIID }] }]) {
      assert.deepEqual(pictureAnswerFromCardSight(body), { source: "none" });
    }
  });

  it("is no answer for a trading card game: sports cards only", () => {
    assert.deepEqual(pictureAnswerFromCardSight(cardSight("High", { year: "1999", manufacturer: "Wizards of the Coast", releaseName: "Pokemon Base Set", name: "Charizard", number: "4" })), { source: "none" });
  });

  it("keeps a BGS Authentic slab's grader and cert, but not the word as its grade", () => {
    const answer = pictureAnswerFromCardSight(
      cardSight("High", NACUA, { grading: { confidence: "High", company: { name: "BGS" }, grade: { value: "Authentic" }, autoGrade: { value: "10" }, certNumber: "00018574573" } }),
    );
    assert.deepEqual(answer.source === "cardsight" && answer.grade, { company: "BGS", grade: "", cert: "00018574573" });
    for (const word of ["A", "AUTH", "Altered", "N/A", "11", "0", "9.7", "10.5"]) {
      const other = pictureAnswerFromCardSight(cardSight("High", NACUA, { grading: { confidence: "High", company: { name: "PSA" }, grade: { value: word } } }));
      assert.equal(other.source === "cardsight" && other.grade?.grade, "", word);
    }
  });

  it("still keeps a real grade number: whole, half, and a 10", () => {
    for (const value of ["1", "8.5", "9", "9.5", "10", 9, 8.5]) {
      const answer = pictureAnswerFromCardSight(cardSight("High", NACUA, { grading: { confidence: "High", company: { name: "BGS" }, grade: { value, condition: "Pristine" } } }));
      assert.equal(answer.source === "cardsight" && answer.grade?.grade, String(value));
    }
  });

  it("drops a slab read it calls Low: our own label reader is the backup", () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", EMBIID, { grading: { confidence: "Low", company: { name: "PSA" }, grade: { value: "8" } } }));
    assert.equal(answer.source === "cardsight" && answer.grade, null);
  });
});

describe("how the answer is picked", () => {
  const card: PictureCard = { playerName: "Joel Embiid", year: "2019", setBrand: "Prizm", maker: "Panini", sport: "Basketball", cardNumber: "15" };
  const other: PictureCard = { ...card, setBrand: "Donruss Optic", cardNumber: "77" };
  const answer = (confidence: "High" | "Medium" | "Low", alternates: PictureCard[] = []): PictureAnswer => ({ source: "cardsight", confidence, card, alternates, parallelHints: [], grade: null });

  it("uses a High answer as the card", () => {
    assert.deepEqual(picturePlan(answer("High")), { kind: "use", card, source: "cardsight" });
  });

  it("shows the pick list for Medium and Low, and whenever other guesses came with it", () => {
    assert.deepEqual(picturePlan(answer("Medium")), { kind: "pick", cards: [card] });
    assert.deepEqual(picturePlan(answer("Low", [other])), { kind: "pick", cards: [card, other] });
    assert.deepEqual(picturePlan(answer("High", [other])), { kind: "pick", cards: [card, other] });
  });

  it("lists at most 5 guesses, each card once", () => {
    const many = Array.from({ length: 9 }, (_item, index) => ({ ...card, cardNumber: String(100 + index) }));
    const plan = picturePlan(answer("Medium", [card, ...many]));
    assert.equal(plan.kind, "pick");
    assert.equal(plan.kind === "pick" && plan.cards.length, PICK_LIST_MAX);
    assert.equal(PICK_LIST_MAX, 5);
  });

  it("falls back to the text reader with no answer, or one that names no card", () => {
    assert.deepEqual(picturePlan(null), { kind: "ocr" });
    assert.deepEqual(picturePlan({ source: "none" }), { kind: "ocr" });
    assert.deepEqual(picturePlan({ source: "cardsight", confidence: "High", card: null, alternates: [], parallelHints: [], grade: { company: "PSA", grade: "10", cert: "" } }), { kind: "ocr" });
  });

  it("uses a card collectors already confirmed", () => {
    assert.deepEqual(picturePlan({ source: "memory", card }), { kind: "use", card, source: "memory" });
  });

  it("reads the server's answer field by field, and anything unusable as none", () => {
    assert.deepEqual(pictureAnswerFrom({ source: "memory", card: { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15" } }), {
      source: "memory",
      card: { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15" },
    });
    assert.deepEqual(pictureAnswerFrom({ source: "memory", card: { playerName: "", year: "2019" } }), { source: "none" });
    assert.deepEqual(pictureAnswerFrom({ source: "cardsight", confidence: "Sure" }), { source: "none" });
    assert.deepEqual(pictureAnswerFrom("<html>"), { source: "none" });
  });
});

describe("POST /api/scan/identify", () => {
  it("answers with CardSight's High card, mapped", async () => {
    const calls: Calls = { ask: 0, remember: 0, count: 0 };
    const { status, body } = await identify(identifyDeps({}, calls));
    assert.equal(status, 200);
    assert.equal(body.source, "cardsight");
    assert.equal(body.confidence, "High");
    assert.deepEqual(body.card, { playerName: "Joel Embiid", year: "2019", setBrand: "Prizm", maker: "Panini", sport: "Basketball", cardNumber: "15" });
    assert.deepEqual(calls, { ask: 1, remember: 1, count: 1 });
    // CardSight's own response never goes to the browser.
    assert.equal("detections" in body, false);
    assert.equal("requestId" in body, false);
  });

  it("needs a signed-in collector, and a photo", async () => {
    assert.equal((await identify(identifyDeps({ userId: async () => null }))).status, 401);
    assert.equal((await identify(identifyDeps({ enabled: () => false }))).status, 404);
    assert.equal((await identify(identifyDeps({ allow: async () => false }))).status, 429);
    assert.equal((await identify(identifyDeps(), identifyRequest({ image: null }))).status, 400);
  });

  it("skips CardSight when the key isn't set", async () => {
    const calls: Calls = { ask: 0, remember: 0, count: 0 };
    const { status, body } = await identify(identifyDeps({ apiKey: () => "" }, calls));
    assert.equal(status, 200);
    assert.deepEqual(body, { source: "none" });
    assert.equal(calls.ask, 0);
    assert.equal(calls.count, 0);
  });

  it("falls back on an error, an over-limit answer and a timeout", async () => {
    for (const ask of [
      async () => {
        throw new Error("status 500");
      },
      async () => {
        throw new Error("status 429");
      },
      // Never answers: the timeout ends it.
      () => new Promise<unknown>(() => {}),
    ]) {
      const { status, body } = await identify(identifyDeps({ ask, timeoutMs: 20 }));
      assert.equal(status, 200);
      assert.deepEqual(body, { source: "none" });
    }
  });

  it("tells the call to stop when the time is up", async () => {
    let stopped = false;
    await identify(
      identifyDeps({
        timeoutMs: 20,
        ask: (_image, _key, signal) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener("abort", () => {
              stopped = true;
              reject(new Error("aborted"));
            });
          }),
      }),
    );
    assert.equal(stopped, true);
  });

  it("answers from memory and skips the CardSight call", async () => {
    const calls: Calls = { ask: 0, remember: 0, count: 0 };
    const seen: [string, number][] = [];
    const { body } = await identify(
      identifyDeps(
        {
          remember: async (hash, distance) => {
            seen.push([hash, distance]);
            return { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" };
          },
        },
        calls,
      ),
    );
    assert.deepEqual(body, { source: "memory", card: { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" } });
    // Within 6 bits, and no call made or counted.
    assert.deepEqual(seen, [[HASH, 6]]);
    assert.equal(calls.ask, 0);
    assert.equal(calls.count, 0);
  });

  it("doesn't crash when the scan_feedback table isn't there yet: no memory, and no uncounted call", async () => {
    const calls: Calls = { ask: 0, remember: 0, count: 0 };
    const { status, body } = await identify(
      identifyDeps(
        {
          remember: async () => {
            throw new Error('relation "public.scan_feedback" does not exist');
          },
          count: async () => "unavailable",
        },
        calls,
      ),
    );
    assert.equal(status, 200);
    assert.deepEqual(body, { source: "none" });
    assert.equal(calls.ask, 0);
  });

  it("still asks CardSight when only the memory lookup fails", async () => {
    const { body } = await identify(
      identifyDeps({
        remember: async () => {
          throw new Error("no table");
        },
      }),
    );
    assert.equal(body.source, "cardsight");
  });

  it("stops calling CardSight past 750 in the month", async () => {
    const calls: Calls = { ask: 0, remember: 0, count: 0 };
    const limits: [string, number][] = [];
    const { body } = await identify(
      identifyDeps(
        {
          count: async (month, limit) => {
            limits.push([month, limit]);
            return "stop";
          },
        },
        calls,
      ),
    );
    assert.deepEqual(body, { source: "none" });
    assert.equal(calls.ask, 0);
    assert.deepEqual(limits, [["2026-12-01", 750]]);
    assert.equal(CARDSIGHT_MONTHLY_STOP, 750);
  });

  it("counts by calendar month (UTC)", () => {
    assert.equal(cardSightMonth(Date.UTC(2026, 11, 31, 23, 59)), "2026-12-01");
    assert.equal(cardSightMonth(Date.UTC(2027, 0, 1, 0, 0)), "2027-01-01");
  });

  it("shows the notice past 700 calls, to admins only", async () => {
    assert.equal(CARDSIGHT_MONTHLY_NOTICE, 700);
    assert.equal(CARDSIGHT_NOTICE, "CardSight no-cost scans almost used up (750/month). Upgrade is $14.95/month. Ask Donnie.");
    const at = (calls: number | "stop", admin: boolean) => identify(identifyDeps({ count: async () => calls, isAdmin: () => admin }));
    assert.equal((await at(700, true)).body.notice, undefined);
    assert.equal((await at(701, true)).body.notice, CARDSIGHT_NOTICE);
    assert.equal((await at("stop", true)).body.notice, CARDSIGHT_NOTICE);
    assert.equal((await at(701, false)).body.notice, undefined);
    assert.equal((await at("stop", false)).body.notice, undefined);
  });

  it("never logs the key or the photo", async () => {
    const logged: unknown[] = [];
    await identify(identifyDeps({ apiKey: () => "sk-secret-key", log: (event) => logged.push(event) }));
    await identify(
      identifyDeps({
        apiKey: () => "sk-secret-key",
        log: (event) => logged.push(event),
        ask: async () => {
          throw new Error("failed with key sk-secret-key");
        },
      }),
    );
    assert.equal(logged.length, 2);
    assert.equal(JSON.stringify(logged).includes("sk-secret-key"), false);
  });
});

describe("the scan read as the card it was told", () => {
  it("keeps Joel Embiid #15 when the back's bio names Hakeem Olajuwon", async () => {
    const back = ["JOEL EMBIID", "PHILADELPHIA 76ERS", "CENTER", "His footwork is often compared to Hakeem Olajuwon.", "HAKEEM OLAJUWON", "© 2019 PANINI AMERICA"];
    const answer = pictureAnswerFromCardSight(cardSight("High", EMBIID));
    const step = await pictureStepFrom(answer, stepDeps);
    assert.deepEqual(step.use, { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", setKnown: true, cardNumber: "15" });
    assert.deepEqual(step.choices, []);
    // A back that printed only the other name, a back with both, and no text at all: Embiid every time.
    for (const capture of [raw(["76ERS"], back), raw([], ["HAKEEM OLAJUWON", "Often compared to Hakeem Olajuwon"]), raw([], null)]) {
      const { top } = await topMatch({ ...capture, named: step.use });
      assert.equal(top?.playerName, "Joel Embiid");
      assert.equal(top?.yearLabel, "2019-20");
      assert.equal(top?.setBrand, "Panini Prizm");
      assert.equal(top?.cardNumber, "15");
    }
  });

  it("is the same scan as before with nothing told", async () => {
    const capture = raw(["76ERS"], ["JOEL EMBIID", "PHILADELPHIA 76ERS", "CENTER"]);
    assert.deepEqual(scanReadFrom({ ...capture, named: null, slabRead: null }, SCAN_DIRECTORY), scanReadFrom(capture, SCAN_DIRECTORY));
  });

  it("lets our checklist and a printed /99 pick the parallel over CardSight's guess", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", { ...NACUA, parallelSuggestions: [{ id: "p-1", name: "Holo", confidence: "High" }] }));
    const step = await pictureStepFrom(answer, stepDeps);
    assert.deepEqual(step.hints, ["Holo"]);
    const { matches } = await topMatch({ ...raw(["12/99"]), named: step.use });
    const [top] = withParallelHint(matches, step.hints);
    // The only /99 on our 2023 Donruss Optic list is Red.
    assert.equal(top.parallel, "Red");
    assert.equal(top.serialRun, 99);
  });

  it("still resolves a Silver Holo color variant from the card's own words", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", { ...NACUA, parallelSuggestions: [{ id: "p-1", name: "Pink" }] }));
    const step = await pictureStepFrom(answer, stepDeps);
    const { matches } = await topMatch({ ...raw(["SILVER HOLO"]), named: step.use });
    const [top] = withParallelHint(matches, step.hints);
    assert.equal(top.parallel, "Holo");
  });

  it("uses CardSight's parallel only to order an open version's choices, never to name it", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", { ...NACUA, parallelSuggestions: [{ id: "p-0", name: "Not On Our List" }, { id: "p-1", name: "Holo" }] }));
    const step = await pictureStepFrom(answer, stepDeps);
    const { matches } = await topMatch({ ...raw([]), named: step.use });
    assert.equal(matches[0].parallel, "");
    assert.notEqual(matches[0].parallelOptions[0]?.name, "Holo");
    const [top] = withParallelHint(matches, step.hints);
    assert.equal(top.parallel, "");
    assert.equal(top.parallelOptions[0]?.name, "Holo");
    // A version the card itself settled is left alone.
    const settled = await topMatch({ ...raw(["SILVER HOLO"]), named: step.use });
    assert.equal(withParallelHint(settled.matches, ["Pink"]), settled.matches);
  });

  it("keeps CardSight's card and leaves the parallel blank when we don't list the set", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", { year: "2019", manufacturer: "Panini", releaseName: "Illusions Basketball", name: "Joel Embiid", number: "44", parallelSuggestions: [{ id: "p-1", name: "Emerald" }] }));
    const step = await pictureStepFrom(answer, stepDeps);
    assert.equal(step.use?.setKnown, false);
    const { matches } = await topMatch({ ...raw(["76ERS"]), named: step.use });
    const [top] = withParallelHint(matches, step.hints);
    assert.equal(top.playerName, "Joel Embiid");
    assert.equal(top.setBrand, "Panini Illusions");
    assert.equal(top.cardNumber, "44");
    assert.equal(top.parallel, "");
  });

  it("never takes a longer product for a shorter set of ours", () => {
    const named = namedCardFrom({ playerName: "Joel Embiid", year: "2019", setBrand: "Contenders Optic", maker: "Panini", sport: "Basketball", cardNumber: "9" }, SCAN_DIRECTORY);
    assert.equal(named.setKnown, false);
    assert.equal(named.setBrand, "Panini Contenders Optic");
  });

  it("shows the pick list when CardSight and our checklist disagree on the card #", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("High", { ...EMBIID, number: "51" }));
    const step = await pictureStepFrom(answer, stepDeps);
    assert.equal(step.use, null);
    // CardSight's card first, then the ones our 2019-20 Prizm checklist has him at: his base card, then his inserts.
    assert.deepEqual(
      step.choices.map((card) => card.cardNumber),
      ["51", "199", "14", "15"],
    );
    assert.ok(step.choices.every((card) => card.playerName === "Joel Embiid" && card.setBrand === "Panini Prizm"));
  });

  it("has nothing to disagree with when we have no checklist for the set, or the player isn't on it", () => {
    const named: NamedCard = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", setKnown: true, cardNumber: "51" };
    assert.equal(numberDisagreement(named, []), null);
    const list = [{ sport: "Basketball", yearLabel: "2019-20", product: "Panini Prizm", source: "test", read: "2026-12-15", teams: [], sections: [{ name: "Base", cards: [["1", "Someone Else", -1] as const] }] }];
    assert.equal(numberDisagreement(named, list), null);
  });

  it("shows the pick list for a Medium answer, in our own names", async () => {
    const answer = pictureAnswerFromCardSight(cardSight("Medium", { ...EMBIID, suggestions: [NACUA] }));
    const step = await pictureStepFrom(answer, stepDeps);
    assert.equal(step.use, null);
    assert.deepEqual(
      step.choices.map((card) => `${card.playerName} ${card.yearLabel} ${card.setBrand} #${card.cardNumber}`),
      ["Joel Embiid 2019-20 Panini Prizm #15", "Puka Nacua 2023 Donruss Optic #238"],
    );
  });

  it("lets a slab's grader, grade and cert from CardSight win, with our label read as the backup", async () => {
    const lines = ["PSA", "2018 PANINI PRIZM #280", "LUKA DONCIC", "SILVER PRIZM", "GEM MT 10", "12345678"];
    const answer = pictureAnswerFromCardSight(
      cardSight("High", { year: "2018", manufacturer: "Panini", releaseName: "Prizm Basketball", name: "Luka Doncic", number: "280" }, { grading: { confidence: "High", company: { name: "PSA" }, grade: { value: "9" }, certNumber: "87654321" } }),
    );
    const step = await pictureStepFrom(answer, stepDeps);
    assert.deepEqual(step.slab, { company: "PSA", grade: "9", cert: "87654321" });
    const told = await topMatch({ lines, backLines: null, image: null, kind: "slab", named: step.use, slabRead: step.slab });
    assert.deepEqual([told.top?.grade?.company, told.top?.grade?.number, told.top?.grade?.certNumber], ["PSA", "9", "87654321"]);
    assert.equal(told.top?.playerName, "Luka Doncic");
    // CardSight read the grader only: the label's own grade and cert stay.
    const partial = await topMatch({ lines, backLines: null, image: null, kind: "slab", slabRead: { company: "PSA", grade: "", cert: "" } });
    assert.deepEqual([partial.top?.grade?.company, partial.top?.grade?.number, partial.top?.grade?.certNumber], ["PSA", "10", "12345678"]);
  });

  it("keeps our own Authentic read when CardSight's grade for the slab is a word", async () => {
    const lines = ["BECKETT", "2023 DONRUSS OPTIC", "#238 PUKA NACUA", "AUTHENTIC", "AUTOGRAPH 10", "00018574573"];
    const own = await topMatch({ lines, backLines: null, image: null, kind: "slab" });
    assert.equal(own.top?.grade?.authentic, true);
    const answer = pictureAnswerFromCardSight(
      cardSight("High", NACUA, { grading: { confidence: "High", company: { name: "BGS" }, grade: { value: "Authentic" }, autoGrade: { value: "10" }, certNumber: "00018574573" } }),
    );
    const step = await pictureStepFrom(answer, stepDeps);
    const told = await topMatch({ lines, backLines: null, image: null, kind: "slab", named: step.use, slabRead: step.slab });
    assert.equal(told.top?.grade?.authentic, true);
    assert.equal(told.top?.grade?.number, own.top?.grade?.number);
    assert.notEqual(told.top?.grade?.number, "Authentic");
    assert.deepEqual([told.top?.grade?.company, told.top?.grade?.certNumber], ["BGS", "00018574573"]);
  });

  it("reads a slab the camera took for a card as a slab, and asks its version", async () => {
    const named = namedCardFrom({ playerName: "Joel Embiid", year: "2019", setBrand: "Prizm", maker: "Panini", sport: "Basketball", cardNumber: "15" }, SCAN_DIRECTORY);
    const { top } = await topMatch({ ...raw(["JOEL EMBIID", "76ERS"]), named, slabRead: { company: "BGS", grade: "9.5", cert: "0012345678" } });
    assert.deepEqual([top?.grade?.company, top?.grade?.number], ["BGS", "9.5"]);
    assert.equal(top?.parallel, "");
  });

  it("reads a card collectors confirmed as that card, with no checklist argument", async () => {
    const step = await pictureStepFrom({ source: "memory", card: { playerName: "Joel Embiid", year: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", sport: "Basketball" } }, stepDeps);
    assert.equal(step.source, "memory");
    assert.deepEqual(step.use, { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", setKnown: true, cardNumber: "15" });
  });
});

describe("the learning loop's row", () => {
  const match = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", cardNumber: "15", parallel: "Silver", grade: null };
  const proposed: NamedCard = { playerName: "Joel Embiid", sport: "Basketball", yearLabel: "2019-20", setBrand: "Panini Prizm", setKnown: true, cardNumber: "15" };
  const base = { hash: HASH, match, source: "cardsight" as const, proposed, rejected: false, found: false, confidence: "High" as const };

  it("saves our own final card, where it came from and whether it was corrected", () => {
    assert.deepEqual(feedbackFor(base), {
      hash: HASH,
      playerName: "Joel Embiid",
      sport: "Basketball",
      yearLabel: "2019-20",
      setBrand: "Panini Prizm",
      cardNumber: "15",
      parallel: "Silver",
      gradeCompany: "",
      grade: "",
      source: "cardsight",
      wasCorrected: false,
      confidence: "High",
    });
    assert.equal(feedbackFor({ ...base, source: "memory", match: { ...match, cardNumber: "77" } })?.wasCorrected, true);
    assert.equal(feedbackFor({ ...base, source: "pick_list" })?.source, "pick_list");
    assert.equal(feedbackFor({ ...base, source: "ocr", proposed: null, rejected: true })?.wasCorrected, true);
    assert.deepEqual([feedbackFor({ ...base, found: true })?.source, feedbackFor({ ...base, found: true })?.wasCorrected], ["ocr", true]);
  });

  it("keeps the grader and the grade, never the cert number", () => {
    const row = feedbackFor({ ...base, match: { ...match, grade: { company: "PSA", number: "10", qualifier: "", certNumber: "12345678", authentic: false, autoGrade: "" } } });
    assert.deepEqual([row?.gradeCompany, row?.grade], ["PSA", "10"]);
    assert.equal(JSON.stringify(row).includes("12345678"), false);
  });

  it("saves nothing without a photo fingerprint or a whole card", () => {
    assert.equal(feedbackFor({ ...base, hash: null }), null);
    assert.equal(feedbackFor({ ...base, match: { ...match, setBrand: "" } }), null);
    assert.equal(scanFeedbackFrom({ ...feedbackFor(base), hash: "nope" }), null);
    assert.equal(scanFeedbackFrom({ ...feedbackFor(base), yearLabel: "soon" }), null);
  });

  const post = (body: unknown) => new Request("http://localhost/api/scan/feedback", { method: "POST", body: JSON.stringify(body) });

  it("saves through the server, for the signed-in collector only", async () => {
    const saved: [string, unknown][] = [];
    const deps = { enabled: () => true, userId: async () => "user-1" as string | null, allow: async () => true, save: async (userId: string, feedback: unknown) => void saved.push([userId, feedback]) };
    // A user id in the body is ignored: the row is the signed-in collector's.
    const response = await respondFeedback(post({ ...feedbackFor(base), userId: "someone-else", user_id: "someone-else" }), deps);
    assert.deepEqual(await response.json(), { ok: true, stored: true });
    assert.deepEqual(saved, [["user-1", feedbackFor(base)]]);
    assert.equal((await respondFeedback(post(feedbackFor(base)), { ...deps, userId: async () => null })).status, 401);
    assert.equal((await respondFeedback(post({ hash: HASH }), deps)).status, 400);
  });

  it("doesn't crash when the scan_feedback table isn't there yet", async () => {
    const response = await respondFeedback(post(feedbackFor(base)), {
      enabled: () => true,
      userId: async () => "user-1",
      allow: async () => true,
      save: async () => {
        throw new Error('relation "public.scan_feedback" does not exist');
      },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, stored: false });
  });
});

/** Every .ts and .tsx file under a folder, tests and node_modules left out. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (name === "node_modules" || name.startsWith(".")) return [];
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("the key and the name stay on the server", () => {
  const files = ["app", "components", "lib"].flatMap((dir) => sources(join(process.cwd(), dir)));

  it("reads CARDSIGHT_API_KEY in one server-only file, and never with NEXT_PUBLIC", () => {
    const readers = files.filter((file) => readFileSync(file, "utf8").includes("CARDSIGHT_API_KEY")).map((file) => file.slice(process.cwd().length + 1));
    assert.deepEqual(readers.sort(), ["lib/scan/picture-respond.ts", "lib/scan/picture-server.ts"]);
    assert.match(readFileSync("lib/scan/picture-server.ts", "utf8"), /^import "server-only";/);
    assert.equal(files.some((file) => /NEXT_PUBLIC_CARDSIGHT/.test(readFileSync(file, "utf8"))), false);
  });

  it("calls CardSight from that one file only", () => {
    const callers = files.filter((file) => readFileSync(file, "utf8").includes("api.cardsight.ai")).map((file) => file.slice(process.cwd().length + 1));
    assert.deepEqual(callers, ["lib/scan/picture-server.ts"]);
  });

  it("never names the service, or says free, in what a collector reads", () => {
    for (const file of ["components/scan/scan-hub.tsx", "components/scan/confirm-sheet.tsx", "components/scan/pick-card.tsx", "lib/scan/confirm.ts"]) {
      const text = readFileSync(file, "utf8");
      // Strings only: a comment or a type name is not copy.
      const strings = text.match(/"[^"\n]*"|'[^'\n]*'|`[^`]*`/g) ?? [];
      assert.equal(strings.some((value) => /cardsight/i.test(value) && /\s/.test(value)), false, `${file} names the service in copy`);
      assert.equal(strings.some((value) => /\bfree\b/i.test(value) && /\s/.test(value) && !value.includes("/")), false, `${file} says free`);
    }
  });
});
