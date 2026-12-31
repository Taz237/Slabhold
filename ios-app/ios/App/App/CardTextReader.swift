import CoreImage
import UIKit
import Vision

/// What one scan read: the text lines (top to bottom), the whole photo,
/// and whether it looks like a raw card or a graded slab. Everything happens on
/// the phone. Only this goes back to the web page; nothing is sent anywhere else.
/// One line of text as Vision read it: the best string, the next best readings, how sure Vision
/// was, where it sits in the straightened crop, and which pass read it.
struct TextLine {
    var text: String
    /// Other readings of the same line, best first. Never the same as `text`.
    var alternates: [String]
    var confidence: Float
    /// In the straightened crop, 0...1, origin bottom left (Vision's own).
    var box: CGRect
    /// "card" (the whole crop), "label" (the slab label strip, read again larger),
    /// "serial" (a serial's box, read again larger), "vote" (three frames agreed) or
    /// "edge" (a serial printed sideways along the card's left or right edge).
    var source: String
    /// Which way the line runs in the crop: 0 level, 1 up the crop (bottom to top),
    /// -1 down it (top to bottom), 2 upside down.
    var run: Int = 0
}

struct CardRead {
    var lines: [String]
    var backLines: [String]?
    /// The photo that is saved and shown: the whole photo, exactly as it was taken or picked. Only
    /// turned the right way up, and scaled down to `maxImageSide` when it is sent. Never cropped,
    /// never straightened, never trimmed.
    var image: UIImage?
    /// The crop the phone read, for the web's own color and picture checks only. Never saved and
    /// never shown. Nil when it is the same picture as `image`.
    var readImage: UIImage? = nil
    /// The back's photo, whole as well, when the camera took the back too. The web flips the
    /// reveal card to it while the card is read.
    var backImage: UIImage? = nil
    /// The camera asked for the back (front then back), whether it was taken or skipped.
    var backAsked = false
    /// "card", "slab", or nil when no card edge was found.
    var kind: String?
    /// The outer frame's average color as hue, saturation, brightness (0...1). Raw cards only.
    /// The web names it and uses it only to break a tie between parallels sold titles offer.
    var border: [Double]? = nil
    /// One entry per line in `lines`, same order.
    var details: [TextLine] = []
    /// One entry per line in `backLines`, same order.
    var backDetails: [TextLine]? = nil
    /// A slab's cert number from its barcode. Only ever the cert, never the card number.
    var cert: String? = nil
    /// A slab by its shape, or by its label: the top strip names a grader, or reads a cert with
    /// its barcode. The camera skips the flip step for it. Not sent to the web.
    var label = false
    /// A slab whose label strip is washed out and read no cert: the camera asks for one more
    /// try. Not sent to the web.
    var labelGlare = false

    /// The shape lib/ios/scanner.ts (scanCaptureFrom) checks. `lines` and `backLines` are the
    /// best strings, as before; everything added sits in new keys, so older web code still works.
    var jsObject: [String: Any] {
        var object: [String: Any] = ["lines": lines]
        if let backLines { object["backLines"] = backLines }
        if let kind { object["kind"] = kind }
        if let border { object["border"] = border }
        if details.count == lines.count, !details.isEmpty {
            object["alternates"] = details.map { $0.alternates }
            object["confidences"] = details.map { Double($0.confidence) }
            object["boxes"] = details.map { [Double($0.box.minX), Double($0.box.minY), Double($0.box.width), Double($0.box.height)] }
            object["sources"] = details.map { $0.source }
        }
        if let backLines, let backDetails, backDetails.count == backLines.count, !backDetails.isEmpty {
            object["backAlternates"] = backDetails.map { $0.alternates }
            object["backConfidences"] = backDetails.map { Double($0.confidence) }
        }
        if let cert { object["cert"] = cert }
        if let image, let dataUrl = CardTextReader.jpegDataUrl(image) { object["image"] = dataUrl }
        if let readImage, let dataUrl = CardTextReader.jpegDataUrl(readImage) { object["readImage"] = dataUrl }
        if let backImage, let dataUrl = CardTextReader.jpegDataUrl(backImage) { object["backImage"] = dataUrl }
        if backAsked { object["backAsked"] = true }
        return object
    }
}

/// Apple Vision on the phone: find the card's edges, straighten it, read the text.
enum CardTextReader {
    /// A raw card is 2.5 x 3.5 in (0.71). A slab is about 3.1 x 5.3 in (0.58).
    static let slabAspectBelow: Float = 0.65
    /// Most lines and characters a read returns. lib/ios/scanner.ts caps the same.
    static let maxLines = 80
    static let maxLineLength = 200
    /// The crop's long side. Enough for the card photo, small enough to hand over quickly.
    static let maxImageSide: CGFloat = 1280
    /// A card inside a toploader or sleeve covers about this share of the first crop.
    static let innerCardMinArea: CGFloat = 0.55
    static let innerCardMaxArea: CGFloat = 0.97
    /// Each side of the crop the border color is read from loses this share. Never the saved photo.
    static let edgeTrim: CGFloat = 0.012
    /// How many rectangles the card finder weighs, so a slab's outer case is among them.
    static let maxCardCandidates = 8
    /// The card inside a slab covers about half of it. Outside this share, it isn't that card's slab.
    static let slabCardMinShare: CGFloat = 0.35
    static let slabCardMaxShare: CGFloat = 0.7
    /// The card's box may poke this share of its own size past the slab's box (tilt, a soft edge).
    static let slabSlack: CGFloat = 0.04
    /// A card is turned upright only when at least this many lines run sideways, the same way,
    /// and they hold this share of all the letters read. Anything less stays as it was shot.
    static let sidewaysMinLines = 3
    static let sidewaysLetterShare = 0.9
    private static let context = CIContext()

    /// The smallest text Vision reads, as a share of the image height. Vision's default is 1/32,
    /// which drops a slab label's small print, a stamped serial and a back's card number.
    static let minimumTextHeight: Float = 0.008
    /// The top share of the crop where a slab's label sits.
    static let labelStrip: CGFloat = 0.22
    /// The label strip and a serial's box are enlarged this much before they are read again.
    static let labelScale: CGFloat = 2
    static let serialScale: CGFloat = 3
    /// Most serial boxes read again per scan.
    static let maxSerialRereads = 4
    /// Two boxes are the same line when this share of the smaller one overlaps.
    static let sameLineOverlap: CGFloat = 0.5
    /// The second and third frames get this long to finish, so a scan stays quick.
    static let voteWaitSeconds: TimeInterval = 0.5
    /// Past this, the extra reads are skipped: the whole scan stays well under 1.5 s.
    static let rereadBudgetSeconds: CFAbsoluteTime = 1.0

    /// Reads a photo: the library pick, or the frame the live camera captured. `frames` are
    /// the sharpest recent camera frames (none for a library pick); their text votes line by line.
    /// `edges` is false for a card's back, which skips the sideways serial pass and the look for a
    /// slab's label. Every crop in here is for reading only: the photo that comes back is whole.
    static func read(image: UIImage, frames: [CGImage] = [], edges: Bool = true) -> CardRead {
        guard let normal = normalized(image), let cgImage = normal.cgImage else {
            return CardRead(lines: [], backLines: nil, image: nil, kind: nil)
        }
        var started = CFAbsoluteTimeGetCurrent()
        // The other frames are read at the same time as the photo.
        let others = FrameReads()
        let group = DispatchGroup()
        for frame in frames.prefix(2) {
            group.enter()
            DispatchQueue.global(qos: .userInitiated).async {
                others.add(CardTextReader.linesOfFrame(frame))
                group.leave()
            }
        }
        let edge = detectCard(in: cgImage)
        var cropped = edge.flatMap { straighten(cgImage, to: $0) } ?? cgImage
        var details = recognizeText(in: cropped)
        var kind = edge.map { aspect(of: $0, width: cgImage.width, height: cgImage.height) < slabAspectBelow ? "slab" : "card" }
        // The card finder can lock onto the card inside a slab and miss the case around it. The
        // label is then outside this crop, so it is looked for in the whole photo. When it is
        // there, the crop that is read is the whole slab, label and all.
        var byLabel = false
        if edges, kind != "slab", !namesGrader(details) {
            let looked = CFAbsoluteTimeGetCurrent()
            if let edge {
                if let slab = slabByLabel(around: CardCorners(edge), in: cgImage), let whole = straighten(cgImage, to: slab) {
                    cropped = whole
                    details = recognizeText(in: whole)
                    kind = "slab"
                    byLabel = true
                }
            } else if SlabLabel.reads(details, besideCard: false) {
                // No edge at all: the crop is already the whole photo.
                kind = "slab"
                byLabel = true
            }
            // This look keeps its own time, so a raw card's other reads get as long as they always did.
            started += CFAbsoluteTimeGetCurrent() - looked
        }
        // A horizontal card turned sideways to fit the guide: the crop is turned back, and the
        // text is read again level. Never a slab: a horizontal card sits sideways in its slab.
        var upright = false
        if kind == "card", cropped.height > cropped.width, !looksLikeLabel(details),
           let clockwise = sidewaysTurn(details), let level = turned(cropped, clockwise: clockwise, scale: 1) {
            cropped = level
            details = recognizeText(in: level)
            upright = true
        }
        // A slab shot sideways or upside down: turned upright by the way its own label lines run.
        if kind == "slab", let way = slabTurn(details), let level = leveled(cropped, run: way) {
            let again = recognizeText(in: level)
            // Kept only when the label then reads level in the top strip. If not, as shot.
            if looksLikeLabel(again) {
                cropped = level
                details = again
                upright = true
            }
        }
        // The other frames were not turned, or were cut to the card inside its slab, so their boxes
        // would not line up: no vote then.
        if !frames.isEmpty, !upright, !byLabel {
            _ = group.wait(timeout: .now() + voteWaitSeconds)
            details = voted(details, with: others.all())
        }
        // A slab's label is small print: read the strip again, larger.
        let label = kind == "slab" || looksLikeLabel(details)
        if label, CFAbsoluteTimeGetCurrent() - started < rereadBudgetSeconds {
            details = merged(details, with: labelLines(in: cropped))
        }
        details = withSerialRereads(details, in: cropped, started: started)
        // A raw card's front with no serial read: it may be printed sideways along an edge.
        if edges, kind == "card", !label {
            details = withEdgeSerial(details, in: cropped, started: started)
        }
        // The barcode is read only on a slab, and only for its cert number.
        let cert = label ? certBarcode(in: cropped) : nil
        details = Array(ordered(details).prefix(maxLines))
        let lines = details.map { $0.text }
        // Text is read from the first crop, and the border color from that crop cut tight on the
        // card, on the phone. Only for a card we found the edges of. Neither is ever saved or shown.
        let tight = edge == nil ? cropped : tighten(cropped, slab: kind == "slab")
        let border = kind == "card" ? borderColor(of: tight) : nil
        // The saved photo is the photo itself, whole, only the right way up. No crop goes here.
        var out = CardRead(lines: lines, backLines: nil, image: UIImage(cgImage: cgImage), kind: kind, border: border, details: details, backDetails: nil, cert: cert)
        out.readImage = edge == nil && !byLabel ? nil : UIImage(cgImage: tight)
        // A long number alone in the top strip is not enough to skip a raw card's back.
        out.label = kind == "slab" || namesGrader(details) || (label && cert != nil)
        out.labelGlare = out.label && cert == nil && !readsCert(details) && (labelGlare(in: cropped) ?? 0) > labelGlareShare
        return out
    }

    /// Lines read from the other frames, gathered from other threads.
    private final class FrameReads {
        private var reads: [[TextLine]] = []
        private let lock = NSLock()
        func add(_ lines: [TextLine]) {
            lock.lock()
            reads.append(lines)
            lock.unlock()
        }
        func all() -> [[TextLine]] {
            lock.lock()
            defer { lock.unlock() }
            return reads
        }
    }

    /// One camera frame, straightened the same way as the photo, as text lines. A frame with
    /// no card edge has no vote: its boxes wouldn't line up with the photo's.
    static func linesOfFrame(_ frame: CGImage) -> [TextLine] {
        guard let edge = detectCard(in: frame), let cropped = straighten(frame, to: edge) else { return [] }
        return recognizeText(in: cropped)
    }

    // MARK: Voting, label and serial re-reads

    private static func key(_ text: String) -> String {
        text.uppercased().split(separator: " ").joined(separator: " ")
    }

    /// The share of the smaller box that the two boxes share.
    static func overlap(_ a: CGRect, _ b: CGRect) -> CGFloat {
        let shared = a.intersection(b)
        if shared.isNull || shared.isEmpty { return 0 }
        let smaller = min(a.width * a.height, b.width * b.height)
        return smaller > 0 ? (shared.width * shared.height) / smaller : 0
    }

    /// `line` with `text` as its best reading; what it said before becomes an alternate.
    private static func replacing(_ line: TextLine, text: String, confidence: Float, source: String, extra: [String] = []) -> TextLine {
        var out = line
        var alternates: [String] = []
        for candidate in [line.text] + line.alternates + extra where key(candidate) != key(text) {
            if !alternates.contains(where: { key($0) == key(candidate) }) { alternates.append(candidate) }
        }
        out.text = text
        out.confidence = confidence
        out.source = source
        out.alternates = Array(alternates.prefix(3))
        return out
    }

    /// `line` with more alternates, never repeating its own text.
    private static func adding(_ line: TextLine, alternates extra: [String]) -> TextLine {
        replacing(line, text: line.text, confidence: line.confidence, source: line.source, extra: extra)
    }

    /// The frames may change a photo line only when Vision was under this sure of it.
    static let voteBelowConfidence: Float = 0.5

    /// Three frames vote line by line. The other two frames replace a photo line only when
    /// Vision was unsure of the photo's reading and both of them read the same thing. Every
    /// other frame reading is kept as an alternate, never as the line.
    static func voted(_ lines: [TextLine], with others: [[TextLine]]) -> [TextLine] {
        guard !others.isEmpty else { return lines }
        var out: [TextLine] = []
        for line in lines {
            let matches = others.compactMap { frame in
                frame.max { overlap($0.box, line.box) < overlap($1.box, line.box) }
            }.filter { overlap($0.box, line.box) >= sameLineOverlap }
            let differing = matches.filter { key($0.text) != key(line.text) }
            guard !differing.isEmpty else {
                out.append(line)
                continue
            }
            let extra = differing.map { $0.text }
            let bothAgree = differing.count >= 2 && key(differing[0].text) == key(differing[1].text)
            if line.confidence < voteBelowConfidence, bothAgree {
                let confidence = max(differing[0].confidence, differing[1].confidence)
                out.append(replacing(line, text: differing[0].text, confidence: confidence, source: "vote", extra: extra))
            } else {
                out.append(adding(line, alternates: extra))
            }
        }
        // A line the photo missed counts only when both other frames read it the same.
        if others.count >= 2 {
            for candidate in others[0] where !out.contains(where: { overlap($0.box, candidate.box) >= sameLineOverlap }) {
                let twin = others[1].first { overlap($0.box, candidate.box) >= sameLineOverlap && key($0.text) == key(candidate.text) }
                if twin != nil {
                    var line = candidate
                    line.source = "vote"
                    out.append(line)
                }
            }
        }
        return out
    }

    /// A grader's name or a cert-length number in the top strip: a slab label.
    static func looksLikeLabel(_ lines: [TextLine]) -> Bool {
        lines.contains { line in
            guard line.box.midY >= 1 - labelStrip else { return false }
            return line.text.range(of: #"\b(PSA|BGS|SGC|CGC|BECKETT)\b|\b\d{7,12}\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        }
    }

    /// A grader's name in the top strip.
    static func namesGrader(_ lines: [TextLine]) -> Bool {
        lines.contains { line in
            guard line.box.midY >= 1 - labelStrip else { return false }
            return line.text.range(of: #"\b(PSA|BGS|SGC|CGC|BECKETT)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        }
    }

    /// A cert-length number in the top strip.
    static func readsCert(_ lines: [TextLine]) -> Bool {
        lines.contains { line in
            guard line.box.midY >= 1 - labelStrip else { return false }
            return line.text.range(of: #"\b\d{7,12}\b"#, options: .regularExpression) != nil
        }
    }

    /// This share of blown-out pixels in a slab's label strip reads as glare on the label.
    static let labelGlareShare: Double = 0.12

    /// The share of blown-out pixels in the label strip (the top of the crop), from a small
    /// gray copy of it. Nil when the strip can't be drawn. Nothing is kept and nothing leaves the phone.
    static func labelGlare(in image: CGImage) -> Double? {
        let height = (CGFloat(image.height) * labelStrip).rounded()
        guard height >= 8, let strip = image.cropping(to: CGRect(x: 0, y: 0, width: CGFloat(image.width), height: height)) else { return nil }
        return washedOut(strip)
    }

    /// The share of blown-out pixels in a piece of a photo, from a small gray copy of it.
    static func washedOut(_ strip: CGImage) -> Double? {
        let width = 96
        let rows = 24
        guard let small = CGContext(data: nil, width: width, height: rows, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return nil }
        small.interpolationQuality = .low
        small.draw(strip, in: CGRect(x: 0, y: 0, width: width, height: rows))
        guard let data = small.data else { return nil }
        let rowBytes = small.bytesPerRow
        let pixels = data.assumingMemoryBound(to: UInt8.self)
        var bright = 0
        for y in 0..<rows {
            for x in 0..<width where pixels[y * rowBytes + x] >= 250 {
                bright += 1
            }
        }
        return Double(bright) / Double(width * rows)
    }

    /// The label strip (the top of the crop), enlarged and read again, in the crop's own coordinates.
    static func labelLines(in image: CGImage) -> [TextLine] {
        let height = (CGFloat(image.height) * labelStrip).rounded()
        guard height >= 8, let strip = image.cropping(to: CGRect(x: 0, y: 0, width: CGFloat(image.width), height: height)) else { return [] }
        let larger = upscaled(strip, by: labelScale) ?? strip
        return recognizeText(in: larger).map { line in
            var out = line
            // The strip is the top share of the crop; Vision's y runs up from the bottom.
            out.box = CGRect(x: line.box.minX, y: (1 - labelStrip) + line.box.minY * labelStrip, width: line.box.width, height: line.box.height * labelStrip)
            out.source = "label"
            return out
        }
    }

    /// A second pass merged into the first: where both read the same spot, the surer text
    /// wins and the other becomes an alternate; a line only the second pass found is added.
    static func merged(_ lines: [TextLine], with extra: [TextLine]) -> [TextLine] {
        var out = lines
        for candidate in extra {
            if let index = out.firstIndex(where: { overlap($0.box, candidate.box) >= sameLineOverlap }) {
                let current = out[index]
                if key(current.text) == key(candidate.text) { continue }
                if candidate.confidence > current.confidence {
                    out[index] = replacing(current, text: candidate.text, confidence: candidate.confidence, source: candidate.source, extra: candidate.alternates)
                } else {
                    out[index] = adding(current, alternates: [candidate.text])
                }
            } else {
                out.append(candidate)
            }
        }
        return out
    }

    /// A serial ("23/99") or digits Vision wasn't sure of: that box is cropped with some
    /// room around it, enlarged and read again. The new reading replaces the line only when it
    /// sits on the same spot, keeps the slash if there was one, and Vision is surer of it.
    /// Anything else is kept as an alternate. The time budget is checked before every re-read.
    static func withSerialRereads(_ lines: [TextLine], in image: CGImage, started: CFAbsoluteTime) -> [TextLine] {
        var out = lines
        var done = 0
        let slashPattern = #"\d\s*/\s*\d"#
        for index in out.indices where done < maxSerialRereads {
            let line = out[index]
            let slash = line.text.range(of: slashPattern, options: .regularExpression) != nil
            let unsureDigits = line.confidence < 0.5 && line.text.rangeOfCharacter(from: .decimalDigits) != nil
            guard slash || unsureDigits else { continue }
            guard CFAbsoluteTimeGetCurrent() - started < rereadBudgetSeconds else { break }
            done += 1
            let rect = pixelRect(for: line.box, in: image, padding: 0.4)
            guard let crop = image.cropping(to: rect) else { continue }
            let larger = upscaled(crop, by: serialScale) ?? crop
            let again = recognizeText(in: larger).filter { $0.text.rangeOfCharacter(from: .decimalDigits) != nil && key($0.text) != key(line.text) }
            guard let best = again.max(by: { $0.confidence < $1.confidence }) else { continue }
            // The re-read's box, back in the whole crop: its center must sit inside the line it replaces.
            let place = cropBox(best.box, from: rect, in: image)
            let sameSpot = line.box.contains(CGPoint(x: place.midX, y: place.midY))
            let keepsSlash = !slash || best.text.range(of: slashPattern, options: .regularExpression) != nil
            if sameSpot, keepsSlash, best.confidence > line.confidence {
                out[index] = replacing(line, text: best.text, confidence: best.confidence, source: "serial", extra: best.alternates)
            } else {
                out[index] = adding(line, alternates: again.map { $0.text })
            }
        }
        return out
    }

    // MARK: A serial printed sideways along an edge

    /// The left and right share of the crop that is read again, turned both ways. Wide enough
    /// to reach the card's edge when the crop is its toploader.
    static let edgeStrip: CGFloat = 0.18
    /// A strip is resized so its short side is about this many pixels: small foil print gets
    /// larger on a small photo, and a large photo costs less time.
    static let edgeStripSide: CGFloat = 320
    /// All four edge reads together get this long. Past it, nothing is added.
    static let edgeWaitSeconds: TimeInterval = 0.15
    /// A serial ("23/99") anywhere in a line.
    static let serialPattern = #"\d{1,4}\s*/\s*\d{1,4}"#
    /// A whole line that is only a serial, with the letters Vision mixes up with digits.
    static let edgeSerialPattern = #"^[0-9OolIS]{1,4}\s*/\s*[0-9OolIS]{1,4}$"#

    static func hasSerial(_ lines: [TextLine]) -> Bool {
        lines.contains { $0.text.range(of: serialPattern, options: .regularExpression) != nil }
    }

    /// The digit Vision most likely saw, for the few letters it mixes up with one.
    static func edgeDigit(_ character: Character) -> Character {
        switch character {
        case "O", "o": return "0"
        case "l", "I": return "1"
        case "S": return "5"
        default: return character
        }
    }

    /// The serial an edge strip's line prints ("03/10"), or nil. The whole line must be a
    /// serial: up to four digits, a slash, up to four digits, the run larger than the number.
    /// A letter counts as its digit only when its side of the slash has a real digit too, so
    /// border lines and words never make one. Nothing is guessed: no serial shape, no serial.
    static func edgeSerial(from text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.range(of: edgeSerialPattern, options: .regularExpression) != nil else { return nil }
        let parts = trimmed.split(separator: "/").map { $0.trimmingCharacters(in: .whitespaces) }
        guard parts.count == 2, parts.allSatisfy({ part in part.contains(where: { $0.isASCII && $0.isNumber }) }) else { return nil }
        let sides = parts.map { String($0.map(edgeDigit)) }
        guard let number = Int(sides[0]), let run = Int(sides[1]), number >= 1, run >= 2, run > number else { return nil }
        return sides[0] + "/" + sides[1]
    }

    /// A box read in a strip turned a quarter turn, back in the strip as it sat (both 0...1,
    /// origin bottom left).
    static func unturned(_ box: CGRect, clockwise: Bool) -> CGRect {
        clockwise
            ? CGRect(x: 1 - box.maxY, y: box.minX, width: box.height, height: box.width)
            : CGRect(x: box.minY, y: 1 - box.maxX, width: box.height, height: box.width)
    }

    /// The image resized, then turned a quarter turn, so text running along an edge reads level.
    static func turned(_ image: CGImage, clockwise: Bool, scale: CGFloat) -> CGImage? {
        var input = CIImage(cgImage: image)
        if abs(scale - 1) > 0.05, let filter = CIFilter(name: "CILanczosScaleTransform") {
            filter.setValue(input, forKey: kCIInputImageKey)
            filter.setValue(scale, forKey: kCIInputScaleKey)
            filter.setValue(1.0, forKey: kCIInputAspectRatioKey)
            if let scaled = filter.outputImage { input = scaled }
        }
        // Core Image's y runs up, like Vision's, so these are exact quarter turns.
        let turn = clockwise ? CGAffineTransform(a: 0, b: -1, c: 1, d: 0, tx: 0, ty: 0) : CGAffineTransform(a: 0, b: 1, c: -1, d: 0, tx: 0, ty: 0)
        let output = input.transformed(by: turn)
        return context.createCGImage(output, from: output.extent)
    }

    /// No serial was read: the crop's left and right edge strips are read again, turned both
    /// ways, all at once. Only a serial is kept from them, and only when every read that found
    /// one found the same one. Skipped when the scan is already past its time budget, and
    /// nothing is added when the reads take longer than edgeWaitSeconds.
    static func withEdgeSerial(_ lines: [TextLine], in image: CGImage, started: CFAbsoluteTime) -> [TextLine] {
        guard !hasSerial(lines), CFAbsoluteTimeGetCurrent() - started < rereadBudgetSeconds else { return lines }
        let width = CGFloat(image.width), height = CGFloat(image.height)
        let side = (width * edgeStrip).rounded()
        guard side >= 8, height >= 8 else { return lines }
        #if DEBUG
        let began = CFAbsoluteTimeGetCurrent()
        defer { print("Edge serial pass: \(Int((CFAbsoluteTimeGetCurrent() - began) * 1000)) ms") }
        #endif
        let scale = min(edgeStripSide / side, 4096 / height)
        let strips = [CGRect(x: width - side, y: 0, width: side, height: height), CGRect(x: 0, y: 0, width: side, height: height)]
        let reads = FrameReads()
        let group = DispatchGroup()
        for rect in strips {
            guard let strip = image.cropping(to: rect) else { continue }
            for clockwise in [true, false] {
                group.enter()
                DispatchQueue.global(qos: .userInitiated).async {
                    if let level = CardTextReader.turned(strip, clockwise: clockwise, scale: scale) {
                        let found = CardTextReader.recognizeText(in: level).compactMap { line in
                            CardTextReader.edgeLine(line, clockwise: clockwise, from: rect, in: image)
                        }
                        reads.add(found)
                    }
                    group.leave()
                }
            }
        }
        guard group.wait(timeout: .now() + edgeWaitSeconds) == .success else { return lines }
        guard let serial = agreedSerial(reads.all().flatMap { $0 }) else { return lines }
        // Added as its own line, never merged over one: a real line near the edge is never replaced.
        return lines + [serial]
    }

    /// A line read in a turned strip as an "edge" line in the whole crop, or nil when it isn't
    /// a serial. What Vision first said rides along as an alternate.
    static func edgeLine(_ line: TextLine, clockwise: Bool, from rect: CGRect, in image: CGImage) -> TextLine? {
        guard let serial = edgeSerial(from: line.text) else { return nil }
        let original = line.text.trimmingCharacters(in: .whitespacesAndNewlines)
        return TextLine(text: serial, alternates: original == serial ? [] : [original], confidence: line.confidence, box: cropBox(unturned(line.box, clockwise: clockwise), from: rect, in: image), source: "edge")
    }

    /// The one serial the edge reads agree on. Read upside down, "06/10" looks like "01/90":
    /// when two reads name different serials, neither is trusted and the run stays open.
    static func agreedSerial(_ found: [TextLine]) -> TextLine? {
        guard let best = found.max(by: { $0.confidence < $1.confidence }) else { return nil }
        return found.allSatisfy({ $0.text == best.text }) ? best : nil
    }

    /// A box read inside a cropped piece (0...1 of the piece, origin bottom left) as a box in
    /// the whole image (0...1, origin bottom left). `rect` is the piece in pixels, origin top left.
    static func cropBox(_ box: CGRect, from rect: CGRect, in image: CGImage) -> CGRect {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        guard width > 0, height > 0 else { return .zero }
        let left = rect.minX + box.minX * rect.width
        let bottom = rect.minY + (1 - box.minY) * rect.height
        return CGRect(x: left / width, y: 1 - bottom / height, width: box.width * rect.width / width, height: box.height * rect.height / height)
    }

    /// A Vision box (0...1, origin bottom left) as pixels (origin top left), grown by a share of its height.
    static func pixelRect(for box: CGRect, in image: CGImage, padding: CGFloat) -> CGRect {
        let width = CGFloat(image.width), height = CGFloat(image.height)
        let rect = CGRect(x: box.minX * width, y: (1 - box.maxY) * height, width: box.width * width, height: box.height * height)
        let pad = max(4, rect.height * padding)
        return rect.insetBy(dx: -pad, dy: -pad).intersection(CGRect(x: 0, y: 0, width: width, height: height)).integral
    }

    /// The image enlarged with Lanczos resampling, or nil when it can't be.
    static func upscaled(_ image: CGImage, by scale: CGFloat) -> CGImage? {
        // Past this size the enlargement costs more time than it earns.
        guard CGFloat(max(image.width, image.height)) * scale <= 4096, let filter = CIFilter(name: "CILanczosScaleTransform") else { return nil }
        filter.setValue(CIImage(cgImage: image), forKey: kCIInputImageKey)
        filter.setValue(scale, forKey: kCIInputScaleKey)
        filter.setValue(1.0, forKey: kCIInputAspectRatioKey)
        guard let output = filter.outputImage else { return nil }
        return context.createCGImage(output, from: output.extent)
    }

    /// A slab's cert number from its barcode: 7 to 12 digits and nothing else. Used only as
    /// the cert; the web never reads it as a card number.
    static func certBarcode(in image: CGImage) -> String? {
        let request = VNDetectBarcodesRequest()
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        for observation in request.results ?? [] {
            guard let payload = observation.payloadStringValue?.trimmingCharacters(in: .whitespacesAndNewlines) else { continue }
            if payload.count >= 7, payload.count <= 12, payload.allSatisfy({ $0.isASCII && $0.isNumber }) { return payload }
        }
        return nil
    }

    /// Top to bottom, then left to right.
    static func ordered(_ lines: [TextLine]) -> [TextLine] {
        lines.sorted { a, b in
            let rowGap = a.box.midY - b.box.midY
            if abs(rowGap) > 0.02 { return rowGap > 0 }
            return a.box.minX < b.box.minX
        }
    }

    /// The share of each side, inside the edge, that counts as the frame.
    static let borderBand: CGFloat = 0.08

    /// The average color of the card's outer frame as [hue, saturation, brightness], each 0...1.
    /// Drawn small (40 x 56) so it's quick; nil when it can't tell.
    static func borderColor(of image: CGImage) -> [Double]? {
        let width = 40, height = 56
        guard let context = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: CGColorSpaceCreateDeviceRGB(),
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        context.interpolationQuality = .medium
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let data = context.data else { return nil }
        let pixels = data.bindMemory(to: UInt8.self, capacity: width * height * 4)
        let bandX = max(1, Int(CGFloat(width) * borderBand))
        let bandY = max(1, Int(CGFloat(height) * borderBand))
        var red = 0.0, green = 0.0, blue = 0.0, count = 0.0
        for y in 0..<height {
            for x in 0..<width where x < bandX || y < bandY || x >= width - bandX || y >= height - bandY {
                let index = (y * width + x) * 4
                red += Double(pixels[index])
                green += Double(pixels[index + 1])
                blue += Double(pixels[index + 2])
                count += 1
            }
        }
        guard count > 0 else { return nil }
        let color = UIColor(red: red / count / 255, green: green / count / 255, blue: blue / count / 255, alpha: 1)
        var hue: CGFloat = 0, saturation: CGFloat = 0, brightness: CGFloat = 0, alpha: CGFloat = 0
        guard color.getHue(&hue, saturation: &saturation, brightness: &brightness, alpha: &alpha) else { return nil }
        return [Double(hue), Double(saturation), Double(brightness)]
    }

    // MARK: A slab found by its label

    /// The slab around `card`, found by the grading label past the card's end anywhere in the whole
    /// photo. For reading only: the saved photo is never cut to it. The case's own edge when a
    /// softer look finds one that holds the card and the label, else a slab's size around the card.
    /// Nil when no label is there: a raw card stays one.
    static func slabByLabel(around card: CardCorners, in image: CGImage) -> CardCorners? {
        let width = image.width, height = image.height
        guard let label = SlabLabel.near(card, lines: recognizeText(in: image), width: width, height: height) else { return nil }
        return SlabLabel.caseEdge(around: card, label: label, among: holderEdges(in: image), width: width, height: height)
            ?? SlabLabel.slab(around: card, label: label, upright: SlabLabel.isUpright(card, width: width, height: height))
    }

    /// Every rectangle that could be a slab's case. A softer look than `detectCard`: clear plastic
    /// makes a faint edge. Used only once a label was read past the card.
    static func holderEdges(in image: CGImage) -> [CardCorners] {
        let request = VNDetectRectanglesRequest()
        request.minimumAspectRatio = 0.4
        request.maximumAspectRatio = 1
        request.minimumSize = 0.25
        request.minimumConfidence = 0.4
        request.maximumObservations = 16
        request.quadratureTolerance = 25
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return []
        }
        return (request.results ?? []).map { CardCorners($0) }
    }

    /// The crop cut tight on the card, for its border color only (`borderColor`, and the web's
    /// color and picture checks). Never saved, never shown.
    /// A raw card in a toploader or sleeve: the card's own edge inside the first
    /// crop is found and straightened, cutting the plastic away. A slab keeps its
    /// label. Then a thin sliver comes off each side.
    static func tighten(_ image: CGImage, slab: Bool) -> CGImage {
        var out = image
        if !slab, let inner = detectInnerCard(in: image), let straight = straighten(image, to: inner) {
            out = straight
        }
        return trimmed(out, by: edgeTrim)
    }

    /// A card-shaped edge filling most, but not all, of the crop: the card inside its holder.
    static func detectInnerCard(in image: CGImage) -> VNRectangleObservation? {
        let request = VNDetectRectanglesRequest()
        request.minimumAspectRatio = 0.6
        request.maximumAspectRatio = 0.85
        request.minimumSize = 0.6
        request.minimumConfidence = 0.7
        request.maximumObservations = 1
        request.quadratureTolerance = 15
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        guard let edge = request.results?.first else { return nil }
        let area = edge.boundingBox.width * edge.boundingBox.height
        return area >= innerCardMinArea && area <= innerCardMaxArea ? edge : nil
    }

    /// The same image with a share of each side cut off.
    static func trimmed(_ image: CGImage, by share: CGFloat) -> CGImage {
        let dx = (CGFloat(image.width) * share).rounded()
        let dy = (CGFloat(image.height) * share).rounded()
        let rect = CGRect(x: dx, y: dy, width: CGFloat(image.width) - 2 * dx, height: CGFloat(image.height) - 2 * dy)
        guard rect.width > 0, rect.height > 0 else { return image }
        return image.cropping(to: rect) ?? image
    }

    /// The card-shaped rectangle Vision is surest of, or nil. When that is the card inside a
    /// slab, the slab's outer case is returned instead, so the label and the plastic are kept.
    static func detectCard(in image: CGImage) -> VNRectangleObservation? {
        let request = VNDetectRectanglesRequest()
        request.minimumAspectRatio = 0.45
        request.maximumAspectRatio = 0.9
        request.minimumSize = 0.25
        request.minimumConfidence = 0.6
        request.maximumObservations = maxCardCandidates
        request.quadratureTolerance = 20
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return nil
        }
        guard let found = request.results, let first = found.first else { return nil }
        return slabAround(first, among: found, width: image.width, height: image.height) ?? first
    }

    /// The slab whose case holds `card`, when the card finder locked onto the card inside it.
    /// Only a slab-shaped rectangle that contains the card, with the card covering about half
    /// of it, counts: a table, a mat or a toploader never does. The closest fit wins. Nil when
    /// `card` is already slab-shaped or nothing fits, and the first find is kept as before.
    static func slabAround(_ card: VNRectangleObservation, among found: [VNRectangleObservation], width: Int, height: Int) -> VNRectangleObservation? {
        guard aspect(of: card, width: width, height: height) >= slabAspectBelow else { return nil }
        let inner = card.boundingBox
        let innerArea = inner.width * inner.height
        guard innerArea > 0 else { return nil }
        let core = inner.insetBy(dx: inner.width * slabSlack, dy: inner.height * slabSlack)
        func area(_ edge: VNRectangleObservation) -> CGFloat { edge.boundingBox.width * edge.boundingBox.height }
        let slabs = found.filter { edge in
            let outerArea = area(edge)
            guard outerArea > 0, edge.boundingBox.contains(core) else { return false }
            let share = innerArea / outerArea
            guard share >= slabCardMinShare, share <= slabCardMaxShare else { return false }
            return aspect(of: edge, width: width, height: height) < slabAspectBelow
        }
        return slabs.min { area($0) < area($1) }
    }

    /// Which way one read line runs, from its corners (Vision's y runs up).
    static func run(of observation: VNRectangleObservation, width: Int, height: Int) -> Int {
        let dx = (observation.topRight.x - observation.topLeft.x) * CGFloat(width)
        let dy = (observation.topRight.y - observation.topLeft.y) * CGFloat(height)
        if abs(dx) >= abs(dy) { return dx >= 0 ? 0 : 2 }
        return dy > 0 ? 1 : -1
    }

    /// The quarter turn that sets a sideways card upright: true for clockwise, false for
    /// counter-clockwise, nil to leave it alone. Nearly all the letters must run the same way
    /// up or down the crop, over several lines. A name printed up the side of an upright card
    /// is not enough: when in doubt the photo stays as it was shot.
    static func sidewaysTurn(_ lines: [TextLine]) -> Bool? {
        var up = 0, down = 0, all = 0, upLines = 0, downLines = 0
        for line in lines {
            let letters = line.text.count
            all += letters
            if line.run == 1 {
                up += letters
                upLines += 1
            } else if line.run == -1 {
                down += letters
                downLines += 1
            }
        }
        guard all > 0, up != down else { return nil }
        let letters = max(up, down)
        let count = up > down ? upLines : downLines
        guard count >= sidewaysMinLines, Double(letters) >= Double(all) * sidewaysLetterShare else { return nil }
        // Text running up the crop is level after a clockwise turn (see `turned`).
        return up > down
    }

    /// Which way a slab's own label lines run (a grader's name, a cert-length number): 1 up the
    /// crop, -1 down it, 2 upside down. Nil when there are none, they are level, or they don't
    /// all run the same way: a horizontal card inside an upright slab is left alone.
    static func slabTurn(_ lines: [TextLine]) -> Int? {
        let label = lines.filter { line in
            line.text.range(of: #"\b(PSA|BGS|SGC|CGC|BECKETT)\b|\b\d{7,12}\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        }
        guard let way = label.first?.run, way != 0, label.allSatisfy({ $0.run == way }) else { return nil }
        return way
    }

    /// The crop turned so lines running `run` read level: a quarter turn, or two for upside down.
    static func leveled(_ image: CGImage, run: Int) -> CGImage? {
        switch run {
        case 1:
            return turned(image, clockwise: true, scale: 1)
        case -1:
            return turned(image, clockwise: false, scale: 1)
        case 2:
            guard let half = turned(image, clockwise: true, scale: 1) else { return nil }
            return turned(half, clockwise: true, scale: 1)
        default:
            return nil
        }
    }

    /// Short side over long side, in pixels, so a tilted card still reads right.
    static func aspect(of edge: VNRectangleObservation, width: Int, height: Int) -> Float {
        func point(_ p: CGPoint) -> CGPoint { CGPoint(x: p.x * CGFloat(width), y: p.y * CGFloat(height)) }
        func distance(_ a: CGPoint, _ b: CGPoint) -> CGFloat { hypot(a.x - b.x, a.y - b.y) }
        let top = distance(point(edge.topLeft), point(edge.topRight))
        let side = distance(point(edge.topLeft), point(edge.bottomLeft))
        let long = max(top, side)
        guard long > 0 else { return 1 }
        return Float(min(top, side) / long)
    }

    /// Flattens the card to a straight-on rectangle with Core Image.
    static func straighten(_ image: CGImage, to edge: VNRectangleObservation) -> CGImage? {
        straighten(image, to: CardCorners(edge))
    }

    static func straighten(_ image: CGImage, to edge: CardCorners) -> CGImage? {
        let input = CIImage(cgImage: image)
        let size = input.extent.size
        func scaled(_ p: CGPoint) -> CIVector { CIVector(x: p.x * size.width, y: p.y * size.height) }
        guard let filter = CIFilter(name: "CIPerspectiveCorrection") else { return nil }
        filter.setValue(input, forKey: kCIInputImageKey)
        filter.setValue(scaled(edge.topLeft), forKey: "inputTopLeft")
        filter.setValue(scaled(edge.topRight), forKey: "inputTopRight")
        filter.setValue(scaled(edge.bottomLeft), forKey: "inputBottomLeft")
        filter.setValue(scaled(edge.bottomRight), forKey: "inputBottomRight")
        guard let output = filter.outputImage else { return nil }
        return context.createCGImage(output, from: output.extent)
    }

    /// Text lines, top to bottom then left to right, each with its next best readings.
    /// Accurate mode, no language correction: player names, set words, card codes and
    /// serials are not dictionary words. Small print counts (minimumTextHeight).
    static func recognizeText(in image: CGImage) -> [TextLine] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        request.minimumTextHeight = minimumTextHeight
        if #available(iOS 16.0, *) {
            request.revision = VNRecognizeTextRequestRevision3
        }
        let handler = VNImageRequestHandler(cgImage: image, options: [:])
        do {
            try handler.perform([request])
        } catch {
            return []
        }
        func clean(_ text: String) -> String {
            String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(maxLineLength))
        }
        var lines: [TextLine] = []
        for observation in request.results ?? [] {
            let candidates = observation.topCandidates(3)
            guard let best = candidates.first else { continue }
            let text = clean(best.string)
            if text.isEmpty { continue }
            var alternates: [String] = []
            for candidate in candidates.dropFirst() {
                let other = clean(candidate.string)
                if !other.isEmpty, other != text, !alternates.contains(other) { alternates.append(other) }
            }
            let way = CardTextReader.run(of: observation, width: image.width, height: image.height)
            lines.append(TextLine(text: text, alternates: alternates, confidence: best.confidence, box: observation.boundingBox, source: "card", run: way))
        }
        return Array(ordered(lines).prefix(maxLines))
    }

    /// The photo the right way up, so Vision and the crop agree on corners.
    static func normalized(_ image: UIImage) -> UIImage? {
        if image.imageOrientation == .up { return image }
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    /// A JPEG data URL with the long side at most maxImageSide.
    static func jpegDataUrl(_ image: UIImage) -> String? {
        let long = max(image.size.width, image.size.height)
        var output = image
        if long > maxImageSide {
            let scale = maxImageSide / long
            let size = CGSize(width: floor(image.size.width * scale), height: floor(image.size.height * scale))
            let format = UIGraphicsImageRendererFormat.default()
            format.scale = 1
            output = UIGraphicsImageRenderer(size: size, format: format).image { _ in
                image.draw(in: CGRect(origin: .zero, size: size))
            }
        }
        guard let data = output.jpegData(compressionQuality: 0.8) else { return nil }
        return "data:image/jpeg;base64,\(data.base64EncodedString())"
    }

    /// A data URL or plain base64 from the web side.
    static func decode(_ input: String) -> UIImage? {
        let base64 = input.range(of: "base64,").map { String(input[$0.upperBound...]) } ?? input
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else { return nil }
        return UIImage(data: data)
    }

    /// The long side of the picture the camera shows while the card is read.
    static let previewSide: CGFloat = 1280

    /// What the camera screen shows right after the shutter: the whole photo, upright and small.
    /// Nothing is found in it and nothing is cut from it.
    static func stillPreview(of image: UIImage) -> CGImage? {
        let long = max(image.size.width, image.size.height)
        guard long > 0 else { return nil }
        let scale = min(1, previewSide / long)
        let size = CGSize(width: floor(image.size.width * scale), height: floor(image.size.height * scale))
        guard size.width >= 1, size.height >= 1 else { return nil }
        let format = UIGraphicsImageRendererFormat.default()
        format.scale = 1
        format.opaque = true
        // Drawing the photo turns it the right way up, like `normalized`.
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }.cgImage
    }
}

/// Four corners in a photo, each 0...1 with the origin bottom left (Vision's own).
struct CardCorners {
    var topLeft: CGPoint
    var topRight: CGPoint
    var bottomRight: CGPoint
    var bottomLeft: CGPoint

    var points: [CGPoint] { [topLeft, topRight, bottomRight, bottomLeft] }

    /// The upright box around the corners.
    var box: CGRect {
        let xs = points.map { $0.x }, ys = points.map { $0.y }
        let left = xs.min() ?? 0, bottom = ys.min() ?? 0
        return CGRect(x: left, y: bottom, width: (xs.max() ?? 0) - left, height: (ys.max() ?? 0) - bottom)
    }

    /// The point is inside the four corners: on the same side of every edge.
    func contains(_ p: CGPoint) -> Bool {
        let sides = points.indices.map { index -> CGFloat in
            let a = points[index], b = points[(index + 1) % 4]
            return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)
        }
        return sides.allSatisfy { $0 >= 0 } || sides.allSatisfy { $0 <= 0 }
    }
}

extension CardCorners {
    init(_ edge: VNRectangleObservation) {
        self.init(topLeft: edge.topLeft, topRight: edge.topRight, bottomRight: edge.bottomRight, bottomLeft: edge.bottomLeft)
    }
}

/// A slab's grading label, looked for in the whole photo, and where the slab around it is. It only
/// decides which part of the photo is read. The saved photo is never cut. Pure.
enum SlabLabel {
    /// A label past the card's end, seen from the card: 0...1 is inside it.
    struct Place {
        /// Past the far end of the card's long side (its top, on an upright card), or the near end.
        var far: Bool
        /// How far past that end the label's words reach, as a share of the card's long side.
        var reach: CGFloat
        /// The middle of each of the label's lines, in the photo.
        var middles: [CGPoint]
    }

    /// A real slab is about 3.2 x 5.4 in around a 2.5 x 3.5 in card, which sits low in it. The
    /// room past the card, as shares of the card: each side, the foot, and the head with the label.
    static let sideRoom: CGFloat = 0.15
    static let footRoom: CGFloat = 0.1
    static let headRoom: CGFloat = 0.46
    /// The head never reaches further than this, whatever is written past the label.
    static let maxHeadRoom: CGFloat = 0.6
    /// A label sits within one card of the card's end. Another slab lying above a raw card has its
    /// label further off than that.
    static let farthest: CGFloat = 1
    /// A label is about as wide as its card: its lines' middles sit this close to the card's column.
    static let columnSlack: CGFloat = 0.2

    static let graderPattern = #"\b(PSA|BGS|SGC|CGC)\b"#
    static let beckettPattern = #"\bBECKETT\b"#
    static let certPattern = #"\b\d{7,12}\b"#
    static let gradePattern = #"\b(GEM[\s-]*(MT|MINT)|PRISTINE|NM[\s-]*MT|EX[\s-]*MT|MINT\s*(9|10))\b"#

    /// These lines are a grading label's: two of a grader's name, a cert-length number and a
    /// grade. Right past a card's end, PSA, BGS, SGC or CGC is enough by itself. Beckett is a
    /// player's name too, so it always needs a second sign.
    static func reads(_ lines: [TextLine], besideCard: Bool) -> Bool {
        func has(_ pattern: String) -> Bool {
            lines.contains { $0.text.range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }
        }
        let grader = has(graderPattern)
        if besideCard, grader { return true }
        let signs = [grader || has(beckettPattern), has(certPattern), has(gradePattern)]
        return signs.filter { $0 }.count >= 2
    }

    /// The card stands on its short side in the photo, by pixels.
    static func isUpright(_ card: CardCorners, width: Int, height: Int) -> Bool {
        func distance(_ a: CGPoint, _ b: CGPoint) -> CGFloat { hypot((a.x - b.x) * CGFloat(width), (a.y - b.y) * CGFloat(height)) }
        return distance(card.topLeft, card.bottomLeft) >= distance(card.topLeft, card.topRight)
    }

    /// Where a point sits, seen from the card: x across it, y along its long side, each 0...1 inside it.
    static func seen(_ point: CGPoint, from card: CardCorners, upright: Bool) -> CGPoint? {
        let start = card.bottomLeft
        let acrossEnd = upright ? card.bottomRight : card.topLeft
        let alongEnd = upright ? card.topLeft : card.bottomRight
        let ax = acrossEnd.x - start.x, ay = acrossEnd.y - start.y
        let lx = alongEnd.x - start.x, ly = alongEnd.y - start.y
        let area = ax * ly - ay * lx
        guard abs(area) > 0.000001 else { return nil }
        let dx = point.x - start.x, dy = point.y - start.y
        return CGPoint(x: (dx * ly - dy * lx) / area, y: (ax * dy - ay * dx) / area)
    }

    /// The grading label past one end of the card's long side, or nil. Its words must run the way a
    /// label at that end does: level above an upright card, upside down below it. So the label of
    /// another slab lying below a raw card is never taken for that card's.
    static func near(_ card: CardCorners, lines: [TextLine], width: Int, height: Int) -> Place? {
        let upright = isUpright(card, width: width, height: height)
        for far in [true, false] {
            let run = upright ? (far ? 0 : 2) : (far ? -1 : 1)
            var label: [TextLine] = []
            var middles: [CGPoint] = []
            var reach: CGFloat = 0
            for line in lines where line.run == run {
                let middle = CGPoint(x: line.box.midX, y: line.box.midY)
                guard let spot = seen(middle, from: card, upright: upright) else { continue }
                let past = far ? spot.y - 1 : -spot.y
                guard past > 0, past <= farthest, spot.x >= -columnSlack, spot.x <= 1 + columnSlack else { continue }
                label.append(line)
                middles.append(middle)
                reach = max(reach, past)
            }
            if reads(label, besideCard: true) { return Place(far: far, reach: reach, middles: middles) }
        }
        return nil
    }

    /// Short side over long side in pixels, under the slab line.
    static func isSlab(_ edge: CardCorners, width: Int, height: Int) -> Bool {
        func distance(_ a: CGPoint, _ b: CGPoint) -> CGFloat { hypot((a.x - b.x) * CGFloat(width), (a.y - b.y) * CGFloat(height)) }
        let top = distance(edge.topLeft, edge.topRight)
        let side = distance(edge.topLeft, edge.bottomLeft)
        let long = max(top, side)
        return long > 0 && Float(min(top, side) / long) < CardTextReader.slabAspectBelow
    }

    /// The case's own edge: the closest slab-shaped rectangle that holds the card and the label's
    /// words, with the card about half of it. Nil when the plastic showed none.
    static func caseEdge(around card: CardCorners, label: Place, among found: [CardCorners], width: Int, height: Int) -> CardCorners? {
        func area(_ edge: CardCorners) -> CGFloat { edge.box.width * edge.box.height }
        let inner = card.box
        let core = inner.insetBy(dx: inner.width * CardTextReader.slabSlack, dy: inner.height * CardTextReader.slabSlack)
        let cases = found.filter { edge in
            guard area(edge) > 0, isSlab(edge, width: width, height: height), edge.box.contains(core) else { return false }
            let share = area(card) / area(edge)
            guard share >= CardTextReader.slabCardMinShare, share <= CardTextReader.slabCardMaxShare else { return false }
            return label.middles.allSatisfy { edge.contains($0) }
        }
        return cases.min { area($0) < area($1) }
    }

    /// A slab's size around the card, with the label at its head, kept inside the photo.
    static func slab(around card: CardCorners, label: Place, upright: Bool) -> CardCorners {
        let head = min(max(headRoom, label.reach + 0.04), maxHeadRoom)
        let start = card.bottomLeft
        let acrossEnd = upright ? card.bottomRight : card.topLeft
        let alongEnd = upright ? card.topLeft : card.bottomRight
        // The card's own lean carries on past its edges, up to the edge of the photo.
        func along(_ from: CGFloat, _ across: CGFloat, _ up: CGFloat, _ corner: CGFloat, _ x: CGFloat, _ y: CGFloat) -> CGFloat {
            let lean: CGFloat = corner - across - up + from
            let level: CGFloat = from + x * (across - from)
            let value: CGFloat = level + y * (up - from) + x * y * lean
            return min(max(value, 0), 1)
        }
        func at(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(
                x: along(start.x, acrossEnd.x, alongEnd.x, card.topRight.x, x, y),
                y: along(start.y, acrossEnd.y, alongEnd.y, card.topRight.y, x, y)
            )
        }
        let left = -sideRoom, right = 1 + sideRoom
        let low = label.far ? -footRoom : -head
        let high = label.far ? 1 + head : 1 + footRoom
        return upright
            ? CardCorners(topLeft: at(left, high), topRight: at(right, high), bottomRight: at(right, low), bottomLeft: at(left, low))
            : CardCorners(topLeft: at(right, low), topRight: at(right, high), bottomRight: at(left, high), bottomLeft: at(left, low))
    }
}

/// How sharp and how washed out one camera frame is, from its brightness plane. Used for the
/// camera's hint and to pick the frames whose text votes. Nothing is drawn and nothing leaves the phone.
enum FrameQuality {
    /// Under this Laplacian variance the frame is too soft to read small print.
    static let sharpEnough: Double = 60
    /// This share of blown-out pixels reads as glare.
    static let glareShare: Double = 0.06

    /// The Laplacian variance (higher is sharper) and the share of blown-out pixels, sampled
    /// on a coarse grid so it costs well under a millisecond. Nil when the frame has no brightness plane.
    static func score(_ buffer: CVPixelBuffer) -> (sharpness: Double, glare: Double)? {
        guard CVPixelBufferIsPlanar(buffer) else { return nil }
        CVPixelBufferLockBaseAddress(buffer, .readOnly)
        defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return nil }
        let width = CVPixelBufferGetWidthOfPlane(buffer, 0)
        let height = CVPixelBufferGetHeightOfPlane(buffer, 0)
        let rowBytes = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
        let step = max(2, min(width, height) / 160)
        guard width > step * 4, height > step * 4 else { return nil }
        let pixels = base.assumingMemoryBound(to: UInt8.self)
        var sum = 0.0, squares = 0.0, count = 0.0, bright = 0.0
        var y = step
        while y < height - step {
            var x = step
            while x < width - step {
                let center = Double(pixels[y * rowBytes + x])
                let around = Double(pixels[y * rowBytes + x - step]) + Double(pixels[y * rowBytes + x + step])
                    + Double(pixels[(y - step) * rowBytes + x]) + Double(pixels[(y + step) * rowBytes + x])
                let edge = 4 * center - around
                sum += edge
                squares += edge * edge
                count += 1
                if center >= 250 { bright += 1 }
                x += step
            }
            y += step
        }
        guard count > 0 else { return nil }
        let mean = sum / count
        return (squares / count - mean * mean, bright / count)
    }
}
