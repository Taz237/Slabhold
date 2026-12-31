import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { aiCheckRequestFor } from "@/lib/scan/ai-check";
import { photoToRead, type ScanCapture } from "@/lib/scan/session";
import { LABEL_STRIP } from "@/lib/scan/label-strip";
import { scanCaptureFrom } from "./scanner";

/**
 * The photo the collector takes is the photo that is saved and shown: whole, for a raw card, a
 * slab, a toploader and a library pick. Crops are for reading only. There is no Swift toolchain
 * in CI, so these read the Swift source, and the label finder's box math (SlabLabel) is repeated
 * here in JS with the Swift's own numbers and patterns. What the web saves and shows is run for
 * real in components/scan/scan-hub-whole-photo.test.tsx.
 */
const APP = "ios-app/ios/App/App";
const read = (file: string) => readFileSync(join(process.cwd(), `${APP}/${file}`), "utf8");
const reader = read("CardTextReader.swift");
const camera = read("CardScannerViewController.swift");
const plugin = read("SlabholdScannerPlugin.swift");

function section(source: string, from: string, to: string): string {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return source.slice(start, end);
}
function number(name: string): number {
  const value = reader.match(new RegExp(`static let ${name}: (?:CGFloat|Float) = ([\\d.]+)`))?.[1];
  assert.ok(value, name);
  return Number(value);
}
function pattern(name: string): RegExp {
  const value = reader.match(new RegExp(`static let ${name} = #"(.+?)"#`))?.[1];
  assert.ok(value, name);
  return new RegExp(value, "i");
}

const body = section(reader, "static func read(image: UIImage", "private final class FrameReads");
const label = section(reader, "enum SlabLabel {", "/// How sharp and how washed out");

describe("the saved photo is the full photo, for a card, a slab and a library pick", () => {
  it("one line sets it, from the photo itself, with no choice by what was scanned", () => {
    // cgImage is the photo turned the right way up, and nothing else.
    assert.match(body, /guard let normal = normalized\(image\), let cgImage = normal\.cgImage else/);
    assert.equal([...body.matchAll(/\bcgImage = /g)].length, 1, "never replaced on the way");
    assert.match(body, /var out = CardRead\(lines: lines, backLines: nil, image: UIImage\(cgImage: cgImage\), kind: kind/);
    assert.doesNotMatch(body, /out\.image\s*=/);
    // Turning is all `normalized` does: the whole image is drawn at its own size.
    const normal = section(reader, "static func normalized(", "/// A JPEG data URL");
    assert.match(normal, /UIGraphicsImageRenderer\(size: image\.size, format: format\)/);
    assert.match(normal, /image\.draw\(in: CGRect\(origin: \.zero, size: image\.size\)\)/);
    assert.doesNotMatch(normal, /cropping|straighten/);
  });

  it("is only scaled down on its way to the web, both sides by the same amount", () => {
    assert.match(reader, /static let maxImageSide: CGFloat = 1280/);
    const jpeg = section(reader, "static func jpegDataUrl(", "/// A data URL or plain base64");
    assert.match(jpeg, /width: floor\(image\.size\.width \* scale\), height: floor\(image\.size\.height \* scale\)/);
    assert.match(jpeg, /image\.draw\(in: CGRect\(origin: \.zero, size: size\)\)/);
    assert.doesNotMatch(jpeg, /cropping|trimmed/);
    assert.match(reader, /if let image, let dataUrl = CardTextReader\.jpegDataUrl\(image\) \{ object\["image"\] = dataUrl \}/);
  });

  it("the shutter, the photo button and the web's upload all go through that one read", () => {
    assert.match(camera, /CardTextReader\.read\(image: image, frames: frames, edges: isFront\)/);
    assert.match(plugin, /CardTextReader\.read\(image: image\)\.jsObject/);
    assert.equal([...(camera + plugin).matchAll(/CardTextReader\.read\(/g)].length, 2);
    // The camera never swaps the photo for another one. The back's photo is whole the same way.
    assert.doesNotMatch(camera, /(?:read|front)\.image = |cropping\(to|straighten/);
    assert.match(camera, /front\.backImage = read\.image/);
  });

  it("nothing is left that cuts a photo to save it", () => {
    for (const source of [reader, camera, plugin]) assert.doesNotMatch(source, /keptPhoto|KeptPhoto|holderRoom|slabRoom|picked: /);
  });
});

describe("after the shutter: the whole photo on screen, never a crop", () => {
  const hold = camera.slice(camera.indexOf("final class PhotoHoldView: UIView"));

  it("the camera screen holds the photo and finds nothing in it", () => {
    assert.ok(hold.length > 100);
    assert.doesNotMatch(camera, /CropRevealView|cropPreview|homography|flat:|corners: preview/);
    const still = section(reader, "static func stillPreview(", "/// Four corners in a photo");
    assert.doesNotMatch(still, /detectCard|straighten|cropping/);
  });

  it("the photo settles from where the preview was to whole, clear of the buttons and the hint", () => {
    assert.match(hold, /let whole = Self\.fitting\(size, in: box\)/);
    assert.match(hold, /self\.stillView\.frame = whole/);
    assert.match(section(hold, "static func fitting(", "func play("), /min\(box\.width \/ size\.width, box\.height \/ size\.height\)/);
    assert.match(camera, /let top = closeButton\.frame\.maxY \+ 12/);
    assert.match(camera, /hintLabel\.frame\.minY - 16 - top/);
  });

  it("fades in with nothing moving under Reduce Motion, and never holds a read up for long", () => {
    assert.match(camera, /fade: fromLibrary \|\| UIAccessibility\.isReduceMotionEnabled/);
    const settle = Number(hold.match(/settleSeconds: TimeInterval = ([\d.]+)/)?.[1]);
    const wait = Number(camera.match(/revealWaitSeconds: TimeInterval = ([\d.]+)/)?.[1]);
    assert.ok(settle > 0 && settle <= wait && wait <= 0.5);
  });

  it("a whole slab fits the guide with its label, and the hint says so", () => {
    const [tall, wide] = camera.match(/guideAspect: CGFloat = ([\d.]+) \/ ([\d.]+)/)!.slice(1).map(Number);
    assert.ok(tall / wide >= 5.375 / 3.25, "as tall for its width as a real slab");
    assert.match(camera, /case frame = "Line up the card or the whole slab, then tap"/);
  });
});

/** A box in inches on a 6.3 x 8.4 in photo (3:4): [x, y, width, height], origin bottom left. */
type Box = [number, number, number, number];
type Line = { text: string; at: [number, number]; run?: number };
const WIDTH = 6.3;
const HEIGHT = 8.4;

// Real sizes: a 2.5 x 3.5 in card, low in a 3.2 x 5.4 in slab, its label at the top.
const SLAB: Box = [1.55, 1.5, 3.2, 5.4];
const CARD: Box = [1.9, 1.8, 2.5, 3.5];
const LABEL: Line[] = [
  { text: "2020 PANINI PRIZM", at: [2.5, 6.6] },
  { text: "#301", at: [4.2, 6.6] },
  { text: "TEST PLAYER", at: [2.4, 6.4] },
  { text: "GEM MT", at: [4.2, 6.4] },
  { text: "10", at: [4.35, 6.15] },
  { text: "PSA", at: [3.1, 5.9] },
  { text: "00000000", at: [4.2, 5.85] },
];
const ON_CARD: Line[] = [
  { text: "PRIZM", at: [3.1, 5.0] },
  { text: "TEST PLAYER", at: [3.1, 2.1] },
];

/** SlabLabel.reads, with the Swift's own patterns. */
function reads(lines: readonly Line[], besideCard: boolean): boolean {
  const has = (name: string) => lines.some((line) => pattern(name).test(line.text));
  const grader = has("graderPattern");
  if (besideCard && grader) return true;
  return [grader || has("beckettPattern"), has("certPattern"), has("gradePattern")].filter(Boolean).length >= 2;
}

/** SlabLabel.near for a level card: an upright one, or one on its side. */
function near([x, y, w, h]: Box, lines: readonly Line[]) {
  const upright = h >= w;
  for (const far of [true, false]) {
    const run = upright ? (far ? 0 : 2) : far ? -1 : 1;
    const found: Line[] = [];
    let reach = 0;
    for (const line of lines) {
      if ((line.run ?? 0) !== run) continue;
      const across = upright ? (line.at[0] - x) / w : (line.at[1] - y) / h;
      const along = upright ? (line.at[1] - y) / h : (line.at[0] - x) / w;
      const past = far ? along - 1 : -along;
      if (!(past > 0 && past <= number("farthest") && across >= -number("columnSlack") && across <= 1 + number("columnSlack"))) continue;
      found.push(line);
      reach = Math.max(reach, past);
    }
    if (reads(found, true)) return { far, reach };
  }
  return null;
}

/** SlabLabel.slab for a level, upright card, in inches, kept inside the photo. */
function slabAround([x, y, w, h]: Box, place: { far: boolean; reach: number }): Box {
  const head = Math.min(Math.max(number("headRoom"), place.reach + 0.04), number("maxHeadRoom"));
  const left = Math.max(0, x - w * number("sideRoom"));
  const right = Math.min(WIDTH, x + w * (1 + number("sideRoom")));
  const low = Math.max(0, y - h * (place.far ? number("footRoom") : head));
  const high = Math.min(HEIGHT, y + h * (1 + (place.far ? head : number("footRoom"))));
  return [left, low, right - left, high - low];
}

describe("a slab is found by its label, anywhere past the card in the whole photo", () => {
  it("the card finder locked onto the card inside: the label above makes it a slab", () => {
    const place = near(CARD, [...ON_CARD, ...LABEL]);
    assert.ok(place?.far);
    // Only a few of the label's words read: a grader's name, or a grade with a cert.
    assert.ok(near(CARD, [{ text: "PSA", at: [3.1, 5.9] }]));
    assert.ok(near(CARD, [{ text: "GEM MT 10", at: [4.2, 6.4] }, { text: "00000000", at: [4.2, 5.85] }]));
    for (const grader of ["PSA", "BGS", "SGC", "CGC CARDS"]) assert.ok(near(CARD, [{ text: grader, at: [3.1, 6.2] }]), grader);
  });

  it("the crop that is read is the whole slab, with the label in the strip the readers look at", () => {
    const crop = slabAround(CARD, near(CARD, LABEL)!);
    const top = crop[1] + crop[3];
    for (const line of LABEL) assert.ok((top - line.at[1]) / crop[3] <= LABEL_STRIP + 0.03, `${line.text} in the label strip`);
    for (const line of ON_CARD) assert.ok((top - line.at[1]) / crop[3] > LABEL_STRIP + 0.03, `${line.text} is the card's own print`);
    // The case fits, give or take a hair of plastic, and the shape reads as a slab.
    const slack = 0.06;
    assert.ok(crop[0] <= SLAB[0] + slack && crop[1] <= SLAB[1] + slack && crop[0] + crop[2] >= SLAB[0] + SLAB[2] - slack && top >= SLAB[1] + SLAB[3] - slack);
    assert.ok(crop[2] / crop[3] < number("slabAspectBelow"));
  });

  it("a slab that fills the photo stays inside it", () => {
    const close: Box = [1.1, 1, 4.1, 5.74];
    const crop = slabAround(close, { far: true, reach: 0.37 });
    assert.ok(crop[0] >= 0 && crop[1] >= 0 && crop[0] + crop[2] <= WIDTH && crop[1] + crop[3] <= HEIGHT);
    assert.match(label, /return min\(max\(value, 0\), 1\)/);
  });

  it("a slab shot upside down or on its side: the label is past that end, its words running that way", () => {
    assert.equal(near(CARD, [{ text: "PSA", at: [3.1, 1.2], run: 2 }])?.far, false);
    const side: Box = [1.4, 2.9, 3.5, 2.5];
    assert.equal(near(side, [{ text: "PSA", at: [5.5, 4.1], run: -1 }])?.far, true);
    assert.equal(near(side, [{ text: "PSA", at: [0.8, 4.1], run: 1 }])?.far, false);
    assert.match(label, /let run = upright \? \(far \? 0 : 2\) : \(far \? -1 : 1\)/);
  });
});

describe("open beats wrong: a raw card stays a raw card", () => {
  it("no label, no slab: words on the card or the table are not one", () => {
    assert.equal(near(CARD, ON_CARD), null);
    assert.equal(near(CARD, [...ON_CARD, { text: "TOPPS CHROME HOBBY BOX", at: [3, 6.4] }]), null);
    assert.equal(near(CARD, [{ text: "123456789012", at: [3, 6.4] }]), null, "a box's barcode number alone");
    assert.equal(near(CARD, [{ text: "BECKETT", at: [3, 6.4] }]), null, "a player's name too");
    assert.equal(near(CARD, [{ text: "PSA", at: [3.1, 3] }]), null, "printed on the card");
  });

  it("another slab in the photo never lends its label", () => {
    const small: Box = [2.3, 0.4, 1.25, 1.75];
    // Above the raw card: that slab's own card is between them, so its label is too far off.
    assert.equal(near(small, [{ text: "PSA", at: [2.9, 4.6] }]), null);
    // Below it: the label is close, but it reads level, not upside down.
    assert.equal(near(CARD, [{ text: "PSA", at: [3.1, 1.3] }]), null);
    // Beside it.
    assert.equal(near(CARD, [{ text: "PSA", at: [5.6, 5.9] }]), null);
  });

  it("with no card edge at all, one word is not enough", () => {
    assert.equal(reads([{ text: "PSA", at: [3, 6] }], false), false);
    assert.equal(reads(LABEL, false), true);
    assert.match(body, /\} else if SlabLabel\.reads\(details, besideCard: false\) \{/);
  });

  it("the Swift says the same", () => {
    assert.match(label, /guard past > 0, past <= farthest, spot\.x >= -columnSlack, spot\.x <= 1 \+ columnSlack else \{ continue \}/);
    assert.match(label, /let past = far \? spot\.y - 1 : -spot\.y/);
    assert.match(label, /if besideCard, grader \{ return true \}/);
    assert.match(label, /let signs = \[grader \|\| has\(beckettPattern\), has\(certPattern\), has\(gradePattern\)\]\s*return signs\.filter \{ \$0 \}\.count >= 2/);
    assert.match(label, /let head = min\(max\(headRoom, label\.reach \+ 0\.04\), maxHeadRoom\)/);
    // A case edge is used only when it is slab-shaped and holds the card and every label line.
    assert.match(label, /isSlab\(edge, width: width, height: height\), edge\.box\.contains\(core\)/);
    assert.match(label, /label\.middles\.allSatisfy \{ edge\.contains\(\$0\) \}/);
  });

  it("the label is looked for in the whole photo, on the front, only when the crop has none", () => {
    assert.match(reader, /SlabLabel\.near\(card, lines: recognizeText\(in: image\), width: width, height: height\)/);
    assert.match(body, /if edges, kind != "slab", !namesGrader\(details\) \{/);
    assert.match(body, /slabByLabel\(around: CardCorners\(edge\), in: cgImage\)/);
    // A slab found this way skips "Now flip it over".
    assert.match(body, /details = recognizeText\(in: whole\)\s*kind = "slab"\s*byLabel = true/);
    assert.match(camera, /read\.kind != "slab" && !read\.label/);
  });
});

describe("what is read did not change", () => {
  it("a raw card is read from the same crop, by the same steps, with the same time", () => {
    assert.match(body, /var cropped = edge\.flatMap \{ straighten\(cgImage, to: \$0\) \} \?\? cgImage\s*var details = recognizeText\(in: cropped\)/);
    assert.match(body, /started \+= CFAbsoluteTimeGetCurrent\(\) - looked/);
    const steps = ["recognizeText(in: cropped)", "slabByLabel(", "sidewaysTurn(", "voted(", "labelLines(in: cropped)", "withSerialRereads(", "withEdgeSerial(", "certBarcode(in: cropped)", "borderColor(of: tight)"];
    const places = steps.map((step) => body.indexOf(step));
    assert.ok(places.every((place) => place >= 0));
    assert.deepEqual(places, [...places].sort((a, b) => a - b));
    // The other frames were cut to the card, so they never vote on a whole slab's lines.
    assert.match(body, /if !frames\.isEmpty, !upright, !byLabel \{/);
  });

  it("the web reads color and matches from the phone's crop, and shows the whole photo", () => {
    assert.match(reader, /object\["readImage"\] = dataUrl/);
    assert.match(body, /out\.readImage = edge == nil && !byLabel \? nil : UIImage\(cgImage: tight\)/);
    const capture = scanCaptureFrom({ lines: ["A"], image: "data:image/jpeg;base64,V0hPTEU=", readImage: "data:image/jpeg;base64,VElHSFQ=", kind: "card" })!;
    assert.equal(capture.image, "data:image/jpeg;base64,V0hPTEU=");
    assert.equal(photoToRead(capture), "data:image/jpeg;base64,VElHSFQ=");
    // An older app build sends one photo: it is read as before.
    const older = scanCaptureFrom({ lines: ["A"], image: "data:image/jpeg;base64,T0xE", kind: "card" })!;
    assert.equal("readImage" in older, false);
    assert.equal(photoToRead(older), older.image);
    assert.equal(aiCheckRequestFor({ ...capture, image: null, readImage: null } as ScanCapture, null), null);
    assert.match(readFileSync(join(process.cwd(), "lib/scan/ai-check.ts"), "utf8"), /const image = photoToRead\(capture\) \?\? ""/);
  });
});

describe("the Swift compiles", () => {
  it("read() declares each name once: a second `upright` stopped the Xcode build", () => {
    const names = [...body.slice(0, body.indexOf("return out")).matchAll(/^ {8}(?:guard let|let|var) (\w+)/gm)].map((match) => match[1]);
    assert.deepEqual(names.filter((name, index) => names.indexOf(name) !== index), []);
  });

  it("every brace and bracket closes", () => {
    for (const source of [reader, camera, plugin]) {
      const code = source.replace(/#".*?"#/g, '""').replace(/"(?:\\.|[^"\\\n])*"/g, '""').replace(/\/\/.*$/gm, "");
      for (const [open, close] of ["{}", "()", "[]"]) assert.equal(code.split(open).length, code.split(close).length, `${open}${close}`);
    }
  });
});
