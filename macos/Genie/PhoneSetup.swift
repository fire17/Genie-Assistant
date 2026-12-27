import SwiftUI
import Security

// A phone report is a hint about which providers to offer. It grants nothing,
// and two live sessions with the same provider need not be the same account.
struct PhoneSetup {
    let actions: [String]
    let fromLastReport: Bool
    let waiting: Bool
    let hasSIM: Bool

    init(devices: [DirectoryDevice], local: [DirectoryService], now: Date) {
        let phones = devices.filter { $0.kind == "android" && $0.browser != true }
        let live = phones.filter { $0.fresh(at:now) }.flatMap { $0.services ?? [] }
        let reports = live.isEmpty ? phones.flatMap { $0.services ?? [] } : live
        fromLastReport = live.isEmpty && !reports.isEmpty
        let available = Set(reports.filter { $0.state == "active" || $0.state == "syncing" }.map(\.id))
        actions = local.filter { available.contains($0.id) && $0.state == "action" }.map(\.id)
        waiting = reports.isEmpty && phones.contains { $0.lastSeen == 0 || $0.fresh(at:now) }
        hasSIM = live.contains { $0.id == "sms" && ["active","dependent"].contains($0.state) }
    }
}

struct LinkRetry {
    private(set) var failures = 0
    private var after = Date.distantPast
    mutating func suspend() { after = .distantFuture }
    mutating func due(paired: Bool, listening: Bool, now: Date) -> Bool {
        guard paired, !listening else { self = Self();return false }
        guard now >= after else { return false }
        after = now.addingTimeInterval(min(120,5 * pow(2,Double(failures))))
        failures = min(5,failures+1)
        return true
    }
}

// Only the installed, signed Mac CLI may answer this local readiness check.
// Don't inspect auth.json, open a login, start a turn or export the result.
enum MacCodex: Equatable {
    case unknown, unavailable, signedIn, checkLogin
    static func trusted(_ url: URL) -> Bool {
        var code: SecStaticCode?
        var rule: SecRequirement?
        let requirement = "anchor apple generic and identifier \"codex\" and certificate leaf[subject.OU] = \"2DC432GLL2\""
        guard SecRequirementCreateWithString(requirement as CFString,[],&rule)==errSecSuccess,
              let rule, SecStaticCodeCreateWithPath(url as CFURL,[],&code)==errSecSuccess,let code else {return false}
        return SecStaticCodeCheckValidity(code,[SecCSFlags(rawValue:kSecCSCheckAllArchitectures),.noNetworkAccess],rule)==errSecSuccess
    }
    static func probe() -> Self {
        let fm=FileManager.default
        let package="@openai/codex-darwin-arm64/vendor/aarch64-apple-darwin/bin/codex"
        let paths=[
            "/Applications/Codex.app/Contents/Resources/codex",
            "/opt/homebrew/bin/codex","/usr/local/bin/codex",
            "/opt/homebrew/lib/node_modules/"+package,
            "/usr/local/lib/node_modules/"+package,
            fm.homeDirectoryForCurrentUser.appendingPathComponent(".bun/install/global/node_modules/"+package).path
        ]
        guard let cli=paths.filter({fm.isExecutableFile(atPath:$0)})
                .map({URL(fileURLWithPath:$0).resolvingSymlinksInPath()}).first(where:trusted) else {return .unavailable}
        let job=Process()
        job.executableURL=cli
        job.arguments=["login","status"]
        job.environment=["HOME":fm.homeDirectoryForCurrentUser.path,"PATH":"/usr/bin:/bin"]
        job.currentDirectoryURL=URL(fileURLWithPath:"/")
        job.standardInput=FileHandle.nullDevice
        job.standardOutput=FileHandle.nullDevice
        job.standardError=FileHandle.nullDevice
        let done=DispatchSemaphore(value:0)
        job.terminationHandler={ _ in done.signal() }
        do {try job.run()} catch {return .unavailable}
        guard done.wait(timeout:.now()+5) == .success else {
            if job.isRunning {job.terminate()}
            return .unknown
        }
        guard job.terminationReason == .exit else {return .unknown}
        return job.terminationStatus == 0 ? .signedIn : .checkLogin
    }
}

extension Genie {
    func setup(at now: Date) -> PhoneSetup {
        PhoneSetup(devices:directoryApproved && device.paired == true ? linkedDevices:[], local:macServices, now:now)
    }
    func refreshCodex() async {
        guard !checkingCodex else {return}
        checkingCodex=true
        defer {checkingCodex=false}
        codexLogin=await Task.detached(priority:.utility){ MacCodex.probe() }.value
    }
    // Never wait for remote setup to present the inbox. Each connector owns
    // its own local session and guards stale responses with its own epoch.
    func resumeSavedServices() {
        if telegramStored && telegramPhase=="error" && !telegramBusy && panel != .telegram {
            Task {
                guard telegramStored, telegramPhase=="error", panel != .telegram else {return}
                // Preserve drafts and pending sends through a transport retry.
                let stamp=UUID()
                telegramEpoch=stamp
                telegramPhase="closing"
                _=await telegram.close()
                guard telegramEpoch==stamp,telegramStored else {return}
                telegramPhase="idle"
                await startTelegram()
            }
        }
        if mailStored && mailPhase=="error" && !mailBusy && panel != .gmail {
            mailPhase="idle"
            Task {await restoreMail()}
        } else if mailPhase=="ready" && Date().timeIntervalSince(lastMailSuccess)>240 {
            Task {await listMail()}
        }
        if !linked && phase=="error" {Task{await poll()}}
    }
    func openLocalProvider(_ id:String) {
        switch id {
        case "telegram":panel = .telegram
        case "gmail":panel = .gmail
        case "whatsapp":if !linked && phase != "pairing" {linkWhatsApp()}
        default:break
        }
    }
}

struct FinishOnMac: View {
    @ObservedObject var g: Genie
    let plan: PhoneSetup

    private func detail(_ id:String) -> String {
        switch id {
        case "whatsapp":return g.l("Scan in WhatsApp · Linked devices","סריקה ב־WhatsApp דרך מכשירים מקושרים")
        case "telegram":return g.telegramStored ? g.l("Reconnect your saved session","חיבור מחדש של החשבון השמור") :
            g.l("Link in Telegram · Devices","קישור בטלגרם דרך מכשירים")
        default:return g.mailStored ? g.l("Reconnect your saved inbox","חיבור התיבה השמורה מחדש") :
            g.l("Google client file · Read only","קובץ לקוח של Google · קריאה בלבד")
        }
    }
    var body: some View {
        VStack(alignment:.leading,spacing:10) {
            Label(g.l("Finish on this Mac","השלמת החיבור במק"),systemImage:"laptopcomputer.and.iphone")
                .font(.headline).foregroundStyle(Color(red:0.53,green:0.97,blue:0.91))
            Text(plan.fromLastReport ?
                g.l("Based on the phone’s last report. Sign in once to use these accounts independently.",
                    "לפי הדיווח האחרון של הטלפון. כניסה חד־פעמית תאפשר עבודה עצמאית במק.") :
                g.l("Approve this Mac once per service to stay connected when your phone is off.",
                    "אישור חד־פעמי בכל שירות יאפשר למק להישאר מחובר גם כשהטלפון כבוי."))
                .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
            ForEach(plan.actions,id:\.self) {id in
                Button {g.openLocalProvider(id)} label:{
                    HStack(spacing:10) {
                        Image(systemName:Sources.icon(id)).frame(width:28)
                        VStack(alignment:.leading,spacing:2) {
                            Text(Sources.name(id)).fontWeight(.semibold)
                            Text(detail(id)).foregroundStyle(.secondary).font(.callout).fixedSize(horizontal:false,vertical:true)
                        }
                        Spacer()
                        Image(systemName:"chevron.forward").font(.caption)
                    }.padding(.vertical,5).contentShape(Rectangle())
                }.buttonStyle(.plain)
            }
        }.padding(14).background(.white.opacity(0.075),in:RoundedRectangle(cornerRadius:16))
    }
}
