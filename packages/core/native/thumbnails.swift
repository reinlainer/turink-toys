// Draws the thumbnails Finder shows, for every format Quick Look understands.
//
// The command line tool macOS has for this, qlmanage, never returns from a file
// it cannot read and puts an icon in the Dock while it waits. The system API
// used here answers such a file with an error.
//
// It also draws photos at the size of a window. A camera photo has many times
// the pixels a screen can show, and a page that decodes all of them stops while
// it does.
//
// Usage: thumbnails <size> (<out> <file>)...
//            draw each file as a PNG at its out path, no side longer than size
//        thumbnails --photo <size> (<out> <file>)...
//            draw each photo as a JPEG, which leaves out photos with
//            transparency
//        thumbnails --version
//            print VERSION and exit
//
// Prints a line per file as it is done, in whatever order that is, n counting
// the files from 0: "drawn <n>", followed by the photo's own width and height
// with --photo, or "failed <n>". Ends once every file has its line, or when the
// application that started it is gone.

import CoreGraphics
import Foundation
import ImageIO
import QuickLookThumbnailing

let VERSION = "1.0.0"

// Long enough for a large file on a slow or remote disk.
let TIMEOUT: TimeInterval = 45

var args = Array(CommandLine.arguments.dropFirst())

if args == ["--version"] {
  print(VERSION)
  exit(0)
}
let photos = args.first == "--photo"
if photos { args.removeFirst() }
guard args.count >= 3, args.count % 2 == 1, let size = Int(args[0]), size > 0 else {
  FileHandle.standardError.write(Data("Usage: thumbnails [--photo] <size> (<out> <file>)...\n".utf8))
  exit(2)
}

// Written beside its place and moved there, so a reader never finds half of it.
func write(_ image: CGImage, to out: String, as type: String) -> Bool {
  let part = "\(out).\(getpid()).part"
  let url = URL(fileURLWithPath: part) as CFURL
  guard let file = CGImageDestinationCreateWithURL(url, type as CFString, 1, nil) else { return false }
  CGImageDestinationAddImage(file, image, [kCGImageDestinationLossyCompressionQuality: 0.92] as CFDictionary)
  guard CGImageDestinationFinalize(file), rename(part, out) == 0 else {
    unlink(part)
    return false
  }
  return true
}

let count = (args.count - 1) / 2
var waiting = Set(0..<count)

// Every line is printed on the main queue, which also decides what is left.
func finish(_ n: Int, _ drawn: Bool, _ size: CGSize? = nil) {
  guard waiting.remove(n) != nil else { return }
  let own = size.map { " \(Int($0.width)) \(Int($0.height))" } ?? ""
  print(drawn ? "drawn \(n)\(own)" : "failed \(n)")
  fflush(stdout)
  if waiting.isEmpty { exit(0) }
}

// Answers with the photo's own size, the way up it is shown.
func drawPhoto(_ file: String, to out: String) -> CGSize? {
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: size,
  ]
  guard let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: file) as CFURL, nil),
    let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
    let width = facts[kCGImagePropertyPixelWidth] as? Int,
    let height = facts[kCGImagePropertyPixelHeight] as? Int,
    facts[kCGImagePropertyHasAlpha] as? Bool != true,
    let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
    write(image, to: out, as: "public.jpeg")
  else { return nil }
  // Orientations 5 to 8 lie on their side in the file.
  let turned = (facts[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
  return turned ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
}

for n in 0..<count {
  let out = args[1 + n * 2]
  if photos {
    DispatchQueue.global(qos: .userInitiated).async {
      let own = drawPhoto(args[2 + n * 2], to: out)
      DispatchQueue.main.async { finish(n, own != nil, own) }
    }
    continue
  }
  let request = QLThumbnailGenerator.Request(
    fileAt: URL(fileURLWithPath: args[2 + n * 2]),
    size: CGSize(width: size, height: size),
    scale: 1,
    representationTypes: .thumbnail
  )
  QLThumbnailGenerator.shared.generateBestRepresentation(for: request) { result, _ in
    let drawn = result.map { write($0.cgImage, to: out, as: "public.png") } ?? false
    DispatchQueue.main.async { finish(n, drawn) }
  }
}

DispatchQueue.main.asyncAfter(deadline: .now() + TIMEOUT) {
  for n in waiting.sorted() { finish(n, false) }
}

let parent = getppid()
let watch = DispatchSource.makeTimerSource(queue: .main)
watch.schedule(deadline: .now() + 1, repeating: 1)
watch.setEventHandler { if getppid() != parent { exit(1) } }
watch.resume()

dispatchMain()
