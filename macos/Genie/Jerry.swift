import SwiftUI
import Security

// The local Jerry installer builds an ad-hoc signed app. Its signature verifies
// integrity, not publisher identity. Do not search Launch Services by name or ID.
enum JerryInstall: Equatable {
    case missing, invalid, available(URL)

    static func inspect(home: URL = FileManager.default.homeDirectoryForCurrentUser) -> Self {
        let fm = FileManager.default
        let apps = home.appendingPathComponent("Applications", isDirectory: true)
        let app = apps.appendingPathComponent("Jerry.app", isDirectory: true)
        let contents = app.appendingPathComponent("Contents", isDirectory: true)
        let bin = contents.appendingPathComponent("MacOS", isDirectory: true)
        let entry = bin.appendingPathComponent("Jerry")
        let plist = contents.appendingPathComponent("Info.plist")
        func owned(_ url: URL, type: FileAttributeType) -> Bool {
            guard let attrs = try? fm.attributesOfItem(atPath: url.path),
                  attrs[.type] as? FileAttributeType == type,
                  (attrs[.ownerAccountID] as? NSNumber)?.uint32Value == getuid(),
                  let mode = (attrs[.posixPermissions] as? NSNumber)?.intValue,
                  mode & 0o6022 == 0 else { return false }
            return true
        }
        guard fm.fileExists(atPath: app.path) else { return .missing }
        guard [apps, app, contents, bin].allSatisfy({ owned($0, type: .typeDirectory) }),
              owned(entry, type: .typeRegular), fm.isExecutableFile(atPath: entry.path),
              owned(plist, type: .typeRegular),
              let data = try? Data(contentsOf: plist, options: .mappedIfSafe), data.count <= 65_536,
              let info = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
              info["CFBundleIdentifier"] as? String == "local.companion.Jerry",
              info["CFBundleExecutable"] as? String == "Jerry",
              info["CFBundlePackageType"] as? String == "APPL" else { return .invalid }

        var code: SecStaticCode?
        var rule: SecRequirement?
        let requirement = #"identifier "local.companion.Jerry""#
        let flags = SecCSFlags(rawValue: kSecCSCheckAllArchitectures | kSecCSStrictValidate | kSecCSCheckNestedCode)
        guard SecRequirementCreateWithString(requirement as CFString, [], &rule) == errSecSuccess, let rule,
              SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, [flags, .noNetworkAccess], rule) == errSecSuccess else { return .invalid }
        return .available(app)
    }
}

struct JerryButton: View {
    @ObservedObject var g: Genie
    @State private var busy = false
    @State private var issue: Issue?
    private enum Issue: String, Identifiable {
        case missing, invalid, failed
        var id: String { rawValue }
    }

    var body: some View {
        Button(action: open) {
            Text("🐱").font(.system(size: 21)).frame(width: 30, height: 30).contentShape(Circle())
        }
        .buttonStyle(.plain).disabled(busy)
        .help(g.l("Open Jerry for Mac", "פתיחת ג׳רי במק"))
        .accessibilityLabel(g.l("Open Jerry for Mac", "פתיחת ג׳רי במק"))
        .alert(item: $issue) { issue in
            let text: String
            switch issue {
            case .missing:
                text = g.l("Jerry is a separate Mac app. Install Jerry.app in your home Applications folder, then try again.",
                           "ג׳רי הוא יישום נפרד למק. התקינו את Jerry.app בתיקיית היישומים של המשתמש ונסו שוב.")
            case .invalid:
                text = g.l("Genie could not verify your local copy of Jerry. Reinstall it from a trusted source.",
                           "לא ניתן לאמת את העותק המקומי של ג׳רי. התקינו אותו מחדש ממקור מהימן.")
            case .failed:
                text = g.l("macOS could not open Jerry. Check the app in Finder and try again.",
                           "המק לא הצליח לפתוח את ג׳רי. בדקו את היישום ב־Finder ונסו שוב.")
            }
            return Alert(title: Text("Jerry"), message: Text(text))
        }
    }

    private func open() {
        guard !busy else { return }
        busy = true
        Task { @MainActor in
            defer { busy = false }
            switch await Task.detached(priority: .userInitiated, operation: { JerryInstall.inspect() }).value {
            case .missing: issue = .missing
            case .invalid: issue = .invalid
            case .available(let url):
                let config = NSWorkspace.OpenConfiguration()
                config.allowsRunningApplicationSubstitution = false
                config.addsToRecentItems = false
                let opened = await withCheckedContinuation { continuation in
                    NSWorkspace.shared.openApplication(at: url, configuration: config) { app, error in
                        continuation.resume(returning: app != nil && error == nil)
                    }
                }
                if !opened { issue = .failed }
            }
        }
    }
}
