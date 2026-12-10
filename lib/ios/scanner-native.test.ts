import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { SCANNER_PLUGIN, scanCaptureFrom } from "./scanner";

/**
 * There is no Swift toolchain in CI, so these read the Swift source and keep
 * it in step with the web side (lib/ios/scanner.ts, lib/ios/native.ts).
 * Xcode builds it; this keeps the contract honest between builds.
 */

const root = process.cwd();
const APP = "ios-app/ios/App/App";
const SWIFT = ["SlabholdScannerPlugin.swift", "CardScannerViewController.swift", "CardTextReader.swift"];

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

const plugin = read(`${APP}/SlabholdScannerPlugin.swift`);
const camera = read(`${APP}/CardScannerViewController.swift`);
const reader = read(`${APP}/CardTextReader.swift`);

describe("native scanner: project", () => {
  const pbx = read("ios-app/ios/App/App.xcodeproj/project.pbxproj");

  for (const file of SWIFT) {
    it(`builds ${file} in the App target`, () => {
      assert.ok(existsSync(join(root, APP, file)));
      const escaped = file.replace(".", "\\.");
      const ref = pbx.match(new RegExp(`(\\w+) /\\* ${escaped} \\*/ = \\{isa = PBXFileReference; lastKnownFileType = sourcecode\\.swift; path = ${escaped}; sourceTree = "<group>"; \\};`));
      assert.ok(ref, "file reference");
      assert.match(pbx, new RegExp(`/\\* ${escaped} in Sources \\*/ = \\{isa = PBXBuildFile; fileRef = ${ref[1]} `));
      const phase = pbx.slice(pbx.indexOf("/* Begin PBXSourcesBuildPhase section */"), pbx.indexOf("/* End PBXSourcesBuildPhase section */"));
      assert.match(phase, new RegExp(`${escaped} in Sources`));
      const group = pbx.slice(pbx.indexOf("504EC3061FED79650016851F /* App */ = {"));
      assert.match(group.slice(0, group.indexOf("};")), new RegExp(`${ref[1]} /\\* ${escaped} \\*/`));
    });
  }

  it("registers the scanner next to our other plugin", () => {
    const bridge = read(`${APP}/SlabholdBridgeViewController.swift`);
    assert.match(bridge, /bridge\?\.registerPluginInstance\(SlabholdNativePlugin\(\)\)\s*bridge\?\.registerPluginInstance\(SlabholdScannerPlugin\(\)\)/);
  });

  it("explains the camera in plain words, and that cards are read on the phone", () => {
    const plist = read(`${APP}/Info.plist`);
    assert.match(plist, /<key>NSCameraUsageDescription<\/key>\s*<string>[^<]*identify[^<]*read on your phone\.<\/string>/);
  });
});

describe("native scanner: the contract with the web side", () => {
  it("answers to the name the web asks for, with the methods it calls", () => {
    assert.match(plugin, new RegExp(`jsName = "${SCANNER_PLUGIN}"`));
    assert.match(plugin, /class SlabholdScannerPlugin: CAPPlugin, CAPBridgedPlugin/);
    const native = read("lib/ios/native.ts");
    for (const method of ["scanCard", "recognize"]) {
      assert.match(plugin, new RegExp(`CAPPluginMethod\\(name: "${method}", returnType: CAPPluginReturnPromise\\)`));
      assert.match(plugin, new RegExp(`@objc func ${method}\\(_ call: CAPPluginCall\\)`));
      assert.match(native, new RegExp(`SlabholdScanner\\.${method}\\(`));
    }
  });

  it("returns the keys lib/ios/scanner.ts reads, and a JPEG data URL it accepts", () => {
    for (const key of ["lines", "backLines", "kind", "image"]) assert.match(reader, new RegExp(`"${key}"`));
    assert.match(plugin, /call\.resolve\(\["cancelled": true\]\)/);
    assert.match(plugin, /call\.resolve\(\["cancelled": true, "denied": true\]\)/);
    assert.match(reader, /"data:image\/jpeg;base64,\\\(data\.base64EncodedString\(\)\)"/);
    const sample = scanCaptureFrom({ lines: ["LUKA DONCIC"], image: "data:image/jpeg;base64,QUJD", kind: "card" });
    assert.equal(sample?.image, "data:image/jpeg;base64,QUJD");
    assert.equal(scanCaptureFrom({ cancelled: true, denied: true }), null);
  });

  it("caps lines the same as the web side", () => {
    const web = read("lib/ios/scanner.ts");
    assert.equal(reader.match(/static let maxLines = (\d+)/)?.[1], web.match(/const MAX_LINES = (\d+)/)?.[1]);
    assert.equal(reader.match(/static let maxLineLength = (\d+)/)?.[1], web.match(/const MAX_LINE_LENGTH = (\d+)/)?.[1]);
  });

  it("calls slab vs card from the shape the slab label reader expects", () => {
    assert.match(reader, /static let slabAspectBelow: Float = 0\.65/);
    assert.match(reader, /\? "slab" : "card"/);
  });
});

describe("native scanner: on the phone, private", () => {
  it("reads with Apple Vision and makes no network calls", () => {
    for (const source of [plugin, camera, reader]) {
      assert.doesNotMatch(source, /URLSession|URLRequest|https?:\/\//);
    }
    assert.match(reader, /VNRecognizeTextRequest/);
    assert.match(reader, /recognitionLevel = \.accurate/);
    assert.match(reader, /usesLanguageCorrection = false/);
    assert.match(reader, /CIPerspectiveCorrection/);
  });
});

describe("native scanner: the camera screen", () => {
  it("uses the brand background, never teal", () => {
    assert.match(camera, /background = UIColor\(red: 9 \/ 255, green: 9 \/ 255, blue: 11 \/ 255, alpha: 1\)/);
    assert.doesNotMatch(camera, /teal|systemTeal/i);
  });

  it("fills the screen with the live camera, with purple corner guides where the card goes, drawn only", () => {
    assert.match(camera, /previewLayer\.videoGravity = \.resizeAspectFill/);
    assert.match(camera, /previewLayer\.frame = view\.bounds/);
    // Four purple corners in a card's shape (2.5 x 3.5 in), never a dimmed mask over the picture.
    assert.match(camera, /final class CardGuideView: UIView/);
    assert.match(camera, /corners\.strokeColor = CardScannerViewController\.purple\.cgColor/);
    assert.match(camera, /static let guideAspect: CGFloat = 3\.5 \/ 2\.5/);
    assert.match(camera, /guides\.isUserInteractionEnabled = false/);
    assert.doesNotMatch(camera, /dimLayer/);
    // No card-finder outline that follows the card: the guides stay put.
    assert.doesNotMatch(camera, /edgeLayer|drawEdge|edgeLineWidth|layerPointConverted/);
    // No live card detection on the viewfinder at all. Live frames are only scored for sharpness
    // and glare (FrameQuality, in the reader file): no Vision in the camera, and nothing drawn.
    assert.doesNotMatch(camera, /VNDetectRectanglesRequest|import Vision|VNRecognizeTextRequest|VNImageRequestHandler/);
    assert.match(camera, /FrameQuality\.score\(buffer\)/);
  });

  it("drops the Card or Slab switch: the reader tells a slab from a card by its shape", () => {
    assert.doesNotMatch(camera, /UISegmentedControl|modeControl|"Card or slab"/);
    assert.match(reader, /\? "slab" : "card"/);
  });

  it("keeps every control at 44pt or more, with accessible names", () => {
    assert.match(camera, /static let minTapTarget: CGFloat = 44/);
    assert.match(camera, /static let shutterSize: CGFloat = 76/);
    assert.match(camera, /static let sideButtonSize: CGFloat = 52/);
    assert.match(camera, /styleRound\(closeButton, symbol: "xmark", size: Self\.minTapTarget\)/);
    assert.match(camera, /styleRound\(torchButton, symbol: "bolt\.slash\.fill", size: Self\.minTapTarget\)/);
    assert.match(camera, /styleRound\(libraryButton, symbol: "photo\.on\.rectangle", size: Self\.sideButtonSize\)/);
    assert.match(camera, /button\.widthAnchor\.constraint\(equalToConstant: size\)/);
    assert.match(camera, /shutterButton\.widthAnchor\.constraint\(equalToConstant: Self\.shutterSize\)/);
    for (const label of ["Close", "Flashlight", "Take photo", "Choose a photo", "Skip the back"]) {
      assert.match(camera, new RegExp(`accessibilityLabel = "${label}"`));
    }
  });

  it("respects Reduce Motion for the flash, the picker and the dismiss", () => {
    assert.ok((camera.match(/UIAccessibility\.isReduceMotionEnabled/g) ?? []).length >= 4);
    assert.match(camera, /guard !UIAccessibility\.isReduceMotionEnabled else \{ return \}/);
  });

  it("waits for the collector to tap: no auto-capture, and a haptic on the tap", () => {
    assert.doesNotMatch(camera, /steadyFrames|maxCornerDrift|needsClearFrame|flipClearSeconds|Hold still|Got it/);
    // capture() is called from the shutter and nowhere else.
    assert.equal([...camera.matchAll(/(?<!func )\bcapture\(\)/g)].length, 1);
    assert.match(camera, /@objc private func shutterTapped\(\) \{\s*capture\(\)/);
    assert.match(camera, /captureHaptic\.impactOccurred\(\)/);
  });

  it("reads a library photo from the camera screen with the same reader as a snap", () => {
    assert.match(camera, /import PhotosUI/);
    assert.match(camera, /libraryButton\.trailingAnchor\.constraint\(equalTo: shutterButton\.leadingAnchor/);
    assert.match(camera, /PHPickerViewController\(configuration: config\)/);
    assert.match(camera, /config\.filter = \.images/);
    assert.match(camera, /extension CardScannerViewController: PHPickerViewControllerDelegate/);
    // Snap and photo both go through handle(): CardTextReader.read, the reader `recognize` uses.
    assert.equal([...camera.matchAll(/self\.handle\(image\)/g)].length, 2);
    // A snap also hands over the sharpest recent frames; a library photo hands over none.
    // `edges` turns the sideways serial pass off for a back (lib/ios/edge-serial.test.ts).
    assert.match(camera, /let read = CardTextReader\.read\(image: image, frames: frames, edges: isFront\)/);
    assert.match(reader, /static func read\(image: UIImage, frames: \[CGImage\] = \[\], edges: Bool = true\) -> CardRead/);
    assert.match(plugin, /CardTextReader\.read\(image: image\)\.jsObject/);
  });

  it("says one plain hint at a time, never the word free", () => {
    const hints = [...camera.matchAll(/case \w+ = "([^"]+)"/g)].map((match) => match[1]);
    assert.deepEqual(hints, [
      "Line the card up in the box, then tap",
      "Reading the card",
      "Now flip it over",
      "Hold steady",
      "Tilt to cut glare",
      "Glare on the label. Tilt the slab, then tap again.",
      "We couldn't read that one. Try again with the card flat and in good light.",
    ]);
    for (const source of [plugin, camera, reader]) assert.doesNotMatch(source, /\bfree\b/i);
  });
});

describe("native scanner: front, then back", () => {
  it("front, then back: asks for the back on every raw card, never on a slab, by its shape or by its label", () => {
    assert.match(camera, /static func needsBack\(_ read: CardRead\) -> Bool \{\s*read\.kind != "slab" && !read\.label\s*\}/);
  });

  it("puts the back's lines with the front, and Skip sends the front alone", () => {
    assert.match(camera, /if var front = self\.front \{\s*front\.backLines = read\.lines/);
    // The back's photo comes back too, for the reveal; and the web knows the camera asked.
    assert.match(camera, /front\.backImage = read\.image\s*front\.backAsked = true/);
    assert.match(camera, /@objc private func skipTapped\(\) \{\s*guard var front, !capturing else \{ return \}\s*front\.backAsked = true\s*end\(\.captured\(front\)\)/);
    assert.match(camera, /skipButton\.heightAnchor\.constraint\(equalToConstant: Self\.minTapTarget\)/);
  });

  it("waits for a second tap for the back, never taking it on its own", () => {
    const askForBack = camera.slice(camera.indexOf("private func askForBack"), camera.indexOf("private func capture()"));
    assert.match(askForBack, /show\(\.flip\)/);
    assert.doesNotMatch(askForBack, /capture\(|capturePhoto/);
  });

  it("reads the back through the same matcher on the web side", async () => {
    const { INDEXED_DIRECTORY } = await import("@/lib/players/directory");
    const { scanReadFrom } = await import("@/lib/scan/session");
    const read = scanReadFrom(
      { lines: ["VICTOR WEMBANYAMA", "PRIZM"], backLines: ["#136", "2023-24 PANINI PRIZM"], image: null, kind: "card" },
      INDEXED_DIRECTORY,
    );
    assert.ok(read.kind === "raw" && read.back?.cardNumber === "136" && read.back.yearLabel === "2023-24");
  });
});

describe("native scanner: the photo we keep", () => {
  it("is tight on the card: the card inside a toploader, a thin trim, a slab keeps its label", () => {
    assert.match(reader, /let photo = edge == nil \? cropped : tighten\(cropped, slab: kind == "slab"\)/);
    assert.match(reader, /var out = CardRead\(lines: lines, backLines: nil, image: UIImage\(cgImage: photo\), kind: kind, border: border, details: details, backDetails: nil, cert: cert\)/);
    // Text is still read from the first crop, and `lines` is the best string of each line.
    assert.match(reader, /var details = recognizeText\(in: cropped\)/);
    assert.match(reader, /let lines = details\.map \{ \$0\.text \}/);
    assert.match(reader, /if !slab, let inner = detectInnerCard\(in: image\)/);
    assert.match(reader, /static let innerCardMinArea: CGFloat = 0\.55/);
    assert.match(reader, /static let edgeTrim: CGFloat = 0\.012/);
  });

  it("keeps the tight crop after capture, and draws no lines on the kept photo", () => {
    assert.match(reader, /static func detectInnerCard\(in image: CGImage\) -> VNRectangleObservation\?/);
    assert.doesNotMatch(reader, /stroke|UIBezierPath|CAShapeLayer|addLine/);
  });

  it("leaves the camera screen as it is", () => {
    assert.doesNotMatch(camera, /tighten|detectInnerCard|edgeTrim/);
  });
});

describe("native scanner: a slab keeps its case and label", () => {
  it("weighs several rectangles and swaps the card inside a slab for the slab around it", () => {
    assert.match(reader, /static let maxCardCandidates = 8/);
    assert.match(reader, /request\.maximumObservations = maxCardCandidates/);
    assert.match(reader, /guard let found = request\.results, let first = found\.first else \{ return nil \}\s*return slabAround\(first, among: found, width: image\.width, height: image\.height\) \?\? first/);
    // The camera's reveal and the vote frames use the same finder, so they agree with the read.
    assert.match(reader, /guard let edge = detectCard\(in: still\), let flat = straighten\(still, to: edge\)/);
  });

  it("only takes a slab-shaped rectangle that holds the card, the card about half of it: never a table or a toploader", () => {
    const body = reader.slice(reader.indexOf("static func slabAround("), reader.indexOf("static func run(of"));
    assert.ok(body.length > 0);
    // A find that is already slab-shaped is kept as it is.
    assert.match(body, /guard aspect\(of: card, width: width, height: height\) >= slabAspectBelow else \{ return nil \}/);
    assert.match(body, /edge\.boundingBox\.contains\(core\)/);
    assert.match(body, /guard share >= slabCardMinShare, share <= slabCardMaxShare else \{ return false \}/);
    assert.match(body, /return aspect\(of: edge, width: width, height: height\) < slabAspectBelow/);
    // The closest fit, not the largest thing in the photo.
    assert.match(body, /return slabs\.min \{ area\(\$0\) < area\(\$1\) \}/);
    assert.match(reader, /static let slabCardMinShare: CGFloat = 0\.35/);
    assert.match(reader, /static let slabCardMaxShare: CGFloat = 0\.7/);
    // A slab's kept photo is never cut down to the card inside.
    assert.match(reader, /if !slab, let inner = detectInnerCard\(in: image\)/);
  });

  it("draws the same line between a slab and a card as the timeline does", async () => {
    const { SLAB_ASPECT_BELOW } = await import("@/lib/ui/card-shape-core");
    assert.equal(Number(reader.match(/static let slabAspectBelow: Float = ([\d.]+)/)?.[1]), SLAB_ASPECT_BELOW);
  });
});

describe("native scanner: a horizontal card turned to fit the guide is saved wide and upright", () => {
  it("notes which way each line runs, from its corners", () => {
    assert.match(reader, /var run: Int = 0/);
    assert.match(reader, /let way = CardTextReader\.run\(of: observation, width: image\.width, height: image\.height\)/);
    assert.match(reader, /if abs\(dx\) >= abs\(dy\) \{ return dx >= 0 \? 0 : 2 \}\s*return dy > 0 \? 1 : -1/);
  });

  it("turns the crop back before the photo is kept, and reads the text again level", () => {
    const body = reader.slice(reader.indexOf("static func read(image: UIImage"), reader.indexOf("private final class FrameReads"));
    assert.match(
      body,
      /if kind == "card", cropped\.height > cropped\.width, !looksLikeLabel\(details\),\s*let clockwise = sidewaysTurn\(details\), let level = turned\(cropped, clockwise: clockwise, scale: 1\) \{\s*cropped = level\s*details = recognizeText\(in: level\)\s*upright = true\s*\}/,
    );
    // The turn comes before the kept photo, so the photo sent to the web is the turned one.
    assert.ok(body.indexOf("cropped = level") < body.indexOf("let photo = edge == nil ? cropped : tighten("));
    // Frames that were not turned don't vote on turned lines.
    assert.match(body, /if !frames\.isEmpty, !upright \{/);
  });

  it("open beats wrong: several lines and nearly every letter must run the same way, or the photo stays as shot", () => {
    assert.match(reader, /static let sidewaysMinLines = 3/);
    assert.match(reader, /static let sidewaysLetterShare = 0\.9/);
    const body = reader.slice(reader.indexOf("static func sidewaysTurn("), reader.indexOf("/// Short side over long side"));
    assert.match(body, /guard all > 0, up != down else \{ return nil \}/);
    assert.match(body, /guard count >= sidewaysMinLines, Double\(letters\) >= Double\(all\) \* sidewaysLetterShare else \{ return nil \}/);
    assert.match(body, /return up > down/);
  });

  it("never turns a slab for the card inside it, and keeps tap to take: no auto-capture, the camera screen untouched", () => {
    assert.match(reader, /if kind == "card", cropped\.height > cropped\.width, !looksLikeLabel\(details\)/);
    assert.doesNotMatch(camera, /sidewaysTurn|slabAround|maxCardCandidates/);
    assert.match(camera, /static let guideAspect: CGFloat = 3\.5 \/ 2\.5/);
  });
});

describe("native scanner: the border color, for ties only", () => {
  it("averages the kept photo's outer band on the phone and sends hue, saturation, brightness", () => {
    assert.match(reader, /var border: \[Double\]\? = nil/);
    assert.match(reader, /if let border \{ object\["border"\] = border \}/);
    assert.match(reader, /let border = kind == "card" \? borderColor\(of: photo\) : nil/);
    assert.match(reader, /static func borderColor\(of image: CGImage\) -> \[Double\]\?/);
    assert.match(reader, /static let borderBand: CGFloat = 0\.08/);
    // Read on the phone: nothing is uploaded for it.
    assert.doesNotMatch(reader, /URLSession|https?:\/\//);
  });

  it("isn't on the camera screen", () => {
    assert.doesNotMatch(camera, /borderColor\(of|borderBand/);
  });
});

describe("native scanner: small print (OCR settings, alternates, re-reads)", () => {
  it("reads small text: accurate, no language correction, a low minimum text height, revision 3 when there is one", () => {
    assert.match(reader, /static let minimumTextHeight: Float = 0\.008/);
    assert.match(reader, /request\.minimumTextHeight = minimumTextHeight/);
    assert.match(reader, /if #available\(iOS 16\.0, \*\) \{\s*request\.revision = VNRecognizeTextRequestRevision3/);
    assert.match(reader, /request\.recognitionLevel = \.accurate/);
    assert.match(reader, /request\.usesLanguageCorrection = false/);
  });

  it("keeps the top 3 readings of each line, with its box and how sure Vision was", () => {
    assert.match(reader, /observation\.topCandidates\(3\)/);
    assert.match(reader, /TextLine\(text: text, alternates: alternates, confidence: best\.confidence, box: observation\.boundingBox, source: "card", run: way\)/);
  });

  it("sends the new keys beside the old ones, so an older web build still works", () => {
    // `lines` and `backLines` stay plain strings, exactly as before.
    assert.match(reader, /var object: \[String: Any\] = \["lines": lines\]/);
    assert.match(reader, /if let backLines \{ object\["backLines"\] = backLines \}/);
    for (const key of ["alternates", "confidences", "boxes", "sources", "backAlternates", "backConfidences", "cert"]) {
      assert.match(reader, new RegExp(`object\\["${key}"\\] = `), key);
    }
    // The web reads the ones it uses, and ignores a result without them.
    const web = read("lib/ios/scanner.ts");
    for (const key of ["alternates", "backAlternates", "cert"]) assert.match(web, new RegExp(`scan\\.${key}`), key);
    assert.deepEqual(scanCaptureFrom({ lines: ["A"], kind: "card" })?.lines, ["A"]);
    const sample = scanCaptureFrom({ lines: ["O45/l49"], alternates: [["045/149"]], confidences: [0.3], boxes: [[0, 0, 1, 1]], sources: ["serial"], cert: "45678912" });
    assert.deepEqual(sample?.alternates, [["045/149"]]);
    assert.equal(sample?.cert, "45678912");
  });

  it("reads a slab's label strip again, larger, and tags it", () => {
    assert.match(reader, /static let labelStrip: CGFloat = 0\.22/);
    assert.match(reader, /static let labelScale: CGFloat = 2/);
    assert.match(reader, /let label = kind == "slab" \|\| looksLikeLabel\(details\)/);
    assert.match(reader, /details = merged\(details, with: labelLines\(in: cropped\)\)/);
    assert.match(reader, /out\.source = "label"/);
    // A grader's name or a cert-length number in the top strip.
    const pattern = reader.match(/line\.text\.range\(of: #"(.+?)"#, options: \[\.regularExpression, \.caseInsensitive\]\)/)?.[1];
    assert.ok(pattern);
    const label = new RegExp(pattern, "i");
    for (const text of ["PSA", "BGS 9.5", "SGC", "CGC CARDS", "45678912"]) assert.equal(label.test(text), true, text);
    for (const text of ["LUKA DONCIC", "PRIZM", "137/299", "2018"]) assert.equal(label.test(text), false, text);
  });

  it("reads a serial's box again, larger, and keeps it only when Vision is surer", () => {
    assert.match(reader, /static let serialScale: CGFloat = 3/);
    assert.match(reader, /static let maxSerialRereads = 4/);
    const pattern = reader.match(/let slashPattern = #"(.+?)"#/)?.[1];
    assert.ok(pattern);
    const slash = new RegExp(pattern);
    assert.equal(slash.test("23/99"), true);
    assert.equal(slash.test("045 / 149"), true);
    assert.equal(slash.test("LUKA DONCIC"), false);
    const reread = reader.slice(reader.indexOf("static func withSerialRereads"), reader.indexOf("static func pixelRect"));
    assert.match(reread, /if sameSpot, keepsSlash, best\.confidence > line\.confidence \{\s*out\[index\] = replacing\(line, text: best\.text, confidence: best\.confidence, source: "serial"/);
    // Anything else is kept only as an alternate.
    assert.match(reread, /\} else \{\s*out\[index\] = adding\(line, alternates: again\.map \{ \$0\.text \}\)/);
    assert.equal([...reread.matchAll(/replacing\(/g)].length, 1);
  });

  it("a serial re-read replaces the line only on the same spot, and keeps the slash", () => {
    const reread = reader.slice(reader.indexOf("static func withSerialRereads"), reader.indexOf("static func pixelRect"));
    // The re-read's box is mapped back from the cropped piece; its center must sit inside the line's box.
    assert.match(reread, /let rect = pixelRect\(for: line\.box, in: image, padding: 0\.4\)/);
    assert.match(reread, /let place = cropBox\(best\.box, from: rect, in: image\)/);
    assert.match(reread, /let sameSpot = line\.box\.contains\(CGPoint\(x: place\.midX, y: place\.midY\)\)/);
    assert.match(reread, /let keepsSlash = !slash \|\| best\.text\.range\(of: slashPattern, options: \.regularExpression\) != nil/);
    assert.match(reread, /static func cropBox\(_ box: CGRect, from rect: CGRect, in image: CGImage\) -> CGRect/);
    // The same mapping in JS: a box in the middle of a piece lands in the middle of that piece.
    const cropBox = (box: number[], rect: number[], width: number, height: number) => {
      const left = rect[0] + box[0] * rect[2];
      const bottom = rect[1] + (1 - box[1]) * rect[3];
      return [left / width, 1 - bottom / height, (box[2] * rect[2]) / width, (box[3] * rect[3]) / height];
    };
    assert.match(reread, /let left = rect\.minX \+ box\.minX \* rect\.width/);
    assert.match(reread, /let bottom = rect\.minY \+ \(1 - box\.minY\) \* rect\.height/);
    assert.match(reread, /CGRect\(x: left \/ width, y: 1 - bottom \/ height, width: box\.width \* rect\.width \/ width, height: box\.height \* rect\.height \/ height\)/);
    // A piece at pixels x 100, y 800 (from the top), 200 x 100, in a 1000 x 1000 image.
    assert.deepEqual(cropBox([0, 0, 1, 1], [100, 800, 200, 100], 1000, 1000).map((n) => Number(n.toFixed(6))), [0.1, 0.1, 0.2, 0.1]);
  });

  it("checks the time budget before every serial re-read", () => {
    const reread = reader.slice(reader.indexOf("static func withSerialRereads"), reader.indexOf("static func cropBox"));
    assert.match(reread, /static func withSerialRereads\(_ lines: \[TextLine\], in image: CGImage, started: CFAbsoluteTime\)/);
    const loop = reread.slice(reread.indexOf("for index in out.indices"));
    assert.match(loop, /guard CFAbsoluteTimeGetCurrent\(\) - started < rereadBudgetSeconds else \{ break \}\s*done \+= 1/);
    assert.ok(loop.indexOf("rereadBudgetSeconds") < loop.indexOf("image.cropping"));
    assert.match(reader, /details = withSerialRereads\(details, in: cropped, started: started\)/);
  });

  it("reads a barcode only on a slab, only as the cert, and the web never makes it the card #", () => {
    assert.equal([...reader.matchAll(/VNDetectBarcodesRequest\(\)/g)].length, 1);
    assert.match(reader, /let cert = label \? certBarcode\(in: cropped\) : nil/);
    assert.match(reader, /if payload\.count >= 7, payload\.count <= 12, payload\.allSatisfy\(\{ \$0\.isASCII && \$0\.isNumber \}\) \{ return payload \}/);
    assert.match(reader, /if let cert \{ object\["cert"\] = cert \}/);
    const session = read("lib/scan/session.ts");
    assert.match(session, /if \(!label\.certNumber && capture\.cert\) label\.certNumber = capture\.cert;/);
    // Nothing else on the web reads the barcode's cert.
    for (const file of ["lib/scan/match.ts", "lib/scan/raw-text.ts", "lib/scan/slab-label.ts", "lib/scan/alternates.ts"]) {
      assert.doesNotMatch(read(file), /capture\.cert|scan\.cert/, file);
    }
  });

  it("stays quick: the extra reads share the time, and are skipped past a budget", () => {
    assert.match(reader, /static let rereadBudgetSeconds: CFAbsoluteTime = 1\.0/);
    assert.match(reader, /static let voteWaitSeconds: TimeInterval = 0\.5/);
    assert.match(reader, /for frame in frames\.prefix\(2\)/);
    assert.match(reader, /_ = group\.wait\(timeout: \.now\(\) \+ voteWaitSeconds\)/);
    assert.equal([...reader.matchAll(/CFAbsoluteTimeGetCurrent\(\) - started < rereadBudgetSeconds/g)].length, 3);
    assert.match(reader, /if label, CFAbsoluteTimeGetCurrent\(\) - started < rereadBudgetSeconds \{/);
  });
});

describe("native scanner: capture quality, still tap-to-take", () => {
  it("keeps the lens focused near", () => {
    assert.match(camera, /if device\.isAutoFocusRangeRestrictionSupported \{ device\.autoFocusRangeRestriction = \.near \}/);
  });

  it("scores live frames for sharpness and glare, on the phone, drawing nothing", () => {
    assert.match(reader, /enum FrameQuality/);
    assert.match(reader, /static let sharpEnough: Double = 60/);
    assert.match(reader, /static let glareShare: Double = 0\.06/);
    assert.match(camera, /frameOutput\.alwaysDiscardsLateVideoFrames = true/);
    assert.match(camera, /extension CardScannerViewController: AVCaptureVideoDataOutputSampleBufferDelegate/);
    // The hint needs a run of soft or glaring frames, so it doesn't flicker.
    assert.match(camera, /static let hintRun = 3/);
  });

  it("never takes the picture from a live frame: the shutter is still the only way", () => {
    const delegate = camera.slice(camera.indexOf("extension CardScannerViewController: AVCaptureVideoDataOutputSampleBufferDelegate"));
    assert.doesNotMatch(delegate, /capture\(\)|capturePhoto|shutterTapped|handle\(/);
    const quality = camera.slice(camera.indexOf("private func showQuality"), camera.indexOf("private func capture()"));
    assert.doesNotMatch(quality, /capture\(|capturePhoto|handle\(/);
    assert.equal([...camera.matchAll(/photoOutput\.capturePhoto\(/g)].length, 1);
    assert.equal([...camera.matchAll(/(?<!func )\bcapture\(\)/g)].length, 1);
  });

  it("votes with the sharpest recent frames on a snap, and with none on a library photo", () => {
    assert.match(camera, /static let steadyWindow: CFAbsoluteTime = 0\.6/);
    assert.match(camera, /voteFrames = sharpestFrames\(\)/);
    assert.match(camera, /\/\/ A library photo has no live frames to vote with\.\s*voteFrames = \[\]/);
    assert.match(reader, /details = voted\(details, with: others\.all\(\)\)/);
  });

  it("frames replace a photo line only when the photo was unsure and both frames agree", () => {
    const vote = reader.slice(reader.indexOf("static func voted"), reader.indexOf("static func looksLikeLabel"));
    assert.match(reader, /static let voteBelowConfidence: Float = 0\.5/);
    assert.match(vote, /let bothAgree = differing\.count >= 2 && key\(differing\[0\]\.text\) == key\(differing\[1\]\.text\)/);
    assert.match(vote, /if line\.confidence < voteBelowConfidence, bothAgree \{/);
    // Every other frame reading is an alternate only: one replace, and no "surest frame wins".
    assert.match(vote, /\} else \{\s*out\.append\(adding\(line, alternates: extra\)\)/);
    assert.equal([...vote.matchAll(/replacing\(/g)].length, 1);
    assert.doesNotMatch(vote, /surest/);
  });

  it("a frame with no card edge has no vote", () => {
    const frame = reader.slice(reader.indexOf("static func linesOfFrame"), reader.indexOf("// MARK: Voting"));
    assert.match(frame, /guard let edge = detectCard\(in: frame\), let cropped = straighten\(frame, to: edge\) else \{ return \[\] \}/);
    assert.doesNotMatch(frame, /\?\? frame/);
  });

  it("stops scoring and keeping frames while a read is in progress", () => {
    const watch = camera.slice(camera.indexOf("final class FrameWatch"));
    assert.match(watch, /var reading = false/);
    assert.match(watch, /func score\(_ buffer: CVPixelBuffer\) -> \(soft: Bool, glare: Bool\)\? \{\s*guard !reading else \{ return nil \}/);
    // Set on the frame queue at the tap (capture() takes the frames there), cleared when the read ends.
    assert.match(camera, /frameQueue\.sync \{ \[watch\] \(\) -> \[CGImage\] in\s*watch\.reading = true\s*return watch\.takeSharpest\(within: FrameWatch\.steadyWindow\)/);
    assert.match(camera, /private func resumeFrames\(\) \{\s*frameQueue\.async \{ \[watch\] in watch\.reading = false \}/);
    assert.match(camera, /private func finishRead\(_ read: CardRead\) \{\s*resumeFrames\(\)/);
    assert.match(camera, /private func couldNotRead\(\) \{\s*resumeFrames\(\)/);
    // The flag is written nowhere else but the library pick, also on the frame queue.
    assert.equal([...camera.matchAll(/watch\.reading = /g)].length, 3);
    assert.equal([...camera.matchAll(/frameQueue\.(sync|async) \{ \[watch\] (\(\) -> \[CGImage\] )?in\s*watch\.reading = /g)].length, 3);
  });

  it("keeps the frame state off the main actor, touched only on the frame queue", () => {
    assert.match(camera, /nonisolated func captureOutput\(_ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer, from connection: AVCaptureConnection\)/);
    assert.match(camera, /private nonisolated let watch = FrameWatch\(\)/);
    assert.match(camera, /final class FrameWatch: @unchecked Sendable/);
    assert.match(camera, /frameOutput\.setSampleBufferDelegate\(self, queue: self\.frameQueue\)/);
    // The controller itself holds no frame state: it lives in FrameWatch.
    const controller = camera.slice(0, camera.indexOf("final class FrameWatch"));
    assert.doesNotMatch(controller, /sharpFrames|lastScored|softRun|glareRun|clearRun/);
    // The delegate only reads the watch and hops to the main queue for the hint.
    const delegate = controller.slice(controller.indexOf("extension CardScannerViewController: AVCaptureVideoDataOutputSampleBufferDelegate"));
    assert.match(delegate, /let change = watch\.score\(buffer\)/);
    assert.match(delegate, /DispatchQueue\.main\.async \{ \[weak self\] in\s*self\?\.showQuality\(soft: change\.soft, glare: change\.glare\)/);
  });

  it("turns the frames upright: rotation angle on iOS 17 and later, orientation below", () => {
    assert.match(camera, /if #available\(iOS 17\.0, \*\) \{\s*if connection\.isVideoRotationAngleSupported\(90\) \{ connection\.videoRotationAngle = 90 \}\s*\} else if connection\.isVideoOrientationSupported \{\s*connection\.videoOrientation = \.portrait\s*\}/);
    assert.equal([...camera.matchAll(/videoOrientation = /g)].length, 1);
  });

  it("leaves the camera permission text as it was", () => {
    const plist = read(`${APP}/Info.plist`);
    assert.match(plist, /<key>NSCameraUsageDescription<\/key>\s*<string>Slabhold uses the camera to photograph and identify the cards you scan\. Cards are read on your phone\.<\/string>/);
    // Live frames carry no sound: no microphone permission is asked for.
    assert.doesNotMatch(plist, /NSMicrophoneUsageDescription/);
  });
});

describe("native scanner: slabs the shape or the light got wrong", () => {
  const body = reader.slice(reader.indexOf("static func read(image: UIImage"), reader.indexOf("private final class FrameReads"));

  it("skips the flip when the top strip names a grader, or reads a cert with its barcode: a long number alone still asks", () => {
    assert.match(reader, /var label = false/);
    assert.match(body, /out\.label = kind == "slab" \|\| namesGrader\(details\) \|\| \(label && cert != nil\)/);
    const names = reader.slice(reader.indexOf("static func namesGrader("), reader.indexOf("/// A cert-length number in the top strip"));
    assert.match(names, /line\.box\.midY >= 1 - labelStrip/);
    assert.match(names, /\\b\(PSA\|BGS\|SGC\|CGC\|BECKETT\)\\b"#/);
    assert.doesNotMatch(names, /\\d\{7,12\}/);
    // The web is not told: it settles card or slab from the label's own words.
    const js = reader.slice(reader.indexOf("var jsObject"), reader.indexOf("/// Apple Vision on the phone"));
    assert.doesNotMatch(js, /labelGlare|"label"/);
  });

  it("turns a slab shot sideways or upside down upright, by the way its own label lines run", () => {
    assert.match(body, /if kind == "slab", let way = slabTurn\(details\), let level = leveled\(cropped, run: way\) \{/);
    const turn = reader.slice(reader.indexOf("static func slabTurn("), reader.indexOf("static func leveled("));
    // Every label line must run the same way, and not level: a horizontal card in an upright slab is left alone.
    assert.match(turn, /guard let way = label\.first\?\.run, way != 0, label\.allSatisfy\(\{ \$0\.run == way \}\) else \{ return nil \}/);
  });

  it("open beats wrong: the turn is kept only when the label then reads in the top strip", () => {
    assert.match(body, /let again = recognizeText\(in: level\)\s*(\/\/[^\n]*\s*)*if looksLikeLabel\(again\) \{\s*cropped = level\s*details = again\s*upright = true\s*\}/);
  });

  it("glare on the label: a washed-out strip with no cert read is flagged, on the phone, and never sent", () => {
    assert.match(reader, /static let labelGlareShare: Double = 0\.12/);
    assert.match(body, /out\.labelGlare = out\.label && cert == nil && !readsCert\(details\) && \(labelGlare\(in: cropped\) \?\? 0\) > labelGlareShare/);
  });

  it("the glare hint asks for one more tap: once a scan, never a library photo, never taking the picture itself", () => {
    assert.match(camera, /if read\.labelGlare, !glareAsked, !fromLibrary \{\s*glareAsked = true\s*askAgainForGlare\(\)\s*return\s*\}/);
    const ask = camera.slice(camera.indexOf("private func askAgainForGlare"), camera.indexOf("private func end("));
    assert.match(ask, /show\(\.labelGlare\)/);
    assert.match(ask, /capturing = false/);
    assert.doesNotMatch(ask, /capture\(\)|capturePhoto/);
    assert.match(camera, /fromLibrary = true/);
  });
});
