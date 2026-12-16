import type { ChecklistProduct } from "@/lib/cards/checklists";
import type { BakeoffCase } from "./bakeoff-fixtures";

/**
 * The slab-label set: a graded slab is named from its label strip and nothing else. Its parallel
 * is one on the set's own list or it is asked ("Which version?"), and a slab whose grader or
 * grade didn't read is asked ("Which grader?"), never priced or saved as a raw card.
 *
 * Every line is typed, not captured: the label as its grader prints it, a made-up cert, and the
 * words a card inside a case prints (the name again, the team, RATED ROOKIE). No photo, no person.
 * Boxes are what a current app build sends beside the lines ([x, y, width, height], 0...1, origin
 * bottom left: the label is the top of the crop, y near 1). A case with none is an older build.
 *
 * `asks` is what the scan must leave to the collector with the real product lists loaded, as
 * production loads them. A case with no `asks` must name the parallel and the grade.
 */

const box = (y: number, x = 0.05, width = 0.4) => [x, y, width, 0.03];

/** A PSA label for the 2023 Donruss Optic Puka Nacua #238, with the variety line given. */
const psa = (variety: string) => ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", variety, "GEM MT 10", "87654321"];
/** Where those seven label lines sit: three rows in the top strip. */
const PSA_BOXES = [box(0.93, 0.05, 0.1), box(0.93, 0.2), box(0.93, 0.7, 0.2), box(0.88), box(0.84), box(0.88, 0.7), box(0.84, 0.7)];
/**
 * The same label as a real PSA label lays it out, with no logo read: the year and set beside the
 * card #, the player beside "GEM MT", the variety beside "10", then the cert. Never "GEM MT 10" on one line.
 */
const PSA_ROWS = ["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "GEM MT", "STARS", "10", "87654321"];
const PSA_ROW_BOXES = [box(0.93), box(0.93, 0.75, 0.1), box(0.89), box(0.89, 0.75, 0.15), box(0.85), box(0.85, 0.8, 0.05), box(0.81, 0.7, 0.2)];
/** The card inside the case, as its front prints. */
const CARD_FRONT = ["RATED ROOKIE", "PUKA NACUA", "RAMS", "WR", "OPTIC"];
const CARD_BOXES = [box(0.62), box(0.12), box(0.08), box(0.05, 0.6, 0.1), box(0.7, 0.6, 0.2)];

const NACUA = { player: "Puka Nacua", year: "2023", set: "Donruss Optic", number: "238", run: null } as const;

function prizmVersions(versions: [string, number | null][]): ChecklistProduct {
  return {
    sport: "Basketball",
    yearLabel: "2022-23",
    product: "Panini Prizm",
    source: "fixture",
    read: "2026-12-16",
    teams: ["Houston Rockets"],
    sections: [{ name: "Base", cards: [["228", "Jabari Smith Jr.", 0]], versions }],
  };
}

export const SLAB_LABEL_BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Slab label: Nacua Stars PSA 10, the card's own words read too, each line's place sent",
    kind: "slab",
    front: [...psa("STARS"), ...CARD_FRONT],
    back: null,
    boxes: [...PSA_BOXES, ...CARD_BOXES],
    confidences: Array(12).fill(1),
    sources: Array(12).fill("card"),
    truth: { ...NACUA, parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars PSA 10, the card's words first and the label pass's lines last",
    kind: "slab",
    front: [...CARD_FRONT, ...psa("STARS")],
    back: null,
    boxes: [...CARD_BOXES, ...PSA_BOXES],
    confidences: Array(12).fill(1),
    sources: [...Array(5).fill("card"), ...Array(7).fill("label")],
    truth: { ...NACUA, parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars PSA 10, the card's own words read too, an older build (lines only)",
    kind: "slab",
    front: [...psa("STARS"), ...CARD_FRONT],
    back: null,
    // Nothing says which lines are the label's: the version is asked, Stars first. Never the card's words.
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, the PSA logo didn't read",
    kind: "slab",
    front: psa("STARS").slice(1),
    back: null,
    // An older build (lines only): nothing shows STARS starts the line, and Red Stars is on the list too.
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, no logo, the shape said card, the card's words read too",
    kind: "card",
    front: [...psa("STARS").slice(1), ...CARD_FRONT],
    back: null,
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, no logo and no grade line, the shape said card, the barcode gave the cert",
    kind: "card",
    front: ["2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "STARS", ...CARD_FRONT],
    back: null,
    barcodeCert: "87654321",
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars" },
  },
  {
    // A real PSA label prints the grade on two rows: "GEM MT", and "10" under it.
    name: "Slab label: Nacua Stars, the real two-row PSA grade (GEM MT / 10), no logo, no barcode, the shape said card, each line's place sent",
    kind: "card",
    front: [...PSA_ROWS, ...CARD_FRONT],
    back: null,
    boxes: [...PSA_ROW_BOXES, ...CARD_BOXES],
    confidences: Array(12).fill(1),
    sources: Array(12).fill("card"),
    asks: ["grade"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, the real two-row PSA grade, no logo, no barcode, the shape said card, an older build (lines only)",
    kind: "card",
    front: [...PSA_ROWS, ...CARD_FRONT],
    back: null,
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, the PSA rows read across (PUKA NACUA GEM MT / STARS 10), no logo, the shape said card",
    kind: "card",
    front: ["2023 DONRUSS OPTIC #238", "PUKA NACUA GEM MT", "STARS 10", "87654321", ...CARD_FRONT],
    back: null,
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, the two-row PSA grade with the cert lost to glare, no logo, the shape said card",
    kind: "card",
    front: PSA_ROWS.slice(0, 6),
    back: null,
    boxes: PSA_ROW_BOXES.slice(0, 6),
    confidences: Array(6).fill(1),
    sources: Array(6).fill("label"),
    asks: ["grade"],
    truth: { ...NACUA, parallel: "Stars" },
  },
  {
    // Graded as real, with no number: it is PSA Authentic, never a raw card.
    name: "Slab label: Nacua Stars PSA Authentic with an autograph grade, each line's place sent",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "AUTHENTIC", "STARS", "AUTO 10", "87654321"],
    back: null,
    boxes: [box(0.8, 0.4, 0.1), ...PSA_ROW_BOXES.slice(0, 5), box(0.85, 0.7, 0.15), PSA_ROW_BOXES[6]],
    confidences: Array(8).fill(1),
    sources: Array(8).fill("label"),
    truth: { ...NACUA, parallel: "Stars", grade: "PSA Authentic", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars, the label's right half covered (no card #, no grade, no cert)",
    kind: "slab",
    front: ["2023 DONRUSS OPTIC", "PUKA NACUA", "STARS"],
    back: null,
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars" },
  },
  {
    name: "Slab label: Nacua Stars, the label cut off under the grader (no grade, no card #)",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "PUKA NACUA", "STARS", "87654321"],
    back: null,
    asks: ["grade", "parallel"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Red Stars, STARS covered, the phone unsure of the line",
    kind: "slab",
    front: psa("RED"),
    back: null,
    boxes: PSA_BOXES,
    confidences: [1, 1, 1, 1, 0.3, 1, 1],
    sources: Array(7).fill("label"),
    // "Red" is a parallel on the list too (/99). A line the phone doubted never names one.
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Red Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Red Stars read as RED, another reading of the line has RED STARS",
    kind: "slab",
    front: psa("RED"),
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    alternates: [[], [], [], [], ["RED STARS"], [], []],
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Red Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: BGS 9.5 Nacua Holo with sub-grades",
    kind: "slab",
    front: ["BECKETT", "2023 DONRUSS OPTIC", "#238 PUKA NACUA", "HOLO", "GEM MINT 9.5", "CENTERING 9.5", "CORNERS 9.5", "EDGES 9.5", "SURFACE 10", "0012345678"],
    back: null,
    truth: { ...NACUA, parallel: "Holo", grade: "BGS 9.5", cert: "0012345678" },
  },
  {
    name: "Slab label: BGS Nacua Holo, the Beckett name didn't read, the sub-grades did",
    kind: "slab",
    front: ["2023 DONRUSS OPTIC", "#238 PUKA NACUA", "HOLO", "GEM MINT 9.5", "CENTERING 9.5", "CORNERS 9.5", "EDGES 9.5", "SURFACE 10", "0012345678"],
    back: null,
    truth: { ...NACUA, parallel: "Holo", grade: "BGS 9.5", cert: "0012345678" },
  },
  {
    name: "Slab label: SGC 10 Nacua Holo",
    kind: "slab",
    front: ["SGC", "2023 DONRUSS OPTIC", "PUKA NACUA", "#238 HOLO", "10 GM", "7654321"],
    back: null,
    truth: { ...NACUA, parallel: "Holo", grade: "SGC 10", cert: "7654321" },
  },
  {
    name: "Slab label: CGC 10 Nacua Holo",
    kind: "slab",
    front: ["CGC", "Puka Nacua", "2023 Donruss Optic", "#238 Holo", "GEM MINT 10", "4098765432"],
    back: null,
    truth: { ...NACUA, parallel: "Holo", grade: "CGC 10", cert: "4098765432" },
  },
  {
    name: "Slab label: Nacua Holo PSA 10, the card inside shows PINK, each line's place sent",
    kind: "slab",
    front: [...psa("HOLO"), "RATED ROOKIE", "PINK", "PUKA NACUA", "RAMS"],
    back: null,
    boxes: [...PSA_BOXES, box(0.62), box(0.4), box(0.12), box(0.08)],
    confidences: Array(11).fill(1),
    sources: Array(11).fill("card"),
    truth: { ...NACUA, parallel: "Holo", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Holo PSA 10, the card inside shows PINK, an older build (lines only)",
    kind: "slab",
    front: [...psa("HOLO"), "RATED ROOKIE", "PINK", "PUKA NACUA", "RAMS"],
    back: null,
    // Never Pink, never "Holo Pink": asked, Holo first.
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Holo", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua PSA 10, a base label, the card's own words read too, each line's place sent",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "#238", "PUKA NACUA", "GEM MT 10", "87654321", ...CARD_FRONT],
    back: null,
    boxes: [box(0.93, 0.05, 0.1), box(0.93, 0.2), box(0.93, 0.7, 0.2), box(0.88), box(0.88, 0.7), box(0.84, 0.7), ...CARD_BOXES],
    confidences: Array(11).fill(1),
    sources: Array(11).fill("card"),
    // A base label prints no variety line, and neither does one whose variety didn't read: asked, Base first.
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Base", grade: "PSA 10", cert: "87654321" },
  },
  {
    // The hidden word: STARS under a thumb or a glare streak. The phone reads RED, and is sure of it.
    name: "Slab label: Nacua Red Stars, STARS hidden, RED read sure with no other reading, each line's place sent",
    kind: "slab",
    front: psa("RED"),
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    // Red (/99) is on the list, and so is Red Stars: asked, Red first. Never named Red.
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Red Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Red Stars, RED hidden, STARS read sure but starting in from the label's left edge",
    kind: "slab",
    front: psa("STARS"),
    back: null,
    boxes: [...PSA_BOXES.slice(0, 4), box(0.84, 0.15, 0.3), ...PSA_BOXES.slice(5)],
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Red Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars PSA 10, the PSA logo didn't read, STARS at the label's left edge, each line's place sent",
    kind: "slab",
    front: psa("STARS").slice(1),
    back: null,
    boxes: PSA_BOXES.slice(1),
    confidences: Array(6).fill(1),
    sources: Array(6).fill("label"),
    asks: ["grade"],
    truth: { ...NACUA, parallel: "Stars", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars read as STAR5 (a letter read as a digit)",
    kind: "slab",
    front: psa("STAR5"),
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    // Asked, with Stars offered first. Never "Star5".
    asks: ["parallel"],
    truth: { ...NACUA, parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars PSA 10, the card # read without its # on a line of its own (238)",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "238", "PUKA NACUA", "STARS", "GEM MT 10", "87654321"],
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    // The store's 2023 Optic checklist has Nacua at 238: that is the card #.
    truth: { ...NACUA, parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Stars PSA 10, a number alone that is not his card # (239) stays open",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "239", "PUKA NACUA", "STARS", "GEM MT 10", "87654321"],
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    truth: { ...NACUA, number: "", parallel: "Stars", grade: "PSA 10", cert: "87654321" },
  },
  {
    // An insert named where the parallel goes. The store's checklist has Stroud at 2 in Downtown.
    name: "Slab label: Stroud Downtown PSA 10, the insert on the variety line",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "#2", "C.J. STROUD", "DOWNTOWN", "GEM MT 10", "87654321"],
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    truth: { player: "CJ Stroud", year: "2023", set: "Donruss Optic", number: "2", run: null, parallel: "Base", grade: "PSA 10", cert: "87654321" },
  },
  {
    name: "Slab label: Nacua Light It Up Holo PSA 10, the insert and its parallel on one line",
    kind: "slab",
    front: ["PSA", "2023 DONRUSS OPTIC", "#16", "PUKA NACUA", "LIGHT IT UP-HOLO", "GEM MT 10", "87654321"],
    back: null,
    boxes: PSA_BOXES,
    confidences: Array(7).fill(1),
    sources: Array(7).fill("label"),
    truth: { ...NACUA, number: "16", parallel: "Holo", grade: "PSA 10", cert: "87654321" },
  },
  {
    // Before 1993 there were no parallels: a base label read whole is the base card.
    name: "Slab label: 1986 Fleer Michael Jordan PSA 8, a vintage base label",
    kind: "slab",
    front: ["PSA", "1986 FLEER", "#57", "MICHAEL JORDAN", "NM-MT 8", "12345678"],
    back: null,
    boxes: [box(0.93, 0.05, 0.1), box(0.93, 0.2), box(0.93, 0.7, 0.2), box(0.88), box(0.88, 0.7), box(0.84, 0.7)],
    confidences: Array(6).fill(1),
    sources: Array(6).fill("label"),
    truth: { player: "Michael Jordan", year: "1986-87", set: "Fleer", number: "57", run: null, parallel: "Base", grade: "PSA 8", cert: "12345678" },
  },
  {
    name: "Slab label: Jabari Smith Jr. Red Ice PSA 9, longer than Red and True Red",
    kind: "slab",
    front: ["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", "Red Ice", "MINT 9", "12345678"],
    back: null,
    checklist: [prizmVersions([["Base", null], ["Red", 299], ["True Red", 75], ["Red Ice", null]])],
    truth: { player: "Jabari Smith Jr.", year: "2022-23", set: "Panini Prizm", number: "228", parallel: "Red Ice", run: null, grade: "PSA 9", cert: "12345678", sport: "Basketball" },
  },
  {
    name: "Slab label: Jabari Smith Jr. Red Ice PSA 9, the checklist has Red and True Red but not Red Ice",
    kind: "slab",
    front: ["PSA", "2022 PANINI PRIZM", "#228", "JABARI SMITH JR.", "Red Ice", "MINT 9", "87654321"],
    back: null,
    checklist: [prizmVersions([["Base", null], ["Red", 299], ["True Red", 75]])],
    // The fixture list has no Red Ice. The stored 2022-23 Prizm list does, so with the real files the version is Red Ice.
    truth: { player: "Jabari Smith Jr.", year: "2022-23", set: "Panini Prizm", number: "228", parallel: "Red Ice", run: null, grade: "PSA 9", cert: "87654321", sport: "Basketball" },
  },
  {
    name: "Slab label: James Harden Autograph - Blue PSA 9",
    kind: "slab",
    front: ["PSA", "2009-10 UPPER DECK DRAFT EDITION", "#40", "JAMES HARDEN", "Autograph - Blue", "MINT 9", "22334455"],
    back: null,
    checklist: [
      {
        sport: "Basketball",
        yearLabel: "2009-10",
        product: "Upper Deck",
        source: "fixture",
        read: "2026-12-16",
        teams: ["Oklahoma City Thunder"],
        sections: [{ name: "Base", cards: [["40", "James Harden", 0]], versions: [["Base", null], ["Blue", null], ["Red", null]] }],
      },
    ],
    truth: { player: "James Harden", year: "2009-10", set: "Upper Deck", number: "40", parallel: "Blue", run: null, auto: true, grade: "PSA 9", cert: "22334455", sport: "Basketball" },
  },
];

/** A signed slab with no card number. Not in the slab-label set: that set requires a named parallel. */
export const SLAB_AUTO_BAKEOFF_CASES: BakeoffCase[] = [
  {
    name: "Slab label: Makai Lemon 2026 Inception, signed, no card number",
    kind: "slab",
    front: ["PSA", "2026 TOPPS INCEPTION", "MAKAI LEMON", "AU", "GEM MT 10", "99887766"],
    back: null,
    checklist: [
      {
        sport: "Football",
        yearLabel: "2026",
        product: "Topps Inception",
        source: "fixture",
        read: "2026-12-16",
        teams: ["Philadelphia Eagles"],
        sections: [
          { name: "Base", cards: [["12", "Makai Lemon", 0]] },
          { name: "Rookie Autograph Variations", cards: [["RAV-ML", "Makai Lemon", 0]] },
        ],
      },
    ],
    truth: { player: "Makai Lemon", year: "2026", set: "Topps Inception", number: "", parallel: "", run: null, auto: true, grade: "PSA 10", cert: "99887766", sport: "Football" },
  },
];
