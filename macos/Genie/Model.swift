import SwiftUI
import AppKit

enum LinkRestore { case idle, opening, locked }
enum Panel { case start, devices, account, recovery, gmail, telegram, scanPhone, scanWA }
enum Tab { case chats, saved, archive }
struct OpenImage: Identifiable {
    let id = UUID()
    let data: Data
    var fromPhone = false
}
struct FilePick: Identifiable { let id = UUID(); let data: Data }
enum Filter: CaseIterable { case all, unread, favorites, groups }

@MainActor final class Genie: ObservableObject {
    @Published var hebrew = UserDefaults.standard.object(forKey:"he") as? Bool ?? (Locale.preferredLanguages.first?.hasPrefix("he") == true) {
        didSet { UserDefaults.standard.set(hebrew,forKey:"he") }
    }
    func l(_ en:String,_ he:String) -> String { hebrew ? he : en }
    @Published var panel: Panel? = .start
    @Published var tab: Tab = .chats
    @Published var filter = Filter.all {
        didSet { if filter != oldValue, history.resumeRoom != nil {history.resumeRoom=nil} }
    }
    @Published var query = "" {
        didSet { if query != oldValue, history.resumeRoom != nil {history.resumeRoom=nil} }
    }
    @Published var error = ""
    @Published var rows = [Chat]() {didSet { indexLocalThreads() }}
    @Published var hasRows = false
    @Published var together=true
    @Published var otherLoaded:String?
    @Published var otherPosts=[Post]()
    @Published var otherFailed=false
    var otherJob=UUID()
    @Published var recent = [Post]()
    @Published var hasHistory = false
    var selectionID=UUID()
    @Published var macTail=MacTextTail()
    @Published var selected: Chat? {
        didSet {if oldValue?.id != selected?.id {selectionID=UUID();macTail=MacTextTail()}}
    }
    @Published var draft = ""
    @Published var loading = false
    @Published var sending = false
    @Published var picked: FilePick?
    @Published var preview: OpenImage?
    private let arrival = PhotoPanel()
    @Published var showArrival = UserDefaults.standard.bool(forKey:"photoPanel") {
        didSet {
            UserDefaults.standard.set(showArrival,forKey:"photoPanel")
            if !showArrival { arrival.dismiss() }
        }
    }
    @Published var incoming: OpenImage? {
        didSet { if incoming == nil { arrival.dismiss() } }
    }
    @Published var phase = "idle"
    var whatsappOwner:String? {didSet {if oldValue != whatsappOwner {selectionID=UUID();macTail=MacTextTail();indexLocalThreads();indexPhoneDecisions()}}}
    @Published var linked = false
    @Published var selfCheck: SelfCheck = .idle
    var stateRetry = StateReadRetry()
    var stateConfirmed = false
    var canTransmit: Bool {
        guard canSend else {return false}
        if tab == .saved {return journalReady}
        guard let row=selected else {return false}
        if row.provider == "telegram" {return telegramPhase=="ready"}
        return row.provider == nil && linked && phase=="online"
    }
    private var pendingDraftClear: UUID?
    @Published var qr: Data?
    @Published var byNumber = false
    @Published var requestingCode = false
    @Published var numberFailed = false
    @Published var waCode: String?
    private func clearCode() {
        byNumber=false
        requestingCode=false
        numberFailed=false
        waCode=nil
    }
    func selectPhoneNumber() {
        guard !linked && panel == .scanWA else {return}
        attempt = UUID()
        clearCode()
        byNumber=true
        qr=nil
        let stamp = attempt
        Task {
            guard attempt == stamp else {return}
            _ = await wa.ask(Command("cancel"))
        }
    }
    let portraits=ContactPortraits()
    var mediaHeartbeat=Date.distantPast
    @Published var device = Reply() {
        didSet {
            portraits.heartbeat(device)
            if device.photoReady==true {mediaHeartbeat=Date()}
            if oldValue.genieProfile?.id != device.genieProfile?.id || oldValue.genieProfile?.revision != device.genieProfile?.revision {
                indexPhoneDecisions()
            }
        }
    }
    var phoneDecisions = [String:String]()
    @Published var restartingPair=UserDefaults.standard.bool(forKey:"mac-restarting-phone") {
        didSet {if oldValue != restartingPair {UserDefaults.standard.set(restartingPair,forKey:"mac-restarting-phone")}}
    }
    @Published var linkRestore = LinkRestore.idle
    @Published var phoneInbox = PhoneInbox() {didSet {indexLocalThreads()}}
    var localThreads = [String:Chat]()
    @Published var inboxFailure = false
    @Published var importTiming=ImportTiming()
    var transferTrace=TransferTrace()
    @Published var history = ChatHistory()
    @Published var earlier = EarlierTexts()
    @Published var matchedThread:Chat?
    var lookupJob=UUID()
    let inboxStore = PhoneInboxStore()
    var inboxGrant: String?, inboxRev: String?
    var inboxChecked = false
    @Published var feedback = ""
    @Published var unsent: [String:Post] = [:]
    @Published var opening: String?
    @Published var local = LocalJournal()
    @Published var lastSent = 0
    let mail=Worker(mail:true)
    var mailEpoch=UUID()
    @Published var mailPhase="idle"
    @Published var mailStored=false
    @Published var mailRows:[Chat]=[]
    @Published var moreMail=false
    @Published var mailBusy=false
    var lastMail=Date.distantPast
    @Published var lastMailSuccess=Date.distantPast
    lazy var directoryID = DirectoryHost.localID()
    // Existing photo-only links did not grant permission to publish services.
    @Published var directoryApproved = UserDefaults.standard.bool(forKey:"directory-consent-v1") {
        didSet {UserDefaults.standard.set(directoryApproved,forKey:"directory-consent-v1")}
    }
    @Published var codexLogin = MacCodex.unknown
    @Published var checkingCodex = false
    private var linkRetry = LinkRetry()
    private var previousMembers: Set<String>?
    let telegram=TelegramRuntime()
    @Published var telegramPhase="idle"
    @Published var telegramStored=false
    @Published var telegramQR:Data?
    @Published var telegramRows:[Chat]=[]
    @Published var moreTelegram=false
    var telegramListing=false,telegramBusy=false
    var telegramRevision:Int?
    var telegramDrafts:[String:String]=[:]
    var telegramEpoch=UUID()
    @Published var accountBusy = false
    @Published var profileLocked = false
    @Published var source = "main"
    let wa = Worker(), phone = Worker(phone:true)
    private var version = "", attempt = UUID()
    lazy var remote = AccountNetwork(phone)
    @Published var scanInternet=false
    @Published var invitation = PhoneInvitation()
    @Published var replyBox = PhoneReplyBox()
    var acceptsNewProfile:Bool {
        !profileLocked && !accountBusy && device.genieProfile==nil &&
        !FileManager.default.fileExists(atPath:LocalJournal.folder.appendingPathComponent("account.v1").path)
    }
    @Published var preparingLink=false
    var phoneChange = UUID()
    private var waiting = false, deviceBusy = false
    private var journalReady = false
    var queued: [String: Post] = [:]
    private var readJob = UUID()
    var messageJob = UUID()
    private var draftJob: Task<Void,Never>?
    var lastDraftText = ""
    var title: String { tab == .saved ? l("Saved on this Mac","שמורים במק") : selected?.name ?? "" }
    var activeSources:[String] {
        ["main"] + channelOrder.filter(hasInbox)
    }
    var hasPhoneInbox:Bool { !phoneInbox.rows.isEmpty || (device.archiveCount ?? 0)>0 }
    var channelOrder:[String] {
        var seen = Set<String>()
        return ((device.genieProfile?.order ?? [])+Sources.ids).filter{Sources.ids.contains($0) && seen.insert($0).inserted}
    }
    func hasInbox(_ id:String)->Bool {
        switch id {
        case "whatsapp":return linked || hasPhoneInbox || (device.hasPhone && device.snapshotGrant != nil && device.resetPending != true)
        case "telegram":return telegramPhase=="ready"
        case "gmail":return mailPhase=="ready"
        default:return false
        }
    }
    var channelStrip:[String] {
        let reported=Set(linkedDevices.flatMap{ ($0.services ?? []).map(\.id) })
        let order=channelOrder
        return order.filter { hasInbox($0) || reported.contains($0) } +
            order.filter{ !hasInbox($0) && !reported.contains($0) && ["whatsapp","telegram","gmail"].contains($0) }
    }
    var currentChannel:String {source=="phone" ? "whatsapp":source}
    func selectChannel(_ id:String) {
        guard id=="main" || hasInbox(id) else {
            if id=="whatsapp" && device.hasPhone {panel = .devices}
            else if macServices.contains(where:{$0.id==id}) {openLocalProvider(id)}
            else {panel = .devices}
            return
        }
        guard id != source || tab == .saved else {return}
        setTab(tab == .saved ? .chats:tab)
        source=id
    }
    func allowedOnMain(_ sourceID:String)->Bool {
        device.genieProfile?.flag("main."+sourceID) ?? (sourceID != "telegram")
    }
    var inbox:[Chat] { rows + telegramRows + mailRows + phoneInbox.rows }
    func showDot(_ id:String)->Bool {
        guard device.genieProfile?.flag("dot."+id)==true else{return false}
        return preferredInbox(for:id).contains {row in
            let p=row.provider=="phone" ? "whatsapp":row.channel
            return row.unread>0 && (id=="main" ? onMain(row):p==id)
        }
    }
    var canSend:Bool { selected?.writable != false }
    func preferredInbox(for scope:String)->[Chat] {
        // Collapse exact same-account routes only. Never let an older Mac
        // copy suppress a fresher phone preview. Keep both routes selectable.
        var hidden=Set<String>()
        if scope=="main" || scope=="whatsapp" {
            for copy in phoneInbox.rows {
                guard let local=localThreads[copy.id] else {continue}
                let usePhone=phase != "online" && local.writable != false && replyBox.permitted(device)
                hidden.insert(copy.matchesSelfLabel(query) || copy.at>local.at || (usePhone && copy.at==local.at) ? local.id:copy.id)
            }
        }
        return organized(inbox.filter{!hidden.contains($0.id)})
    }
    var visible:[Chat] {
        let preferred=preferredInbox(for:source)
        return aggregation(for:preferred).combine(preferred).filter { row in
            let channel = row.provider ?? "whatsapp"
            let scope = source=="main" ? onMain(row) : (channel==source || source=="whatsapp" && channel=="phone")
            let matches = query.isEmpty || channel=="whatsapp" || row.matchesSelfLabel(query)
                || (channel=="phone" && history.listQuery==query && history.list.posts[row.id] != nil) || row.name.localizedCaseInsensitiveContains(query)
                || row.text.localizedCaseInsensitiveContains(query)
                || (channel=="phone" && phoneInbox.posts[row.id]?.contains(where:{$0.text.localizedCaseInsensitiveContains(query)}) == true)
            return scope && matches && row.archived == (tab == .archive) && filter.includes(row)
        }.sorted { a,b in
            if a.pinned != b.pinned {return a.pinned}
            if a.pinned,(a.pinRank ?? 0) != (b.pinRank ?? 0) {return (a.pinRank ?? 0) > (b.pinRank ?? 0)}
            return a.at != b.at ? a.at > b.at : a.id < b.id
        }
    }
    var posts: [Post] {
        if tab == .saved { return local.posts }
        if let row=selected,row.provider=="phone" {return macTail.joined(recent,for:localReadTarget(row))}
        var view = recent
        if let p = queued[selected?.id ?? ""], !view.contains(where: { $0.id == p.id }) { view.append(p) }
        return view
    }
    func boot() async {
        do { local = try LocalJournal.load(); journalReady = true }
        catch { self.error = l("Saved notes could not be read. The file was left intact.","הפתקים לא נטענו. הקובץ נשמר ללא שינוי.") }
        if UserDefaults.standard.bool(forKey:"started") { panel = nil }
        // macOS can pause this task for a Keychain prompt after an update.
        // Keep the phone link distinct from an unpaired or offline device.
        let saved = FileManager.default.fileExists(atPath:LocalJournal.folder.appendingPathComponent("phone.json").path)
        if saved {linkRestore = .opening}
        await restoreProfile()
        if saved {await checkPhone("guard")} else {await checkPhone()}
    }
    func proceed() {
        UserDefaults.standard.set(true,forKey:"started")
        panel = nil
    }
    func setTab(_ value:Tab) {
        history.resumeRoom=nil
        saveDraft()
        earlier=EarlierTexts()
        history.threadJob=UUID();history.threadBusy=false;history.cursor=nil;history.threadRevision=nil
        lookupJob=UUID();matchedThread=nil
        readJobForImage = UUID(); opening = nil
        clearOther();together=true
        tab = value; selected = nil; draft = value == .saved ? local.draft : ""
        lastDraftText = draft; recent = []; picked = nil; loading = false
        filter = .all; query = ""; messageJob = UUID()
    }
    func journalSave() {
        guard journalReady else { return }
        do { try local.save() }
        catch { self.error = l("Couldn’t save on this Mac.","השמירה במק נכשלה.") }
    }
    func scheduleDraft() {
        draftJob?.cancel()
        draftJob = Task {
            do { try await Task.sleep(for:.milliseconds(450)) } catch { return }
            saveDraft()
        }
    }
    func saveDraft() {
        draftJob?.cancel()
        guard lastDraftText != draft, !loading else { return }
        lastDraftText = draft
        if tab == .saved { local.draft = draft; journalSave(); return }
        guard let jid = selected?.id else { return }
        if selected?.provider == "gmail" || selected?.provider == "phone" {return}
        if selected?.provider == "telegram" {telegramDrafts[jid]=draft;return}
        let snapshot = draft
        if queued[jid] != nil {pendingDraftClear=nil}
        Task {
            let v = await wa.ask(Command("saveDraft",jid,text:snapshot))
            if v.error != nil && selected?.id == jid && draft == snapshot { error = l("Draft wasn’t saved.","הטיוטה לא נשמרה.") }
        }
    }
    func show(_ row:Chat) {
        history.resumeRoom=nil
        if row.provider == "phone" && phoneInbox.posts[row.id] == nil {return}
        guard row.id != selected?.id || tab == .saved else {return}
        saveDraft()
        earlier=EarlierTexts()
        history.threadJob=UUID();history.threadBusy=false;history.cursor=nil;history.threadRevision=nil
        lookupJob=UUID();matchedThread=nil
        readJobForImage = UUID(); opening = nil
        clearOther()
        selected = inbox.first(where:{$0.id==row.id}) ?? row; draft = ""; lastDraftText = ""; recent = []; picked = nil; loading = true
        hasHistory = false
        if row.provider == "phone" {
            messageJob = UUID()
            recent = phoneInbox.posts[row.id] ?? []
            loading = false
            if device.archiveRev != nil {Task {await loadHistoryThread(row.id)}}
            if linked {Task {await findLocalThread(row)}}
            return
        }
        Task { await loadChat(row.id, first:true) }
    }
    func loadChat(_ jid:String, first:Bool = false, older:Bool = false) async {
        if selected?.provider == nil {
            _ = await refreshWhatsAppThread(jid,first:first,older:older)
            return
        }
        if let copy=selected,copy.id==jid,copy.provider=="phone" {
            await loadHistoryThread(jid,older:older)
            if older,selected?.id==jid,macTail.hasOlder(for:localReadTarget(copy)) {
                await findLocalThread(copy,older:true)
            }
            return
        }
        if let row=selected,row.id==jid,row.provider=="gmail" {await loadMail(row);return}
        if let row=selected,row.id==jid,row.provider=="telegram" {await loadTelegram(row,first:first,older:older);return}
    }
    private func refreshWhatsAppThread(_ jid:String,first:Bool=false,older:Bool=false) async -> Bool {
        guard selected?.provider == nil, selected?.id == jid, linked, !loading || first else {return false}
        let job = UUID(); messageJob = job
        let cursor = older ? recent.first?.id : nil
        let answer = await wa.ask(Command("thread",jid,phase:older ? "page" : (first ? "recent" : "sync"),id:first || older ? nil : recent.first?.id,before:cursor))
        guard messageJob == job, selected?.id == jid else {return false}
        loading = false
        guard let values = answer.messages else {
            if first || older {error = l("Couldn’t open the chat.","לא ניתן לפתוח את השיחה.")}
            return false
        }
        if first { draft = answer.draft ?? ""; lastDraftText = draft }
        var batch = Array(values.reversed())
        if older {
            let seen = Set(recent.map(\.id))
            batch = batch.filter { !seen.contains($0.id) } + recent
        } else if !first, answer.more == true, let firstItem = batch.first, let i = recent.firstIndex(where: { $0.id == firstItem.id }) {
            batch = Array(recent[..<i]) + batch
        }
        recent = batch
        if first || older || answer.more == true { hasHistory = answer.more == true }
        return true
    }
    @discardableResult func list(append:Bool = false) async -> Bool {
        guard linked else { return false }
        let stamp = UUID(); readJob = stamp
        let offset = append ? rows.count : 0
        let values = await wa.ask(Command("list",text:query,phase:"cached",offset:offset))
        guard readJob == stamp, linked, let page = values.chats else { return false }
        var keys = Set<String>()
        rows = ((append ? rows : []) + page).filter { keys.insert($0.id).inserted }
        hasRows = values.more == true
        return true
    }
    func poll() async {
        guard !waiting else { return }
        waiting = true
        defer { waiting = false }
        let stamp = attempt
        let v = await wa.ask(Command("state"))
        guard attempt == stamp else { return }
        guard let p = v.phase, let connected = v.linked else {
            stateConfirmed=false
            stateRetry.failed()
            phase = "error"
            if panel == .scanWA {qr=nil}
            if byNumber {waCode=nil; requestingCode=false; numberFailed=true}
            return
        }
        stateConfirmed=true
        stateRetry=StateReadRetry()
        let becameOnline = phase != "online" && p=="online"
        phase = p
        let before = linked
        if before,connected, let owner=whatsappOwner,let current=v.account,owner != current {
            clearAccount()
        }
        linked = connected
        whatsappOwner=linked ? v.account:nil
        if linked {
            if panel == .scanWA || (panel == .start && !before && !restartingPair) { clearCode(); proceed(); qr = nil }
            let next = [v.rev,v.contactRev,v.avatarRev].map{ String($0 ?? -1) }.joined(separator:"/")
            if !before || becameOnline || version != next {
                let listed = await list()
                guard stamp == attempt,linked else {return}
                if let copy=selected,copy.provider=="phone" {Task{await findLocalThread(copy)}}
                var refreshed = true
                if let row = selected,row.provider == nil { refreshed = await refreshWhatsAppThread(row.id) }
                if listed && refreshed && attempt==stamp && linked {version=next}
            }
        } else {
            if before { clearAccount() }
            if panel == .scanWA && byNumber {
                if phase == "code", let code=v.code, !code.isEmpty {
                    requestingCode=false
                    waCode=code
                } else if (requestingCode || waCode != nil) && ["expired","error","offline","idle"].contains(phase) {
                    waCode=nil
                    requestingCode=false
                    numberFailed=true
                }
            } else if panel == .scanWA && phase == "qr" {
                let result = await wa.ask(Command("qr"))
                if attempt == stamp, panel == .scanWA, qr != result.qr { qr = result.qr }
            } else if panel == .scanWA { qr = nil }
        }
    }
    private func clearAccount() {
        lookupJob=UUID();matchedThread=nil
        earlier=EarlierTexts()
        whatsappOwner=nil
        selfCheck = .idle
        pendingDraftClear=nil
        readJob=UUID()
        if source=="whatsapp" && !hasPhoneInbox {source="main"}
        if tab != .saved && selected?.provider == nil {
            draft = ""; lastDraftText = ""; selected = nil; recent = []; picked = nil
            loading = false
        }
        clearOther()
        rows = []; queued = queued.filter{$0.key.hasPrefix("tg.")}; unsent = unsent.filter{$0.key.hasPrefix("tg.")}; linked = false; version = ""
        if selected?.provider == nil {messageJob=UUID();if preview?.fromPhone != true {preview=nil}}
    }
    func linkWhatsApp(number:String? = nil) {
        guard !linked else {return}
        clearCode()
        byNumber = number != nil
        requestingCode = byNumber
        attempt = UUID(); let stamp = attempt
        panel = .scanWA; qr = nil
        phase = "pairing"
        Task {
            guard stamp == attempt else {return}
            var command = Command(number == nil ? "pairQR":"pair")
            command.phone=number
            let v = await wa.ask(command)
            if attempt == stamp { phase = v.phase ?? "error"; await poll() }
        }
    }
    func disconnect() {
        attempt = UUID()
        Task {
            let result = await wa.ask(Command("logout"))
            if result.error == nil { clearAccount(); phase = "idle" }
            else { error = l("Couldn’t unlink. Check Linked devices on your phone.","הניתוק נכשל. בדקו את המכשירים המקושרים בטלפון.") }
        }
    }
    func cancel() {
        if panel == .scanWA {
            clearCode()
            attempt = UUID()
            Task { _ = await wa.ask(Command("cancel")) }
        } else if panel == .scanPhone {
            phoneChange = UUID()
            previousMembers = nil
            Task {
                let reply = await phone.ask(Command("phone.cancel"))
                if reply.internet != true && device.paired != true {await remote.stop()}
            }
        }
        qr = nil
        panel = UserDefaults.standard.bool(forKey:"started") ? .devices : .start
    }
    func pollPhone(now: Date = Date()) async {
        guard linkRestore == .idle, !deviceBusy, !accountBusy, !preparingLink else {return}
        let paired = device.paired == true
        if paired && panel != .scanPhone && linkRetry.due(paired:paired,listening:device.active == true,now:now) {
            await checkPhone("retry",automatic:true)
        } else if paired || restartingPair || panel == .scanPhone { await checkPhone() }
    }
    func checkPhone(_ action:String = "status", member:String? = nil, automatic:Bool = false, reset:ResetTarget?=nil) async {
        if preparingLink || action == "status" && (deviceBusy || accountBusy) { return }
        if restartingPair && !["status","guard","retry"].contains(action) {return}
        if action=="guard" {
            guard !deviceBusy else {return}
            linkRestore = .opening
        } else if linkRestore != .idle {return}
        if action=="primary" || action=="revoke" {
            guard let member, linkedDevices.contains(where:{$0.id==member}) else {return}
        }
        if action=="snapshotOff" {
            guard let member, member==device.mainPhone?.id else {return}
        }
        if action=="resetLink" {
            guard let reset,reset==device.resetTarget,reset.id==member,canRestartPairing else {
                error=l("The link changed. Open My connections again.","הקישור השתנה. פתחו שוב את החיבורים שלי.")
                return
            }
        }
        let browser=action=="internetBrowserQuick" || action=="addBrowserQuick"
        let adding=action=="addQuick" || action=="addBrowserQuick"
        let internet=action=="internetQuick" || action=="internetBrowserQuick"
        let starting=action=="startQuick" || internet
        guard starting || adding || ["status","guard","resetLink","snapshotOff","retry","revoke","primary","unlink"].contains(action) else{return}
        let changing=starting || adding || ["resetLink","snapshotOff","retry","revoke","primary"].contains(action)
        if changing && !automatic {preparingLink=true}
        defer {if changing && !automatic {preparingLink=false}}
        if action != "status" { phoneChange = UUID() }
        let stamp = phoneChange
        deviceBusy = true
        defer {
            deviceBusy = false
            if action=="guard" && linkRestore == .opening {linkRestore = .locked}
        }
        var guarded:Reply?
        if starting || action=="guard" || (action=="retry" && device.internet==true) {
            do {
                let key=try await Task.detached {
                    let url=LocalJournal.folder.appendingPathComponent("phone.json")
                    let legacy=(try? Data(contentsOf:url,options:.mappedIfSafe).first)==123
                    return try Secrets.accountKey(create:legacy || !FileManager.default.fileExists(atPath:url.path),label:"link/v2")
                }.value
                guard stamp==phoneChange else{return}
                var reply=await phone.ask(Command("phone.guard",bytes:key))
                guard stamp==phoneChange else{return}
                guard reply.error==nil else {throw CocoaError(.fileReadCorruptFile)}
                if reply.internet==true,let secret=reply.bytes {
                    reply.bytes=nil
                    // Local inbox restoration never waits for Internet discovery.
                    if action=="guard" && reply.hasPhone {
                        replyBox.update(reply)
                        device=reply
                        await refreshInbox(reply,stamp:stamp)
                        guard stamp==phoneChange else {return}
                    }
                    reply.active=(try? await remote.listen(key:secret,restoring:true)) != nil
                }
                guarded=reply
            }catch{
                if automatic { linkRetry.suspend();return }
                if action=="guard" {return}
                self.error=l("Couldn’t unlock the phone link. Check Keychain access.","קישור הטלפון נעול. בדקו את הגישה לצרור המפתחות.")
                return
            }
        }
        var v:Reply
        if let guarded,action == "guard" || guarded.paired == true {v=guarded}
        else if action=="resetLink",let reset {
            v=await phone.ask(Command("phone.resetLink",id:reset.id,bytes:Data(reset.lease.utf8)))
        }
        else if starting {
            var profile=false
            if !browser && acceptsNewProfile {
                // The phone makes the final choice. A declined or unavailable
                // Keychain must never cause an existing account to be replaced.
                if let key=try? await Task.detached(operation:{try Secrets.accountKey(create:true)}).value {
                    guard stamp==phoneChange else{return}
                    if acceptsNewProfile {
                        let unlocked=await phone.ask(Command("phone.unlock",bytes:key))
                        profile=unlocked.error==nil && acceptsNewProfile
                    }
                }
            }
            guard stamp==phoneChange else{return}
            if internet {v=await internetPair(browser:browser,profile:profile)}
            else {v=await phone.ask(Command("phone.startQuick",text:profile ? "personal":nil))}
        }
        else if action=="status" && device.paired == true && directoryApproved {
            v=await phone.ask(directoryCommand())
        }
        else {v=await phone.ask(Command("phone."+action,id:member ?? device.code))}
        guard stamp == phoneChange else { return }
        if v.error != nil {
            if automatic {return}
            if action=="resetLink" {
                error=l("Couldn’t confirm the reset. Check both devices before retrying.","לא התקבל אישור לאיפוס. בדקו את שני המכשירים לפני ניסיון נוסף.")
                return
            }
            if action=="snapshotOff" {
                error=l("Couldn’t change chat sync. Check the primary phone and try again.","לא ניתן לשנות את הסנכרון. בדקו את הטלפון הראשי ונסו שוב.")
                return
            }
            if internet || action=="retry" && device.internet==true { error=l("Couldn’t reach the network. Check your connection and try again.","החיבור לאינטרנט לא הצליח. בדקו את הרשת ונסו שוב.") }
            else if action != "status" { error = l("Check your local network and try again.","בדקו את החיבור לרשת המקומית ונסו שוב.") }
            return
        }
        if adding || (starting && v.paired != true) {
            guard let image=v.qr else {error=l("Couldn’t create a code.","לא ניתן ליצור קוד.");return}
            previousMembers=Set(linkedDevices.map(\.id))
            invitation=PhoneInvitation(action:action,remaining:v.quickRemainingMs)
            scanInternet=internet || (adding && device.internet == true)
            device.active = true; device.code = nil; device.approved = false
            qr = image; panel = .scanPhone; return
        }
        if panel == .scanPhone {
            invitation.refresh(v.quickActive==true ? v.quickRemainingMs:nil)
        }
        if panel == .scanPhone && v.paired != true && v.quickActive != true {
            qr=nil;v.code=nil;v.active=false
            await remote.stop()
        } else if v.internet==true { v.active=await remote.isActive() }
        else if action=="unlink" || device.internet==true || scanInternet && panel == .scanPhone {await remote.stop()}
        guard stamp==phoneChange else{return}
        if panel == .scanPhone && v.adding != true {
            // A second scan starts with an already linked phone. Finishing or
            // expiring that QR must not silently approve or replace the first.
            let before=previousMembers ?? []
            if v.paired == true && (before.isEmpty || (v.devices ?? []).contains(where:{
                $0.id != directoryID && !before.contains($0.id)
            })) {
                if before.isEmpty && device.paired != true {
                    let elapsed=Double(max(0,v.pairElapsedMs ?? 0))/1000
                    importTiming.begin(at:ProcessInfo.processInfo.systemUptime-elapsed)
                }
                invitation=PhoneInvitation()
                directoryApproved=true
                previousMembers=nil;qr=nil;proceed()
                resumeSavedServices()
                if let fresh=await fetchDirectory(stamp:stamp) {v=fresh}
                guard stamp==phoneChange else{return}
            } else if v.paired == true {qr=nil}
        }
        if panel == .scanPhone && v.active != true { qr = nil }
        if action=="status" && device.paired==true && v.paired != true && FileManager.default.fileExists(atPath:LocalJournal.folder.appendingPathComponent("phone.json").path) {
            Task{await checkPhone("guard")}
            return
        }
        if v.paired != true || v.active == true {linkRetry = LinkRetry()}
        if device.paired == true && v.paired != true {directoryApproved=false}
        if action == "unlink" || (device.hasPhone && !v.hasPhone) { incoming = nil; if preview?.fromPhone == true { preview = nil } }
        if device.queued == true && v.queued == false { feedback = "" }
        if device.genieProfile != nil && v.genieProfile == nil && action != "start" {
            profileLocked = true
            Task{ await restoreProfile() }
        }
        let old=device.genieProfile
        let resetting=action=="resetLink" || device.resetPending==true || v.resetPending==true || restartingPair
        if resetting {restartingPair=true}
        if device.snapshotGrant != nil && v.snapshotGrant != device.snapshotGrant {importTiming=ImportTiming()}
        transferTrace.observe(previous:device,current:v,pairedAt:importTiming.start)
        replyBox.update(v)
        device = v
        linkRestore = .idle
        await refreshInbox(v,stamp:stamp)
        guard stamp==phoneChange else{return}
        if v.hasPhone && v.snapshotGrant != nil && !resetting {
            importTiming.observe(ready:!phoneInbox.rows.isEmpty,done:v.archiveComplete==true && !history.failed && !inboxFailure)
        } else if resetting || !v.hasPhone {importTiming=ImportTiming()}
        if resetting {
            incoming=nil;feedback="";arrival.dismiss()
            if preview?.fromPhone==true {preview=nil}
            if v.hasPhone && v.resetPending != true {
                // The previous link was replaced outside this window.
                restartingPair=false
            } else if !v.hasPhone && v.resetPending != true && inboxChecked && inboxGrant==nil {
                restartingPair=false
                if v.paired != true {
                    directoryApproved=false
                    UserDefaults.standard.set(false,forKey:"started")
                    setTab(.chats);source="main";panel = .start
                } else {panel = .devices}
            }
            return
        }
        if let p=v.genieProfile, old?.revision != p.revision, source=="main",let current=selected,!onMain(current){setTab(.chats)}
        if incoming == nil, let id = v.incoming, !id.isEmpty,
           let data = await phone.ask(Command("phone.receive",id:id)).bytes, stamp == phoneChange {
            let image = OpenImage(data:data,fromPhone:true)
            if NSApp.isActive && preview == nil && panel == nil { preview = image }
            else {
                incoming = image
                let id = image.id
                if showArrival && !NSApp.isActive && panel == nil && preview == nil {
                    arrival.show(title:l("Photo from phone","תמונה מהטלפון"),open:{ [weak self] in
                        guard let self, self.incoming?.id == id, self.preview == nil, self.panel == nil else { return }
                        self.preview = self.incoming
                        self.incoming = nil
                        NSApp.activate()
                        if let window = NSApp.windows.first(where:{$0.canBecomeMain}) {
                            window.deminiaturize(nil)
                            window.makeKeyAndOrderFront(nil)
                        }
                    },dismissLabel:l("Dismiss","סגירה"))
                } else { NSApp.requestUserAttention(.informationalRequest) }
                Task { [weak self] in
                    try? await Task.sleep(for:.seconds(120))
                    if self?.incoming?.id == id { self?.incoming = nil }
                }
            }
        }
    }
    private func fetchDirectory(stamp:UUID) async -> Reply? {
        let fresh=await phone.ask(directoryCommand())
        guard stamp==phoneChange,fresh.error==nil,fresh.paired==true else{return nil}
        return fresh
    }
    func sendToPhone(_ image:OpenImage) async {
        guard device.hasPhone, preview?.id == image.id else { return }
        let result = await phone.ask(Command("phone.send",bytes:image.data))
        if result.error == nil { feedback = l("Waiting for your phone · 2 min","בהמתנה לטלפון · 2 דקות"); device.queued = true }
        else { error = l("The phone couldn’t receive this photo right now.","אי אפשר להעביר את התמונה לטלפון כרגע.") }
    }
    func removeLast() {
        guard journalReady, let last = local.posts.last else { return }
        var candidate = local
        candidate.posts.removeLast()
        do {
            try candidate.save()
            local = candidate
            if last.kind == "photo", let path = LocalJournal.image(last.id), FileManager.default.fileExists(atPath:path.path) {
                try FileManager.default.removeItem(at:path)
            }
        } catch { self.error = l("The note or photo could not be deleted.","לא ניתן היה למחוק את הפתק או את התמונה.") }
    }
    func photo(_ post:Post) async {
        if tab == .saved {
            if let data = post.localPhoto ?? LocalJournal.photo(post.id) { preview = OpenImage(data:data) }
            else { error = l("This photo is missing.","התמונה חסרה.") }
            return
        }
        if let data = post.localPhoto { preview = OpenImage(data:data); return }
        guard let (jid,message)=nativeMediaTarget(post), let rev = post.thumbRev, post.kind == "photo" else { return }
        let openSelection=selectionID
        let ticket = UUID(); readJobForImage = ticket
        opening = post.id
        defer { if readJobForImage == ticket { opening = nil } }
        var raw:Data?
        if let size = post.size, size > 0, size <= 16 << 20,
           let token = await wa.ask(Command("openVisual",jid,id:message,before:rev)).token {
            for _ in 0..<70 {
                if readJobForImage != ticket {break}
                let status = await wa.ask(Command("pollAudio",id:token))
                if status.status == "ready" {
                    raw = await wa.ask(Command("readPhoto",id:token)).bytes
                    break
                }
                if status.status != "loading" {break}
                do { try await Task.sleep(for:.milliseconds(180)) } catch { break }
            }
            _ = await wa.ask(Command("closeAudio",id:token))
        }
        if raw == nil && readJobForImage == ticket {
            var v = await wa.ask(Command("preview",jid,id:message,before:rev))
            if let upgrade = v.upgrade {
                let detail = await wa.ask(Command("preview",jid,phase:upgrade,id:message,before:rev))
                if detail.bytes != nil { v = detail }
            }
            raw = v.bytes
        }
        let source = raw
        let rendered = await Task.detached { source.flatMap(Pictures.jpeg) }.value
        guard readJobForImage == ticket, selectionID==openSelection,nativeMediaTarget(post)?.0==jid,posts.contains(where: { $0.id == post.id && $0.thumbRev == rev }) else { return }
        if let data = rendered, panel == nil && preview == nil { preview = OpenImage(data:data) }
        else { error = l("Photo unavailable on this device.","התמונה אינה זמינה במכשיר הזה.") }
    }
    private var readJobForImage = UUID()
    func choose() {
        let chooser = NSOpenPanel()
        chooser.allowedContentTypes = [.image]
        chooser.allowsMultipleSelection = false
        let target = selected?.id, saved = tab == .saved
        chooser.begin { [weak self] outcome in
            guard let self, outcome == .OK, let url = chooser.url else { return }
            Task {
                let data = await Task.detached(priority:.userInitiated) {
                    guard let size = try? url.resourceValues(forKeys:[.fileSizeKey]).fileSize, size <= 32 << 20,
                          let bytes = try? Data(contentsOf:url) else { return Data?.none }
                    return Pictures.jpeg(bytes)
                }.value
                guard self.selected?.id == target, (self.tab == .saved) == saved else { return }
                if let data { self.picked = FilePick(data:data) }
                else { self.error = self.l("Try a smaller photo.","נסו תמונה קטנה יותר.") }
            }
        }
    }
    func send() {
        let message = draft.trimmingCharacters(in:.whitespacesAndNewlines)
        let photo = picked?.data
        guard canTransmit, (!message.isEmpty || photo != nil), !sending, !loading else { return }
        var pending = Post(id:UUID().uuidString,mine:true,text:message,kind:photo == nil ? "text" : "photo",at:Date().timeIntervalSince1970*1000,localPhoto:photo)
        if tab == .saved {
            guard journalReady else { return }
            var candidate = local
            candidate.posts.append(pending); candidate.draft = ""
            do { try candidate.save() } catch { self.error = l("Couldn’t save your note.","לא ניתן לשמור את הפתק."); return }
            if photo != nil { candidate.posts[candidate.posts.count-1].localPhoto = nil }
            local = candidate; picked = nil; draft = ""; lastDraftText = ""; lastSent += 1
            return
        }
        if let row=selected,row.provider=="telegram" {sendTelegram(row,message,pending);return}
        guard selected?.provider == nil, linked, let jid = selected?.id else { return }
        let stamp = attempt
        let clear=UUID();pendingDraftClear=clear
        sending = true; pending.pending = true; queued[jid] = pending
        draft = ""; picked = nil; lastSent += 1
        draftJob?.cancel()
        lastDraftText = ""
        Task {
            let answer = await wa.ask(Command(photo == nil ? "send":"photo",jid,text:message,bytes:photo))
            sending = false; queued[jid] = nil
            guard stamp == attempt, linked else { return }
            if answer.id != nil {
                if answer.cached == false {error=l("WhatsApp accepted your message. Local history hasn’t updated. Don’t resend.","ההודעה התקבלה ב־WhatsApp. ההיסטוריה המקומית טרם התעדכנה. אין לשלוח שוב.")}
                if pendingDraftClear==clear && (selected?.id != jid || draft.isEmpty) {
                    _ = await wa.ask(Command("saveDraft",jid,text:""))
                }
                if selected?.id == jid { await loadChat(jid) }
                await list()
            } else {
                if selected?.id == jid && draft.isEmpty && picked == nil {
                    draft = message; picked = photo.map { FilePick(data:$0) }
                } else { unsent[jid] = pending }
                error = l("Delivery unconfirmed. Check the chat before resending.","השליחה לא אושרה. בדקו בשיחה לפני שליחה נוספת.")
            }
        }
    }
}
