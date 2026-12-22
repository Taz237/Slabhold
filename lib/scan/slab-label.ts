import { GRADE_QUALIFIERS, SETS, parseYearLabel, resolveGradingCompany } from "@/lib/card-options";
import { linesSayReprint } from "./reprint";

/**
 * Reads the text on a graded slab's label (PSA, BGS, SGC, CGC) into the
 * fields Add card saves. Pure: it takes OCR lines in label order, top to
 * bottom, and never looks anything up. The matcher checks the result
 * against the catalog later, so text it is unsure of stays as printed.
 */

export type SlabLabelRead = {
  /** PSA, BGS, SGC, CGC (or another known grader). Empty when unknown. */
  grader: string;
  /** "10", "9.5". Empty for Authentic or when no grade was read. */
  gradeNumber: string;
  /** OC, MK, ST, PD, OF or MC. */
  gradeQualifier: string;
  /** PSA "AUTHENTIC": graded as real, with no number. */
  authentic: boolean;
  /** Autograph grade on a dual-grade label. */
  autoGrade: string;
  /** As printed, leading zeros kept. Private: never put it in a URL. */
  certNumber: string;
  /** "2018" or "2023-24", as printed. */
  yearLabel: string;
  /** A name from SETS when the label's set words match one. */
  setName: string;
  /** The set words as printed. */
  setText: string;
  /** Without the leading #. */
  cardNumber: string;
  /** The player line as printed. The matcher checks it against the directory. */
  playerText: string;
  /** Parallel or insert words, such as "SILVER PRIZM". */
  varietyText: string;
  isRookie: boolean;
  /** A stamped serial on the label: "432/499", or "/99" (number ""). Null when none. */
  serial: { number: string; run: string } | null;
  /** BGS-style centering, corners, edges and surface lines were read. */
  hasSubgrades: boolean;
  /** The lines left after grader, grade and cert lines are taken out. */
  cardLines: string[];
  /**
   * Lines read outside the label's own block (after its last line, or before its first), when the
   * caller couldn't say where each line sat: most likely words off the card inside the case
   * ("RATED ROOKIE", the team). They are never part of the variety. Missing when there are none.
   */
  strayLines?: string[];
  /**
   * A number alone on a line of the label (1 to 4 digits), when no card # was read: most likely the
   * card # whose "#" didn't read. Never used as the card # unless a checklist has the player there.
   */
  bareNumber?: string;
  /** The bare number is shaped like a grade (1 to 10): only the checklist's base set can confirm it, never an insert. */
  bareNumberBaseOnly?: true;
  /** A line the variety came from starts in from the label's left edge (SlabLabelOptions.indented): a word before it may be hidden. */
  varietyIndented?: true;
  /** Every line the variety came from starts at the label's left edge, as the phone placed them: no word before it is hidden. */
  varietyAtMargin?: true;
  /** The variety is the version the collector picked ("Which version?"), not a read of the label. */
  versionPicked?: true;
  /** A line the variety came from was read unsure (SlabLabelOptions.unsure). */
  varietyUnsure?: true;
  /** The lines were the label strip alone (SlabLabelOptions.labelOnly). */
  labelOnly?: true;
  /** The grade words as the label printed them ("GEM MT", "NM-MT"), upper case. Missing when none were read. */
  gradeWords?: string;
  /** The grade's number was read off the label, not only worked out from its words. */
  gradeNumberRead?: true;
  /**
   * The number wasn't read and the grade words fit more than one grade on this grader's scale
   * (PSA "NM-MT" is 8, and 8.5 when its "+" went unread): the grades they can mean, highest first.
   * The grade number is then left empty, so it is asked ("Which grade?"), never guessed.
   */
  gradeChoices?: string[];
  /** A line says REPRINT, REPRINTS, REPRINTED or FACSIMILE (lib/scan/reprint.ts): never the original card. */
  reprint?: true;
};

export type SlabLabelOptions = {
  /** A grader the collector picked, used when no grader word is read. */
  graderHint?: string;
  /**
   * How sure the caller is that a line names a player it knows (0 to 1). The label can be read
   * upside down or with a wrapped set line, so the player line is the one that names a player,
   * wherever it sits. Without it (or with no hit), the first line shaped like a name is used.
   */
  playerScore?: (line: string) => number;
  /**
   * The lines are the slab's label strip and nothing else (the phone said where each line sat, and
   * label-strip.ts kept the strip). Every line left over is then the label's own. Without it the
   * card inside the case may be among the lines, so only a line inside the label's own block
   * (between its first and last year, set, card #, player, grader, grade-word or cert line) can
   * be the variety.
   */
  labelOnly?: boolean;
  /** The version the collector picked. It is the variety, whatever the label's own lines say. */
  version?: string;
  /** One flag per entry of `lines`: the phone was unsure of that line. */
  unsure?: readonly boolean[];
  /** One flag per entry of `lines`: the line starts in from the label's left edge, where its other lines start. */
  indented?: readonly boolean[];
};

const MAX_LINES = 60;
const MAX_LINE_LENGTH = 200;

/** Grade words, longest first so "NM-MT+" wins over "NM". */
const DESCRIPTORS = [
  "GEM MINT",
  "GEM-MT",
  "GEM MT",
  "PRISTINE",
  "NM-MT+",
  "NM-MT",
  "NM/MT+",
  "NM/MT",
  "NM MT",
  "EX-MT+",
  "EX-MT",
  "VG-EX+",
  "VG-EX",
  "MINT+",
  "MINT",
  // SGC's short forms: 10 PRI, 10 GM, 9.5 MT+, 9 MT, 8.5 NM/MT+.
  "MT+",
  "MT",
  "GEM",
  "GM",
  "PRI",
  "NM+",
  "NM",
  "EX+",
  "EX",
  "VG+",
  "VG",
  "GOOD+",
  "GOOD",
  "FAIR",
  "FR",
  "POOR",
  "PR",
] as const;

/** The number each grade word stands for, used only when the number was not read. */
const DESCRIPTOR_NUMBERS: Record<string, string> = {
  PRISTINE: "10",
  "GEM MT": "10",
  "MINT+": "9.5",
  MINT: "9",
  "NM-MT+": "8.5",
  "NM-MT": "8",
  "NM+": "7.5",
  NM: "7",
  "EX-MT+": "6.5",
  "EX-MT": "6",
  "EX+": "5.5",
  EX: "5",
  "VG-EX+": "4.5",
  "VG-EX": "4",
  "VG+": "3.5",
  VG: "3",
  "GOOD+": "2.5",
  GOOD: "2",
  FAIR: "1.5",
  FR: "1.5",
  POOR: "1",
  PR: "1",
};

const SUBGRADE_LINE = /^(CENTERING|CORNERS|EDGES|SURFACE)\b/i;
const AUTO_GRADE_LINE = /^AUTO(?:GRAPH)?(?:\s+GRADE)?\s*:?\s*(\S+)$/i;
const BOILERPLATE = /^(CARDS?|GRADING|SERVICES?|AUTHENTICATION|COLLECTIBLES|DNA|INC\.?|LLC)$/i;
const CARD_NUMBER = /(?:#|\bNO\.)\s*([A-Z0-9]+(?:-[A-Z0-9]+)*)/i;
/** A bare number (1 to 4 digits) ending the year-and-set line: the card # whose "#" didn't read. */
const BARE_LABEL_NUMBER = /^(.*?)(?:^|\s)(\d{1,4})$/;
const YEAR_START = /^(\d{4}(?:\s*-\s*\d{2})?)\b\s*(.*)$/;
const GRADE_NUMBER = "(?:10|[1-9](?:\\.5)?)";
/** Four grade numbers in a row: BGS subgrades printed without their words. */
const SUBGRADE_ROW = new RegExp(`^(?:${GRADE_NUMBER}\\s+){3}${GRADE_NUMBER}$`);
/**
 * A grade at the end of a card line, when the label's rows are read across:
 * "LUKA DONCIC GEM MT". Only grade words that can't be card text.
 */
const TRAILING_GRADE = new RegExp(
  `^(.*\\S)\\s+((?:GEM[\\s-]MINT|GEM[\\s-]MT|PRISTINE|NM-MT\\+?|EX-MT\\+?|VG-EX\\+?|MINT\\+?)(?:\\s+${GRADE_NUMBER})?)$`,
  "i",
);
const TRAILING_NUMBER = new RegExp(`^(.*\\S)\\s+(${GRADE_NUMBER})$`);
/** "432/499", "/99", "#/99". A season written 2023/24 is not a serial. */
const LABEL_SERIAL = /(?:#\s*)?(?:(\d{1,4})\s*)?\/\s*(\d{1,4})\b/;
/** PSA shortens Chrome: "BOWMAN CHR.", "TOPPS CHR. UPDATE", "BOWMAN CHR.PROSPECTS". */
const CHROME_SHORT = /\bCHR\b\.?/gi;
/** A rookie mark hanging off the player line: "JUSTIN HERBERT - RC", "ELLY DE LA CRUZ RC". */
const ROOKIE_TAIL = /\s*[-–—]?\s*\b(?:RC|ROOKIE(?:\s+CARD)?)\b\.?\s*$/i;
/** Words a label prints that are never part of a player's name. */
const NOT_NAME_WORDS = new Set([
  // Not Topps x Bob Ross: "BOB" and "ROSS" are names (BOB COUSY, ROSS CHASTAIN).
  ...SETS.filter((name) => name !== "Topps x Bob Ross").flatMap((name) => name.toUpperCase().split(/[\s&-]+/)),
  "PROSPECT", "PROSPECTS", "AUTOGRAPH", "AUTOGRAPHS", "AUTO", "AUTOS", "ROOKIE", "ROOKIES", "RC", "TICKET", "REFRACTOR",
  "XFRACTOR", "SUPERFRACTOR", "PRIZM", "PRIZMS", "SILVER", "GOLD", "RED", "BLUE", "GREEN", "ORANGE", "PURPLE", "PINK",
  "BLACK", "WHITE", "YELLOW", "AQUA", "BRONZE", "HOLO", "MOJO", "WAVE", "SHIMMER", "ICE", "TIGER", "STRIPE", "ZEBRA",
  "CAMO", "DISCO", "HYPER", "SCOPE", "LAZER", "LASER", "NEON", "ATOMIC", "SPECKLE", "SEPIA", "YOUNG", "GUNS", "RATED",
  "1ST", "FIRST", "DEBUT", "BASE", "INSERT", "PARALLEL", "VARIATION", "EDITION", "NUMBERED", "PATCH", "RELIC", "JERSEY",
  "CARD", "CARDS", "SP", "SSP", "THE", "OF", "AND",
]);

/** A line shaped like a person's name: two to four words of letters, none a label word. */
function looksLikeName(line: string): boolean {
  const words = line.replace(ROOKIE_TAIL, "").split(/\s+/).filter(Boolean);
  if (words.length < 2 || words.length > 4) return false;
  return words.every((word) => /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.'’-]*$/.test(word) && !NOT_NAME_WORDS.has(word.toUpperCase().replace(/[.'’]/g, "")));
}

function emptyRead(): SlabLabelRead {
  return {
    grader: "",
    gradeNumber: "",
    gradeQualifier: "",
    authentic: false,
    autoGrade: "",
    certNumber: "",
    yearLabel: "",
    setName: "",
    setText: "",
    cardNumber: "",
    playerText: "",
    varietyText: "",
    isRookie: false,
    serial: null,
    hasSubgrades: false,
    cardLines: [],
  };
}

/** The lines trimmed, each with its place in the list the caller gave. */
function cleanLines(lines: readonly string[]): { line: string; at: number }[] {
  const out: { line: string; at: number }[] = [];
  lines.forEach((raw, at) => {
    if (typeof raw !== "string" || out.length >= MAX_LINES) return;
    const line = raw.slice(0, MAX_LINE_LENGTH).replace(/\s+/g, " ").trim();
    if (line) out.push({ line, at });
  });
  return out;
}

/** "1O" and "I0" read for 10. Other tokens pass through. */
function gradeNumberToken(token: string): string {
  const fixed = /^[1Il][O0o]$/.test(token) ? "10" : token;
  if (!/^(10|[1-9](?:\.5)?)$/.test(fixed)) return "";
  return fixed;
}

/** 7 to 12 digits, allowing O for 0 and I or l for 1 when most are real digits. */
function certToken(token: string): string {
  if (!/^[0-9OIl]{7,12}$/.test(token)) return "";
  const digits = token.replace(/[^0-9]/g, "").length;
  if (digits < token.length - 2) return "";
  return token.replace(/O/g, "0").replace(/[Il]/g, "1");
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const DESCRIPTOR_PATTERN = new RegExp(
  `(?:^|\\s)(${DESCRIPTORS.map(escapeRegExp).join("|")})(?=\\s|$)`,
  "i",
);
const QUALIFIER_PATTERN = new RegExp(`(?:^|\\s)\\(?(${GRADE_QUALIFIERS.join("|")})\\)?(?=\\s|$)`, "i");

/** PSA writes GEM MT, others GEM MINT. Spelling variants share one key. */
const DESCRIPTOR_ALIASES: Record<string, string> = {
  "GEM-MT": "GEM MT",
  "NM MT": "NM-MT",
  "NM/MT": "NM-MT",
  "NM/MT+": "NM-MT+",
  MT: "MINT",
  "MT+": "MINT+",
  GM: "GEM MT",
  GEM: "GEM MT",
  PRI: "PRISTINE",
};

function canonicalDescriptor(word: string): string {
  const upper = word.toUpperCase();
  return DESCRIPTOR_ALIASES[upper] ?? upper;
}

type GradeLine = {
  number: string;
  descriptor: string;
  /** The grade words as printed, upper case ("GEM-MT"), before spelling variants share one key. */
  words: string;
  qualifier: string;
  authentic: boolean;
  /** The line's place in the caller's list. Missing for a grade read off the end of a card line. */
  at?: number;
  /** Read on the grader's own line ("PSA 10", or the grade the collector picked): a grade, never a card #. */
  withGrader?: true;
};

/**
 * A half point read in pieces, alone on its line: ".5" or ",5" (the whole number is elsewhere or
 * unread), or "8 .5", "8,5", "8. 5" (the two split by a space or a comma). "8.5" is a grade number
 * as it stands and is not one of these.
 */
const HALF_PIECE = /^(?:([1-9])\s?[.,]\s?|[.,]\s?)5$/;

/** A half-point piece: the whole number read with it ("" for ".5" alone), and its place in the caller's list. */
type HalfPiece = { whole: string; at: number; line: string };

function readHalfPiece(line: string, at: number): HalfPiece | null {
  if (/^[1-9]\.5$/.test(line)) return null;
  const match = HALF_PIECE.exec(line);
  return match ? { whole: match[1] ?? "", at, line } : null;
}

/** A grade-shaped number with no grade word, qualifier or AUTHENTIC beside it. */
function isBareNumber(line: GradeLine): boolean {
  return Boolean(line.number) && !line.descriptor && !line.qualifier && !line.authentic && !line.withGrader;
}

/** A line made only of grade words, a grade number and a qualifier. Null otherwise. */
function readGradeLine(line: string): GradeLine | null {
  let rest = ` ${line.toUpperCase()} `;
  let authentic = false;
  if (/\sAUTHENTIC\s/.test(rest)) {
    authentic = true;
    rest = rest.replace(/\sAUTHENTIC\s/, " ");
  }
  let descriptor = "";
  let words = "";
  const descriptorMatch = DESCRIPTOR_PATTERN.exec(rest);
  if (descriptorMatch) {
    words = descriptorMatch[1].toUpperCase();
    descriptor = canonicalDescriptor(descriptorMatch[1]);
    rest = rest.replace(descriptorMatch[0], " ");
  }
  let qualifier = "";
  const qualifierMatch = QUALIFIER_PATTERN.exec(rest);
  if (qualifierMatch) {
    qualifier = qualifierMatch[1].toUpperCase();
    rest = rest.replace(qualifierMatch[0], " ");
  }
  let number = "";
  const tokens = rest.trim().split(" ").filter(Boolean);
  const left: string[] = [];
  for (const token of tokens) {
    const value = number ? "" : gradeNumberToken(token);
    if (value) number = value;
    else left.push(token);
  }
  if (left.length > 0) return null;
  if (!number && !descriptor && !qualifier && !authentic) return null;
  return { number, descriptor, words, qualifier, authentic };
}

/**
 * The half grade a half-point piece and the grade words make, or "" when they don't join cleanly.
 * "8 .5" beside NM-MT or NM-MT+ is 8.5: the whole number is the one the words stand for, or the
 * half grade is. ".5" alone takes its whole number from a grade number on the line just above it,
 * else from the words (NM-MT and ".5" is 8.5). Gem words name no single half grade without a
 * number, and PSA grades no 9.5.
 */
function joinedHalfGrade(piece: HalfPiece, described: GradeLine, numbered: GradeLine | undefined, grader: string): string {
  const fromWords = described.descriptor === "GEM MINT" ? ["9.5"] : [impliedNumber(described.descriptor, grader)].filter(Boolean);
  // What the words allow: the half grade itself (NM-MT+ is 8.5), or the half above their whole number (NM-MT is 8).
  const allowed = fromWords.map((number) => (number.includes(".") ? number : Number(number) < 10 ? `${number}.5` : ""));
  let whole = piece.whole;
  if (!whole && numbered) {
    // A grade number already read: the ".5" is its half only on the line right after it.
    if (numbered.number.includes(".") || numbered.at == null || numbered.at !== piece.at - 1) return "";
    whole = numbered.number;
  } else if (whole && numbered) {
    return "";
  }
  if (whole) return allowed.includes(`${whole}.5`) ? `${whole}.5` : "";
  // ".5" alone: the words must name exactly one half grade.
  if (described.descriptor === "GEM MINT" || allowed.length !== 1 || !allowed[0]) return "";
  return grader === "PSA" && allowed[0] === "9.5" ? "" : allowed[0];
}

function impliedNumber(descriptor: string, grader: string): string {
  if (!descriptor) return "";
  if (descriptor === "GEM MINT") {
    if (grader === "BGS") return "9.5";
    if (grader === "SGC" || grader === "CGC") return "10";
    return "";
  }
  if (descriptor === "PRISTINE") return "10";
  return DESCRIPTOR_NUMBERS[descriptor] ?? "";
}

/** Graders whose scale is written out below. Any other grader's words fill the grade as they always have. */
const SCALED_GRADERS = new Set(["PSA", "BGS", "SGC", "CGC"]);
/** Graders that give a 9.5 under "MINT+" (SGC "9.5 MT+", CGC "MINT+ 9.5"). PSA grades no 9.5; Beckett's 9.5 is GEM MINT. */
const MINT_PLUS_GRADERS = new Set(["SGC", "CGC"]);

/**
 * Every grade the words alone can mean on the grader's scale, highest first. One entry: the words
 * name that grade. Two: the number has to be asked. A half grade is the whole grade's words with a
 * small "+" ("NM-MT+ 8.5"), the piece of a label most easily left unread, so words read without
 * one fit the whole grade and the half above it, where that grader gives that half. The lowest half
 * has words of its own (FR, FAIR 1.5), and no grader here gives a half above 10. CGC printed
 * GEM MINT on its 9.5 until 2023 and prints it on its 10 now.
 */
function gradesFromWords(descriptor: string, grader: string): string[] {
  const implied = impliedNumber(descriptor, grader);
  if (!implied || !SCALED_GRADERS.has(grader)) return implied ? [implied] : [];
  if (descriptor === "GEM MINT") return grader === "CGC" ? ["10", "9.5"] : [implied];
  if (implied.includes(".")) return [implied];
  const whole = Number(implied);
  if (whole >= 10 || whole <= 1) return [implied];
  if (whole === 9 && !MINT_PLUS_GRADERS.has(grader)) return [implied];
  return [`${implied}.5`, implied];
}

/** The grader a line names, when the rest of the line is boilerplate, a cert or a grade. */
function readGraderLine(line: string): { grader: string; rest: string } | null {
  const parts = line.split(/[\s/]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const grader = resolveGradingCompany(parts[0]);
  if (!grader) return null;
  const rest = parts
    .slice(1)
    .filter((word) => !BOILERPLATE.test(word))
    .join(" ");
  if (!rest) return { grader, rest };
  if (certFromLine(rest) || readGradeLine(rest)) return { grader, rest };
  return null;
}

function certFromLine(line: string): string {
  const upper = line.toUpperCase();
  if (/\bCERT/.test(upper)) {
    for (const token of upper.replace(/[#:]/g, " ").split(" ")) {
      const cert = certToken(token);
      if (cert) return cert;
    }
    return "";
  }
  const tokens = line.split(" ");
  if (tokens.length !== 1) return "";
  return certToken(tokens[0]);
}

type SetMatch = { setName: string; setText: string; rest: string };

/** Other ways a label prints a set's name. The longest match still wins. */
const LABEL_SPELLINGS: Readonly<Record<string, readonly string[]>> = {
  "Bowman U Best": ["BOWMAN UNIVERSITY BEST", "BOWMAN'S BEST UNIVERSITY", "BOWMANS BEST UNIVERSITY", "BOWMAN BEST UNIVERSITY", "BOWMAN'S BEST U", "BOWMANS BEST U", "BOWMAN BEST U"],
};

/** Longest SETS name at the start of `text`, counting a leading "Panini" it skipped. */
function matchSet(text: string): SetMatch {
  const words = text.split(" ").filter(Boolean);
  const upper = words.map((word) => word.toUpperCase());
  let best: { name: string; used: number } | null = null;
  for (const name of SETS) {
    const nameWords = name.toUpperCase().split(" ");
    const variants = [nameWords, ...(LABEL_SPELLINGS[name] ?? []).map((spelling) => spelling.split(" "))];
    if (nameWords[0] === "PANINI" && nameWords.length > 1) variants.push(nameWords.slice(1));
    for (const variant of variants) {
      for (const skip of upper[0] === "PANINI" && variant[0] !== "PANINI" ? [0, 1] : [0]) {
        const slice = upper.slice(skip, skip + variant.length);
        if (slice.length !== variant.length || slice.some((word, i) => word !== variant[i])) continue;
        const used = skip + variant.length;
        if (!best || used > best.used) best = { name, used };
      }
    }
  }
  if (!best) return { setName: "", setText: words.join(" "), rest: "" };
  return {
    setName: best.name,
    setText: words.slice(0, best.used).join(" "),
    rest: words.slice(best.used).join(" "),
  };
}

export function readSlabLabel(lines: readonly string[], options: SlabLabelOptions = {}): SlabLabelRead {
  const read = emptyRead();
  const gradeLines: GradeLine[] = [];
  const cardLines: string[] = [];
  /** Each card line's place in the caller's list. */
  const cardAt: number[] = [];
  /** The places of the label's own grader, grade-word, sub-grade and cert lines. */
  const anchors: number[] = [];
  let logoGrader = "";
  /** Half-point pieces alone on their lines (".5", "8 .5"): joined to the grade below, or the grade is left open. */
  const halfPieces: HalfPiece[] = [];

  const classify = (line: string, at: number, withGrader = false) => {
    if (SUBGRADE_LINE.test(line)) {
      read.hasSubgrades = true;
      anchors.push(at);
      return;
    }
    const auto = AUTO_GRADE_LINE.exec(line);
    if (auto && gradeNumberToken(auto[1])) {
      read.autoGrade = gradeNumberToken(auto[1]);
      anchors.push(at);
      return;
    }
    const graderLine = readGraderLine(line);
    if (graderLine) {
      if (!logoGrader) logoGrader = graderLine.grader;
      anchors.push(at);
      if (graderLine.rest) classify(graderLine.rest, at, true);
      return;
    }
    const cert = certFromLine(line);
    if (cert) {
      if (!read.certNumber) read.certNumber = cert;
      anchors.push(at);
      return;
    }
    if (/\bCERT/i.test(line)) {
      anchors.push(at);
      return;
    }
    if (SUBGRADE_ROW.test(line)) {
      read.hasSubgrades = true;
      anchors.push(at);
      return;
    }
    const half = withGrader ? null : readHalfPiece(line, at);
    if (half) {
      halfPieces.push(half);
      return;
    }
    const grade = readGradeLine(line);
    if (grade) {
      gradeLines.push({ ...grade, at, ...(withGrader ? { withGrader: true as const } : {}) });
      // A number alone ("10") is also a jersey number on the card inside: only grade words mark the label.
      if (grade.descriptor || grade.authentic) anchors.push(at);
      return;
    }
    if (line.split(" ").every((word) => BOILERPLATE.test(word))) return;
    // Rows read across: the grade words sit at the end of a card line.
    const tail = TRAILING_GRADE.exec(line);
    const tailGrade = tail ? readGradeLine(tail[2]) : null;
    if (tail && tailGrade) {
      gradeLines.push(tailGrade);
      cardLines.push(tail[1].trim());
      cardAt.push(at);
      anchors.push(at);
      return;
    }
    cardLines.push(line);
    cardAt.push(at);
  };

  // The collector's own pick is never read as a label line: it is the variety, below.
  const version = (options.version ?? "").replace(/\s+/g, " ").trim();
  const given = [...lines];
  if (version) {
    const picked = given.map((line) => (typeof line === "string" ? line.replace(/\s+/g, " ").trim().toUpperCase() : "")).lastIndexOf(version.toUpperCase());
    if (picked >= 0) given.splice(picked, 1);
  }
  for (const { line, at } of cleanLines(given)) classify(line, at);
  if (linesSayReprint(given)) read.reprint = true;

  read.grader =
    logoGrader ||
    resolveGradingCompany(options.graderHint ?? "") ||
    (read.hasSubgrades ? "BGS" : "");

  read.authentic = gradeLines.some((line) => line.authentic);
  read.gradeQualifier = gradeLines.find((line) => line.qualifier)?.qualifier ?? "";
  const described = gradeLines.find((line) => line.descriptor);
  const expected = !described
    ? []
    : described.descriptor === "GEM MINT"
      ? ["10", "9.5"]
      : [impliedNumber(described.descriptor, read.grader)].filter(Boolean);
  // A number alone on a line ("7") is shaped like a grade and like a card # whose "#" didn't read.
  // A grade printed with its words always wins. Next to bare grade words ("GEM"), the grade's own
  // number is the one those words stand for. A half point ("9.5") is never a card #.
  const bare = gradeLines.filter(isBareNumber);
  const halves = bare.filter((line) => line.number.includes("."));
  let numbered: GradeLine | undefined =
    gradeLines.find((line) => line.number && !isBareNumber(line)) ??
    (described ? bare.find((line) => expected.includes(line.number)) : undefined);
  // Rows read across: the grade's number can end a card line ("SILVER PRIZM 10"). It only counts
  // when it is the number the grade words stand for, so a set's "SERIES 2" is never a grade.
  if (!numbered && described) {
    for (let i = 0; i < cardLines.length && !numbered; i += 1) {
      const match = TRAILING_NUMBER.exec(cardLines[i]);
      if (!match || !expected.includes(match[2]) || /\bSERIES$/i.test(match[1])) continue;
      numbered = { number: match[2], descriptor: "", words: "", qualifier: "", authentic: false };
      cardLines[i] = match[1].trim();
    }
  }
  if (!numbered && halves.length === 1) numbered = halves[0];

  // A half point read in pieces beside grade words. The words alone stand for the whole number
  // below (NM-MT is 8), so the grade is never filled from them here: it is the half grade when the
  // pieces join cleanly, and open otherwise.
  let halfOpen = false;
  /** The bare whole number a ".5" on the next line was joined to: part of the grade, never the card #. */
  const halfWhole = numbered && isBareNumber(numbered) ? numbered : undefined;
  if (halfPieces.length > 0 && !described) {
    // No grade words: as before, the piece is a line of the label like any other.
    for (const piece of halfPieces) {
      const index = cardAt.findIndex((place) => place > piece.at);
      cardLines.splice(index < 0 ? cardLines.length : index, 0, piece.line);
      cardAt.splice(index < 0 ? cardAt.length : index, 0, piece.at);
    }
  } else if (halfPieces.length > 0 && described) {
    const joined = halfPieces.length === 1 ? joinedHalfGrade(halfPieces[0], described, numbered, read.grader) : "";
    if (joined) numbered = { number: joined, descriptor: "", words: "", qualifier: "", authentic: false, at: halfPieces[0].at };
    else {
      numbered = undefined;
      halfOpen = true;
    }
    anchors.push(...halfPieces.map((piece) => piece.at));
  }

  readCardLines(read, cardLines, options, cardAt, anchors);

  /** Whole bare numbers that aren't the grade: each could be the card #. */
  let spare = bare.filter((line) => line !== numbered && line !== halfWhole && !line.number.includes("."));
  // The words alone: filled when they fit one grade on the grader's scale, asked when they fit two.
  const fromWords = halfOpen ? [] : gradesFromWords(described?.descriptor ?? "", read.grader);
  const implied = fromWords.length === 1 ? fromWords[0] : "";
  // The card # was read elsewhere, so a bare number can only be the grade.
  if (!numbered && !halfOpen && read.cardNumber && spare.length > 0) {
    numbered = spare[0];
    spare = [];
  }
  // No grade printed anywhere else: the bare number could be the grade or the card #. Left open.
  const gradeElsewhere = Boolean(numbered || fromWords.length > 0 || read.authentic);
  read.gradeNumber = numbered?.number ?? implied;
  if (read.authentic && !numbered) read.gradeNumber = "";
  if (!numbered && !read.authentic && fromWords.length > 1) read.gradeChoices = fromWords;
  if (described) read.gradeWords = described.words;
  if (numbered) read.gradeNumberRead = true;

  if (!read.cardNumber && spare.length === 1) {
    const [lone] = spare;
    const first = anchors.length > 0 ? Math.min(...anchors) : -1;
    const last = anchors.length > 0 ? Math.max(...anchors) : -1;
    const onLabel = options.labelOnly || (lone.at != null && lone.at > first && lone.at < last);
    if (read.bareNumber || !gradeElsewhere) {
      // A longer number alone on its line ("238") is already kept aside: it stays, and this one is
      // dropped. With no grade anywhere, this one could be the grade: it is never the card #.
    } else if (onLabel && lone.number !== read.gradeNumber) {
      read.cardNumber = lone.number;
    } else {
      // The same as the grade, or outside the label's own lines (a jersey number on the card
      // inside): only the checklist's base set, with the player at that number, makes it the card #.
      read.bareNumber = lone.number;
      read.bareNumberBaseOnly = true;
    }
  }
  if (options.labelOnly) read.labelOnly = true;
  if (version) {
    read.varietyText = version;
    read.versionPicked = true;
    delete read.varietyUnsure;
  }
  return read;
}

function readCardLines(read: SlabLabelRead, lines: string[], options: SlabLabelOptions = {}, cardAt: readonly number[] = [], anchors: number[] = []) {
  read.cardLines = lines;
  const rest = lines.map((line) => line.replace(CHROME_SHORT, "CHROME ").replace(/\s+/g, " ").trim());
  read.isRookie = rest.some((line) => /\b(RC|ROOKIE)\b/i.test(line));
  /** The card line's place in the caller's list. */
  const placeOf = (index: number) => cardAt[index] ?? index;

  // A stamped serial ("432/499", "/99"), taken out before anything reads its digits.
  for (let i = 0; i < rest.length && !read.serial; i += 1) {
    const match = LABEL_SERIAL.exec(rest[i]);
    if (!match) continue;
    const number = match[1] ? Number(match[1]) : null;
    const run = Number(match[2]);
    if (!(run > 0) || (number != null && (number < 1 || number > run))) continue;
    read.serial = { number: number == null ? "" : String(number), run: String(run) };
    rest[i] = rest[i].replace(match[0], " ").replace(/\s+/g, " ").trim();
  }

  for (let i = 0; i < rest.length; i += 1) {
    const match = CARD_NUMBER.exec(rest[i]);
    if (!match) continue;
    read.cardNumber = match[1].toUpperCase();
    rest[i] = rest[i].replace(match[0], " ").replace(/\s+/g, " ").trim();
    anchors.push(placeOf(i));
    break;
  }

  let yearRest = "";
  const yearIndex = rest.findIndex((line) => {
    const match = YEAR_START.exec(line);
    if (!match) return false;
    const parsed = parseYearLabel(match[1].replace(/\s+/g, ""));
    if (!parsed) return false;
    read.yearLabel = parsed.yearLabel;
    yearRest = match[2].trim();
    return true;
  });
  if (yearIndex >= 0) anchors.push(placeOf(yearIndex));

  const others = rest.map((line, i) => (i === yearIndex ? "" : line));

  // The player line names a player the caller knows, wherever it sits. Otherwise the first
  // line shaped like a name; otherwise the first line, as printed.
  const score = options.playerScore;
  let playerIndex = -1;
  if (score) {
    let best = 0;
    others.forEach((line, i) => {
      const value = line ? score(line) : 0;
      if (value > best) {
        best = value;
        playerIndex = i;
      }
    });
  }
  if (playerIndex < 0) playerIndex = others.findIndex((line) => line && looksLikeName(line));
  if (playerIndex < 0) playerIndex = others.findIndex(Boolean);
  if (playerIndex >= 0) {
    read.playerText = others[playerIndex].replace(ROOKIE_TAIL, "").trim() || others[playerIndex];
    others[playerIndex] = "";
    anchors.push(placeOf(playerIndex));
  }

  const variety: string[] = [];
  /** The card lines the variety's words came from. */
  const from: number[] = [];
  if (yearIndex >= 0) {
    let set = matchSet(yearRest);
    // The set name can wrap onto the next line ("2023 TOPPS CHROME" / "UPDATE"), or sit under a bare year.
    const next = others[yearIndex + 1] ?? "";
    if (next) {
      const joined = matchSet(`${yearRest} ${next}`.trim());
      const reach = (match: SetMatch) => (match.setName ? match.setText.split(" ").length : 0);
      if (reach(joined) > Math.max(reach(set), yearRest ? yearRest.split(" ").length : 0)) {
        set = joined;
        others[yearIndex + 1] = "";
        anchors.push(placeOf(yearIndex + 1));
      }
    }
    if (yearRest || set.setName) {
      read.setName = set.setName;
      read.setText = set.setText;
      let setRest = set.rest;
      // The label prints "YEAR SET #NUM" on one line. When the phone drops the "#" ("2020 PANINI
      // SELECT 47"), a bare number ending that line right after a known set is still the card #.
      const bare = !read.cardNumber && set.setName ? BARE_LABEL_NUMBER.exec(setRest) : null;
      if (bare) {
        read.cardNumber = bare[2];
        setRest = bare[1].trim();
      }
      // The label read as one line ("1952 TOPPS MICKEY MANTLE #311"): with no player line of its
      // own, a name after the set is the player.
      const namedHere = Boolean(setRest) && (score ? score(setRest) > 0 : looksLikeName(setRest));
      const nobodyElse = !read.playerText || (score ? score(read.playerText) === 0 : false);
      if (namedHere && nobodyElse) {
        // A line taken for the player only because nothing else was ("SILVER PRIZM") goes back to the variety.
        if (read.playerText) {
          variety.push(read.playerText);
          if (playerIndex >= 0) from.push(playerIndex);
        }
        read.playerText = setRest.replace(ROOKIE_TAIL, "").trim() || setRest;
        setRest = "";
      }
      if (setRest) {
        variety.push(setRest);
        from.push(yearIndex);
      }
    }
  }
  // The label's own block: from its first to its last line that is plainly the label's (year and
  // set, card #, player, grader, grade words, cert). With the label strip alone every line is.
  // Otherwise a line outside the block is most likely off the card inside the case, and is set
  // aside: it never joins the variety, and the matcher won't call the parallel sure beside it.
  // A number alone on a line ("238") with no card # read: kept aside for the checklist to confirm.
  // Two such lines, and neither is known to be it.
  if (!read.cardNumber) {
    const lone = others.flatMap((line, i) => (/^\d{1,4}$/.test(line) ? [i] : []));
    if (lone.length === 1) {
      read.bareNumber = others[lone[0]];
      others[lone[0]] = "";
    }
  }
  const first = anchors.length > 0 ? Math.min(...anchors) : -1;
  const last = anchors.length > 0 ? Math.max(...anchors) : -1;
  const stray: string[] = [];
  others.forEach((line, i) => {
    if (!line) return;
    const at = placeOf(i);
    // A line of numbers alone (a cert read with a slip, "4567B912") is no card's words: as before, it stays.
    const numbersOnly = line.split(" ").every((word) => /\d/.test(word));
    if (options.labelOnly || numbersOnly || anchors.length === 0 || (at >= first && at <= last)) {
      variety.push(line);
      from.push(i);
    } else {
      stray.push(line);
    }
  });
  read.varietyText = variety.join(" ");
  if (stray.length > 0) read.strayLines = stray;
  if (options.unsure && from.some((index) => options.unsure![placeOf(index)] === true)) read.varietyUnsure = true;
  if (options.indented && from.some((index) => options.indented![placeOf(index)] === true)) read.varietyIndented = true;
}

/** Something only a grading label prints was read: the grader, grade words, a cert, or sub-grades. */
export function printsGrading(read: SlabLabelRead): boolean {
  return Boolean(read.grader || read.gradeWords || read.authentic || read.certNumber || read.hasSubgrades || read.autoGrade);
}

/** True when the lines read like a grading label rather than a raw card. */
export function looksLikeSlabLabel(lines: readonly string[]): boolean {
  const read = readSlabLabel(lines);
  if (read.hasSubgrades) return true;
  return Boolean(read.grader) && Boolean(read.gradeNumber || read.authentic || read.certNumber);
}
