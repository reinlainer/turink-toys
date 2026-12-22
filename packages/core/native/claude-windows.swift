// Runs the Claude desktop app several times, each with a data folder of its
// own, and tells the running ones apart.
//
// A Claude started with --user-data-dir=<folder> keeps its sign-in, settings
// and session list there. Which folder a process uses is read from the
// arguments it was started with, because nothing else about the process says
// so. Two processes on one folder would write over each other, so the check
// for one that is already running happens here, right before starting.
//
// Usage: claude-windows list              print { app, processes: [{ pid, folder, isDefault, front }] }
//        claude-windows watch             print the same now and again on every change
//        claude-windows launch <target>   start Claude on the target unless it already runs
//        claude-windows show <target>     bring its window to the front
//        claude-windows quit <target>     ask it to quit and wait for it to end
//        claude-windows sign-in <target>  hand it the sign-in link given on standard input
//        claude-windows --version         print VERSION and exit
//
// <target> is "default", the Claude opened from the Dock, or the absolute path
// of a data folder. The other commands print { result, pid?, message? }.
// result is launched, running, shown, sent, allowed, denied, quit, waiting,
// invalid, missing or error. allowed means the person has only just let the app
// control Claude and nothing was sent yet. The sign-in link never appears in an argument or in what is
// printed.

import AppKit
import Carbon
import Darwin
import Foundation

let VERSION = "1.3.0"

let CLAUDE = "com.anthropic.claudefordesktop"
let FLAG = "--user-data-dir="

// How long a quitting Claude gets before it is reported as still open. It may
// be asking the person about work in progress.
let QUIT_TIMEOUT: TimeInterval = 10
// macOS asks once whether a closed window may be reopened; the person gets
// this long to answer.
let CONSENT_TIMEOUT: TimeInterval = 60
let SEND_TIMEOUT: TimeInterval = 15

struct Claude {
  let app: NSRunningApplication
  // nil when the arguments could not be read, so the folder is not known.
  let target: String?
}

func emit(_ object: [String: Any]) {
  guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys]),
    let text = String(data: data, encoding: .utf8)
  else { return }
  print(text)
  fflush(stdout)
}

func finish(_ result: String, pid: pid_t? = nil, message: String? = nil) -> Never {
  var out: [String: Any] = ["result": result]
  if let pid { out["pid"] = Int(pid) }
  if let message { out["message"] = message }
  emit(out)
  exit(0)
}

func fatal(_ message: String) -> Never {
  FileHandle.standardError.write(Data((message + "\n").utf8))
  exit(2)
}

func resolved(_ path: String) -> String {
  URL(fileURLWithPath: path, isDirectory: true).resolvingSymlinksInPath().standardizedFileURL.path
}

let DEFAULT_FOLDER = resolved(NSHomeDirectory() + "/Library/Application Support/Claude")

func normalize(_ folder: String) -> String {
  let path = resolved(folder)
  return path == DEFAULT_FOLDER ? "default" : path
}

// The arguments a process was started with, as the kernel keeps them. Reading
// them this way keeps an argument with spaces in one piece, which ps does not.
func arguments(of pid: pid_t) -> [String]? {
  var mib: [Int32] = [CTL_KERN, KERN_PROCARGS2, pid]
  var size = 0
  guard sysctl(&mib, 3, nil, &size, nil, 0) == 0, size > 4 else { return nil }
  var buffer = [UInt8](repeating: 0, count: size)
  guard sysctl(&mib, 3, &buffer, &size, nil, 0) == 0, size > 4 else { return nil }
  let count = Int(buffer.withUnsafeBytes { $0.loadUnaligned(as: Int32.self) })
  var i = 4
  while i < size, buffer[i] != 0 { i += 1 }  // the executable's path
  while i < size, buffer[i] == 0 { i += 1 }  // padding
  var out: [String] = []
  while out.count < count, i < size {
    var j = i
    while j < size, buffer[j] != 0 { j += 1 }
    out.append(String(decoding: buffer[i..<j], as: UTF8.self))
    i = j + 1
  }
  return out.count == count ? out : nil
}

func isAlive(_ pid: pid_t) -> Bool {
  kill(pid, 0) == 0 || errno == EPERM
}

func running() -> [Claude] {
  NSRunningApplication.runningApplications(withBundleIdentifier: CLAUDE)
    .filter { isAlive($0.processIdentifier) }
    .sorted { ($0.launchDate ?? .distantFuture) < ($1.launchDate ?? .distantFuture) }
    .map { app in
      guard let args = arguments(of: app.processIdentifier) else { return Claude(app: app, target: nil) }
      let folder = args.first { $0.hasPrefix(FLAG) }.map { String($0.dropFirst(FLAG.count)) } ?? ""
      return Claude(app: app, target: folder.isEmpty ? "default" : normalize(folder))
    }
}

// The first one started is the one that owns the windows.
func find(_ target: String) -> NSRunningApplication? {
  running().first { $0.target == target }?.app
}

func launch(_ target: String) {
  guard let url = NSWorkspace.shared.urlForApplication(withBundleIdentifier: CLAUDE) else {
    finish("missing", message: "The Claude app is not installed.")
  }
  var current = running()
  // A process that has only just started may not show its arguments yet.
  for _ in 0..<10 where current.contains(where: { $0.target == nil }) {
    usleep(200_000)
    current = running()
  }
  if let app = current.first(where: { $0.target == target })?.app { finish("running", pid: app.processIdentifier) }
  // Starting without knowing which folder is taken could put two on one.
  if current.contains(where: { $0.target == nil }) {
    finish("error", message: "A running Claude does not show which data folder it uses, so another one was not started.")
  }

  let options = NSWorkspace.OpenConfiguration()
  options.createsNewApplicationInstance = true
  options.activates = true
  if target != "default" { options.arguments = [FLAG + target] }
  NSWorkspace.shared.openApplication(at: url, configuration: options) { app, error in
    guard let app else { finish("error", message: error?.localizedDescription ?? "Claude did not start.") }
    // Something else may have started one on this folder in the same moment.
    // The later of the two, which is ours, gives way.
    let first = running().first { $0.target == target }?.app
    if let first, first.processIdentifier != app.processIdentifier {
      app.terminate()
      finish("running", pid: first.processIdentifier)
    }
    finish("launched", pid: app.processIdentifier)
  }
}

func hasVisibleWindow(_ pid: pid_t) -> Bool {
  let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] ?? []
  return list.contains { window in
    guard (window[kCGWindowOwnerPID as String] as? Int32) == pid, (window[kCGWindowLayer as String] as? Int) == 0,
      let bounds = window[kCGWindowBounds as String] as? [String: Any], let height = bounds["Height"] as? Double
    else { return false }
    return height > 100
  }
}

// Opening an application that already runs would reach whichever Claude macOS
// picks, so the one process is activated instead. When its window is closed or
// in the Dock, it is sent the signal a click on its Dock icon sends.
func show(_ target: String) {
  guard let app = find(target) else { finish("missing") }
  let pid = app.processIdentifier
  if app.isHidden { app.unhide() }
  app.activate(options: [.activateAllWindows])

  DispatchQueue.global().async {
    // A window on another desktop takes a moment to slide in.
    for _ in 0..<12 {
      if hasVisibleWindow(pid) { finish("shown", pid: pid) }
      usleep(100_000)
    }
    let event = NSAppleEventDescriptor(
      eventClass: AEEventClass(kCoreEventClass), eventID: AEEventID(kAEReopenApplication),
      targetDescriptor: NSAppleEventDescriptor(processIdentifier: pid),
      returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
    do {
      _ = try event.sendEvent(options: [.waitForReply], timeout: CONSENT_TIMEOUT)
      finish("shown", pid: pid)
    } catch {
      finish("denied", pid: pid, message: error.localizedDescription)
    }
  }
}

// The link of Claude's sign-in mail, https://claude.ai/magic-link#<a>:<b>, in the
// scheme the Claude app opens. A mail asked for in the app adds ?client=..., which
// only the website reads, so the query is left out. Anything else is refused, so
// nothing but a sign-in can be handed over this way.
func appLink(_ text: String) -> String? {
  let link = text.trimmingCharacters(in: .whitespacesAndNewlines)
  guard link.utf8.count <= 4096, let parts = URLComponents(string: link),
    parts.scheme == "https", parts.host == "claude.ai", parts.path == "/magic-link",
    parts.port == nil, parts.user == nil,
    let fragment = parts.percentEncodedFragment,
    case let pieces = fragment.split(separator: ":", omittingEmptySubsequences: false),
    pieces.count == 2, pieces.allSatisfy({ !$0.isEmpty })
  else { return nil }
  return "claude://claude.ai/magic-link#" + fragment
}

// Opening a claude:// address the usual way reaches whichever Claude macOS
// picks. Sending the event to one process is what chooses the account. macOS
// asks the person once whether this is allowed. Answering can take a while, in
// which that Claude may have been signed in by hand, so an answer ends the
// command and the caller decides again whether to send.
func signIn(_ target: String, _ link: String) {
  guard let app = find(target) else { finish("missing") }
  let pid = app.processIdentifier
  DispatchQueue.global().async {
    let address = NSAppleEventDescriptor(processIdentifier: pid)
    let ask = { AEDeterminePermissionToAutomateTarget(address.aeDesc, AEEventClass(kInternetEventClass), AEEventID(kAEGetURL), $0) }
    var permission = ask(false)
    if permission == OSStatus(errAEEventWouldRequireUserConsent) {
      permission = ask(true)
      if permission == noErr { finish("allowed", pid: pid) }
    }
    if permission == OSStatus(errAEEventNotPermitted) { finish("denied", pid: pid) }
    if permission == OSStatus(procNotFound) { finish("missing") }
    if permission != noErr { finish("error", pid: pid, message: "macOS did not allow the link to be sent (\(permission)).") }
    let event = NSAppleEventDescriptor(
      eventClass: AEEventClass(kInternetEventClass), eventID: AEEventID(kAEGetURL), targetDescriptor: address,
      returnID: AEReturnID(kAutoGenerateReturnID), transactionID: AETransactionID(kAnyTransactionID))
    event.setParam(NSAppleEventDescriptor(string: link), forKeyword: AEKeyword(keyDirectObject))
    do {
      _ = try event.sendEvent(options: [.waitForReply], timeout: SEND_TIMEOUT)
    } catch {
      finish((error as NSError).code == Int(errAEEventNotPermitted) ? "denied" : "error", pid: pid, message: "Claude did not answer (\((error as NSError).code)).")
    }
    finish("sent", pid: pid)
  }
}

func quit(_ target: String) {
  guard let app = find(target) else { finish("missing") }
  let pid = app.processIdentifier
  guard app.terminate() else { finish("error", pid: pid, message: "macOS did not pass on the request to quit.") }
  DispatchQueue.global().async {
    let end = Date().addingTimeInterval(QUIT_TIMEOUT)
    while Date() < end {
      if !isAlive(pid) { finish("quit", pid: pid) }
      usleep(150_000)
    }
    finish("waiting", pid: pid)
  }
}

func listing() -> [String: Any] {
  [
    "app": NSWorkspace.shared.urlForApplication(withBundleIdentifier: CLAUDE)?.path ?? NSNull(),
    "processes": running().map { claude -> [String: Any] in
      [
        "pid": Int(claude.app.processIdentifier),
        "isDefault": claude.target == "default",
        "folder": claude.target.flatMap { $0 == "default" ? nil : $0 } ?? NSNull(),
        "front": claude.app.isActive,
      ]
    },
  ]
}

// macOS says when an application starts, ends or comes to the front, so nothing
// is asked repeatedly. The list is looked at once more shortly after, because a
// process that has only just started does not show its arguments yet.
func watch() -> Never {
  var last: NSDictionary = [:]
  let look = {
    let now = listing()
    if last.isEqual(to: now) { return }
    last = now as NSDictionary
    emit(now)
  }
  let center = NSWorkspace.shared.notificationCenter
  for name in [NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification, NSWorkspace.didActivateApplicationNotification] {
    center.addObserver(forName: name, object: nil, queue: .main) { _ in
      look()
      DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: look)
    }
  }
  look()
  // Started by the app, the helper goes when the app goes, even if the app
  // never got the chance to stop it.
  let parent = getppid()
  let timer = Timer(timeInterval: 2, repeats: true) { _ in if getppid() != parent { exit(0) } }
  RunLoop.main.add(timer, forMode: .common)
  RunLoop.main.run()
  exit(0)
}

let args = Array(CommandLine.arguments.dropFirst())

switch args.first {
case "--version":
  print(VERSION)
  exit(0)

case "list":
  emit(listing())
  exit(0)

case "watch":
  watch()

case "launch", "show", "quit", "sign-in":
  guard args.count == 2, args[1] == "default" || args[1].hasPrefix("/") else {
    fatal("usage: claude-windows \(args[0]) default|<absolute path>")
  }
  let target = args[1] == "default" ? "default" : normalize(args[1])
  let command = args[0]
  var link = ""
  if command == "sign-in" {
    let typed = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
    guard let accepted = appLink(typed) else { finish("invalid") }
    link = accepted
  }
  // The system's answers arrive on the main run loop, so the work starts from
  // inside a running application, as in the default-app helper.
  DispatchQueue.main.async {
    switch command {
    case "launch": launch(target)
    case "show": show(target)
    case "sign-in": signIn(target, link)
    default: quit(target)
    }
  }
  NSApplication.shared.setActivationPolicy(.accessory)
  NSApplication.shared.run()

default:
  fatal("usage: claude-windows list | watch | launch <target> | show <target> | quit <target> | sign-in <target> | --version")
}
