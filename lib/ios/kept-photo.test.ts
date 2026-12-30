import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { aiCheckRequestFor } from "@/lib/scan/ai-check";
import { photoToRead, type ScanCapture } from "@/lib/scan/session";
import { scanCaptureFrom } from "./scanner";

/**
 * The photo the phone saves (CardTextReader.keptPhoto, KeptPhoto): the whole slab, toploader,
 * sleeve or card, or the photo as it was taken. There is no Swift toolchain in CI, so the
 * numbers are pulled out of the Swift source and its box math is repeated here in JS, beside
 * checks that the Swift says the same.
 */
const APP = "ios-app/ios/App/App";
const read = (file: string) => readFileSync(join(process.cwd(), `${APP}/${file}`), "utf8");
const reader = read("CardTextReader.swift");
const camera = read("CardScannerViewController.swift");
const plugin = read("SlabholdScannerPlugin.swift");

function section(from: string, to: string): string {
  const start = reader.indexOf(from);
  const end = reader.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start, `${from} … ${to}`);
  return reader.slice(start, end);
}
function number(name: string): number {
  const value = reader.match(new RegExp(`static let ${name}: (?:CGFloat|Float) = ([\\d.]+)`))?.[1];
  assert.ok(value, name);
  return Number(value);
}

const body = section("static func read(image: UIImage", "private final class FrameReads");
const kept = section("static func keptPhoto(", "static func holderEdges(");
const rules = section("enum KeptPhoto {", "/// The pictures for the camera's crop animation.");

/** A box in inches on a 6.3 x 8.4 in photo: [x, y, width, height], origin bottom left. */
type Box = [number, number, number, number];
const PHOTO: Box = [0, 0, 6.3, 8.4];
const grown = ([x, y, w, h]: Box, share: number): Box => [x - w * share, y - h * share, w * (1 + 2 * share), h * (1 + 2 * share)];
const holds = (a: Box, b: Box) => a[0] <= b[0] && a[1] <= b[1] && a[0] + a[2] >= b[0] + b[2] && a[1] + a[3] >= b[1] + b[3];
const middle = ([x, y, w, h]: Box): Box => [x + w / 2, y + h / 2, 0, 0];

// Real sizes: a 2.5 x 3.5 in card, low in a 3.2 x 5.4 in slab or a 3 x 4 in toploader.
const SLAB: Box = [1.55, 1.5, 3.2, 5.4];
const LABEL: Box = [1.75, 5.6, 2.8, 1.1];
const CARD: Box = [1.9, 1.8, 2.5, 3.5];
const TOPLOADER: Box = [1.65, 1.65, 3, 4];

describe("the saved photo: only background is ever cut", () => {
  it("a slab whose case edge was found is kept whole, with room to spare", () => {
    const cut = grown(SLAB, number("slabRoom"));
    assert.ok(number("slabRoom") > 0, "grown, never trimmed");
    assert.ok(holds(cut, SLAB) && holds(PHOTO, cut));
    assert.match(rules, /outer\.grown\(by: slab \? slabRoom : holderRoom\)/);
    assert.match(reader, /let scale = 1 \+ 2 \* share/);
  });

  it("a slab whose case edge was missed: words or glare past the card keep the photo as it was taken", () => {
    // Where the label sits is inside the piece that is read again, and inside the glare check.
    assert.ok(holds(grown(CARD, number("wordReach")), middle(LABEL)));
    const above: Box = [CARD[0], CARD[1] + CARD[3], CARD[2], CARD[3] * number("labelReach")];
    assert.ok(holds(above, middle(LABEL)));
    assert.ok(!holds(CARD, middle(LABEL)), "outside the card");
    assert.match(rules, /return doubt\(\) \? nil : kept/);
    assert.match(rules, /words\.contains \{ !edge\.contains\(CGPoint\(x: \$0\.midX, y: \$0\.midY\)\) \}/);
    assert.match(reader, /\(washedOut\(strip\) \?\? 0\) > labelGlareShare \{ return true \}/);
    // No cut: the photo itself.
    assert.match(kept, /var out = image\s*var isCut = false\s*if let cut = KeptPhoto\.cut\(/);
  });

  it("a toploader whose clear edge was missed still fits in the room around the card", () => {
    assert.ok(holds(grown(CARD, number("holderRoom")), TOPLOADER));
  });

  it("takes the outermost edge: a slab first, then the largest, never a table mat", () => {
    assert.match(rules, /area\(card\) \/ outer >= CardTextReader\.slabCardMinShare/);
    assert.match(rules, /return \(slabs\.isEmpty \? around : slabs\)\.max \{ area\(\$0\) < area\(\$1\) \} \?\? card/);
    const share = (CARD[2] * CARD[3]) / (SLAB[2] * SLAB[3]);
    assert.ok(share >= number("slabCardMinShare"));
  });

  it("no edge, or no room around it: the photo as it was taken", () => {
    assert.match(kept, /guard let edge else \{ return image \}/);
    assert.match(rules, /guard kept\.fits else \{ return nil \}/);
  });

  it("is never the tight crop", () => {
    assert.doesNotMatch(kept, /tighten|detectInnerCard|trimmed|edgeTrim/);
    assert.doesNotMatch(rules, /tighten|detectInnerCard|trimmed|edgeTrim/);
    assert.match(body, /image: UIImage\(cgImage: photo\)/);
    assert.match(body, /let photo = picked \? cgImage : keptPhoto\(cgImage, around: edge/);
  });

  it("a card's turn is never used on a slab, or on a photo that may be of one", () => {
    assert.match(kept, /guard turn != 0, slab \|\| \(isCut && !whole\) else \{ return out \}/);
  });
});

describe("a library photo is saved as it was picked", () => {
  it("from the camera screen's photo button, and from the web's upload", () => {
    assert.match(camera, /let picked = fromLibrary/);
    assert.match(camera, /edges: isFront, picked: picked\)/);
    assert.match(plugin, /CardTextReader\.read\(image: image, picked: true\)/);
    // cgImage is the photo turned the right way up, and nothing else.
    assert.match(body, /guard let normal = normalized\(image\), let cgImage = normal\.cgImage else/);
  });
});

describe("what is read did not change", () => {
  it("the saved photo is made after every read, from its own look at the photo", () => {
    const made = body.indexOf("keptPhoto(");
    for (const step of ["recognizeText(in: cropped)", "voted(", "labelLines(in: cropped)", "withSerialRereads(", "withEdgeSerial(", "certBarcode(in: cropped)", "borderColor(of: tight)"]) {
      assert.ok(body.indexOf(step) >= 0 && body.indexOf(step) < made, step);
    }
    assert.match(reader, /guard let edge = detectCard\(in: still\), let flat = straighten\(still, to: edge\)/);
  });

  it("the web reads color and matches from the tight crop, and shows the whole photo", () => {
    assert.match(reader, /object\["readImage"\] = dataUrl/);
    const capture = scanCaptureFrom({ lines: ["A"], image: "data:image/jpeg;base64,V0hPTEU=", readImage: "data:image/jpeg;base64,VElHSFQ=", kind: "card" })!;
    assert.equal(capture.image, "data:image/jpeg;base64,V0hPTEU=");
    assert.equal(photoToRead(capture), "data:image/jpeg;base64,VElHSFQ=");
    // An older app build sends one photo: it is read as before.
    const older = scanCaptureFrom({ lines: ["A"], image: "data:image/jpeg;base64,T0xE", kind: "card" })!;
    assert.equal("readImage" in older, false);
    assert.equal(photoToRead(older), older.image);

    const hub = readFileSync(join(process.cwd(), "components/scan/scan-hub.tsx"), "utf8");
    assert.match(hub, /const reading = photoToRead\(scanned\)/);
    assert.match(hub, /deps\.picture\(reading, controller\.signal\)/);
    assert.match(hub, /await deps\.look\(reading\)/);
    assert.match(hub, /setPhoto\(scanned\.image\)/);
    assert.equal(aiCheckRequestFor({ ...capture, image: null, readImage: null } as ScanCapture, null), null);
    assert.match(readFileSync(join(process.cwd(), "lib/scan/ai-check.ts"), "utf8"), /const image = photoToRead\(capture\) \?\? ""/);
  });
});

describe("the Swift compiles", () => {
  it("read() declares each name once: a second `upright` stopped the Xcode build", () => {
    const names = [...body.slice(0, body.indexOf("return out")).matchAll(/^ {8}(?:guard let|let|var) (\w+)/gm)].map((match) => match[1]);
    assert.deepEqual(names.filter((name, index) => names.indexOf(name) !== index), []);
  });
});
