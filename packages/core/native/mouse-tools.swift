// Changes what a mouse does before the applications see it. Two tools share it,
// each on only when asked for:
//
//   --reverse  turns the wheel the other way. macOS applies "natural scrolling"
//              to the trackpad and to every mouse at once, so this negates the
//              scroll events that arrive in notches (a wheel) and passes the
//              continuous ones (trackpad, Magic Mouse) through untouched.
//   --capture  starts an area screenshot when the wheel button is held down,
//              and leaves a short press of it as the click it always was.
//
// It runs as a per-user launch agent that the mouse tasks install and remove;
// while the agent exists, it keeps running.
//
// Rewriting other applications' events needs the permission macOS lists
// under System & App Protection Override (Accessibility before 27.3). Both
// tools live in one helper so that it is granted once. The permission is tied
// to the signature, which is new with every build signed ad hoc, so the helper
// lives outside the application bundle and is replaced only when VERSION changes.
//
// Usage: mouse-tools [--reverse] [--capture] --state <file>
//                               run, reporting state to <file>
//        mouse-tools --version  print VERSION and exit

import ApplicationServices
import Foundation

let VERSION = "1"

// MARK: Reversal

let integerFields: [CGEventField] = [
  .scrollWheelEventDeltaAxis1, .scrollWheelEventDeltaAxis2,
  .scrollWheelEventPointDeltaAxis1, .scrollWheelEventPointDeltaAxis2,
]
let doubleFields: [CGEventField] = [
  .scrollWheelEventFixedPtDeltaAxis1, .scrollWheelEventFixedPtDeltaAxis2,
]

// Every value is read before any is written, because setting one delta field
// may update the others and negating those again would undo the flip.
func reverse(_ event: CGEvent) {
  let ints = integerFields.map { event.getIntegerValueField($0) }
  let doubles = doubleFields.map { event.getDoubleValueField($0) }
  for (field, value) in zip(integerFields, ints) { event.setIntegerValueField(field, value: -value) }
  for (field, value) in zip(doubleFields, doubles) { event.setDoubleValueField(field, value: -value) }
}

// MARK: Gesture
//
// A press is held back until it is known what it is. Let go in time, or moved
// while down, it is passed on as it came; held still for long enough, it
// becomes the screenshot and the applications never see it.

// What to do with one event of the wheel button.
enum Verdict: Equatable {
  case pass  // hand it on
  case hold  // keep it back
  case replayThenPass  // hand on the press kept back, then this one
}

// Decides between a click, a drag and a long press. It knows nothing of the
// event system, so the same steps can be run without a mouse.
struct Gesture {
  // Long enough not to catch a slow click, short enough not to feel stuck.
  static let holdSeconds = 0.4
  // A hand resting on the wheel shifts the pointer a little.
  static let slack: CGFloat = 4

  private enum State { case idle, pending, passing, captured }
  private var state = State.idle
  private var start = CGPoint.zero

  var isPending: Bool { state == .pending }

  // A press with a modifier key means something to the application in front,
  // so it is never held back.
  mutating func down(at point: CGPoint, modified: Bool) -> Verdict {
    if modified {
      state = .passing
      return .pass
    }
    state = .pending
    start = point
    return .hold
  }

  mutating func dragged(to point: CGPoint) -> Verdict {
    switch state {
    case .pending:
      if hypot(point.x - start.x, point.y - start.y) <= Gesture.slack { return .hold }
      state = .passing
      return .replayThenPass
    case .captured: return .hold
    case .idle, .passing: return .pass
    }
  }

  mutating func up() -> Verdict {
    defer { state = .idle }
    switch state {
    case .pending: return .replayThenPass
    case .captured: return .hold
    case .idle, .passing: return .pass
    }
  }

  // The hold time has passed. True when the press is still waiting, which
  // makes it a long press.
  mutating func held() -> Bool {
    guard state == .pending else { return false }
    state = .captured
    return true
  }

  mutating func reset() { state = .idle }
}

// MARK: Shortcut

// The screenshot is macOS's own: the helper presses its shortcut. That needs no
// permission beyond that one, while taking the picture itself would also
// need Screen Recording, and it follows whatever keys the person has set.

// The keys that copy a selected area to the clipboard, or nil when that
// shortcut is turned off in System Settings. macOS stores an entry only once
// it has been changed; until then it is Control-Shift-Command-4.
func captureShortcut() -> (key: CGKeyCode, flags: CGEventFlags)? {
  let domain = "com.apple.symbolichotkeys" as CFString
  CFPreferencesAppSynchronize(domain)
  let standard: (CGKeyCode, CGEventFlags) = (21, [.maskControl, .maskShift, .maskCommand])
  guard let all = CFPreferencesCopyAppValue("AppleSymbolicHotKeys" as CFString, domain) as? [String: Any],
    let entry = all["31"] as? [String: Any]
  else { return standard }
  if (entry["enabled"] as? NSNumber)?.boolValue == false { return nil }
  guard let value = entry["value"] as? [String: Any],
    let numbers = value["parameters"] as? [NSNumber], numbers.count == 3
  else { return standard }
  return (CGKeyCode(numbers[1].uint16Value), CGEventFlags(rawValue: numbers[2].uint64Value))
}

func startCapture() {
  guard let shortcut = captureShortcut() else { return }
  let source = CGEventSource(stateID: .hidSystemState)
  for down in [true, false] {
    guard let event = CGEvent(keyboardEventSource: source, virtualKey: shortcut.key, keyDown: down) else { continue }
    event.flags = shortcut.flags
    event.post(tap: .cghidEventTap)
  }
}

// MARK: Event tap

let args = CommandLine.arguments
if args.contains("--version") {
  print(VERSION)
  exit(0)
}

let statePath: String? = {
  guard let i = args.firstIndex(of: "--state"), i + 1 < args.count else { return nil }
  return args[i + 1]
}()

let reversing = args.contains("--reverse")
let capturing = args.contains("--capture")

let WHEEL_BUTTON: Int64 = 2
let modifiers: CGEventFlags = [.maskCommand, .maskShift, .maskControl, .maskAlternate]

var tap: CFMachPort?
var trusted = false
var shortcutOn = true
var gesture = Gesture()
var press: CGEvent?
var holdTimer: Timer?

// The core reads this file to tell "waiting for permission" from "working",
// which it cannot learn from launchd alone.
func writeState() {
  guard let statePath else { return }
  let state: [String: Any] = [
    "version": VERSION,
    "pid": Int(getpid()),
    "trusted": trusted,
    "active": tap != nil,
    "shortcut": shortcutOn,
    "updatedAt": ISO8601DateFormatter().string(from: Date()),
  ]
  guard let data = try? JSONSerialization.data(withJSONObject: state, options: [.sortedKeys]) else { return }
  try? data.write(to: URL(fileURLWithPath: statePath), options: .atomic)
}

func shortcutAvailable() -> Bool { !capturing || captureShortcut() != nil }

func forgetPress() {
  holdTimer?.invalidate()
  holdTimer = nil
  press = nil
}

// Handles one event of the wheel button. Nil keeps it from the applications.
func wheelButton(_ type: CGEventType, _ event: CGEvent, _ proxy: CGEventTapProxy) -> CGEvent? {
  let verdict: Verdict
  switch type {
  case .otherMouseDown:
    forgetPress()
    verdict = gesture.down(at: event.location, modified: !event.flags.intersection(modifiers).isEmpty)
    if verdict == .hold {
      press = event.copy()
      let timer = Timer(timeInterval: Gesture.holdSeconds, repeats: false) { _ in
        guard gesture.held() else { return }
        forgetPress()
        startCapture()
      }
      holdTimer = timer
      RunLoop.main.add(timer, forMode: .common)
    }
  case .otherMouseDragged:
    verdict = gesture.dragged(to: event.location)
  case .otherMouseUp:
    verdict = gesture.up()
  default:
    return event
  }

  switch verdict {
  case .pass:
    return event
  case .hold:
    return nil
  case .replayThenPass:
    // Posted from this point in the stream, the press reaches the application
    // ahead of this event and does not come back through this tap.
    press?.tapPostEvent(proxy)
    forgetPress()
    return event
  }
}

let callback: CGEventTapCallBack = { proxy, type, event, _ in
  switch type {
  case .tapDisabledByTimeout, .tapDisabledByUserInput:
    // macOS disables a tap that answers too slowly; turning it back on is the
    // documented recovery. A release may have been missed meanwhile.
    gesture.reset()
    forgetPress()
    if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
  case .scrollWheel:
    if event.getIntegerValueField(.scrollWheelEventIsContinuous) == 0 { reverse(event) }
  case .otherMouseDown, .otherMouseDragged, .otherMouseUp:
    if event.getIntegerValueField(.mouseEventButtonNumber) == WHEEL_BUTTON {
      return wheelButton(type, event, proxy).map { Unmanaged.passUnretained($0) }
    }
  default:
    break
  }
  return Unmanaged.passUnretained(event)
}

func startTap() -> Bool {
  // Only what the tools in use need, so a tool that is off costs nothing.
  var types: [CGEventType] = []
  if reversing { types.append(.scrollWheel) }
  if capturing { types += [.otherMouseDown, .otherMouseDragged, .otherMouseUp] }
  let mask = types.reduce(CGEventMask(0)) { $0 | CGEventMask(1 << $1.rawValue) }
  guard let created = CGEvent.tapCreate(
    tap: .cgSessionEventTap, place: .headInsertEventTap, options: .defaultTap,
    eventsOfInterest: mask, callback: callback, userInfo: nil
  ) else { return false }
  tap = created
  let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, created, 0)
  CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
  CGEvent.tapEnable(tap: created, enable: true)
  return true
}

// Asking with the prompt option makes macOS point the person to the setting. It
// also puts this helper in the list, except since macOS 27.3, where the person
// adds it.
let prompt = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
trusted = AXIsProcessTrustedWithOptions(prompt)
shortcutOn = shortcutAvailable()
if trusted && !startTap() { FileHandle.standardError.write("event tap could not be created\n".data(using: .utf8)!) }
writeState()

// Permission can be granted while the helper waits, and revoked while it runs.
// The screenshot shortcut can be turned off or on at any time as well.
Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in
  let now = AXIsProcessTrusted()
  let shortcut = shortcutAvailable()
  var changed = now != trusted || shortcut != shortcutOn
  trusted = now
  shortcutOn = shortcut
  if trusted && tap == nil {
    changed = startTap() || changed
  }
  if changed { writeState() }
}

RunLoop.main.run()
