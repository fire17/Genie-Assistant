import Foundation
import CryptoKit

// A replacement, never an append log. The opaque route is local to the
// snapshot and cannot be submitted as a destination to a provider worker.
struct PhoneInbox {
    private struct Batch: Decodable {
        let v: Int, grant: String, chats: [Thread]
        let more: Bool?, next: String?
        struct Thread: Decodable {
            let id, source, name: String
            let at: Int64, unread: Int, pinned, archived, fav: Bool
            let messages: [Message]
            let group:Bool?, preview:Preview?, pinRank:Int64?, isSelf:Bool?
        }
        struct Preview: Decodable {
            let kind:String, at:Int64, mine:Bool
        }
        struct Message: Decodable {
            let id, text: String, sender: String?
            let at: Int64, mine: Bool
            let order:Int?
        }
    }
    var rows = [Chat]()
    var posts = [String:[Post]]()
    var received: Date?
    var more = false
    var next: String?

    static func decode(_ data: Data, grant: String, at: Date) throws -> Self {
        let invalid = CocoaError(.fileReadCorruptFile)
        guard data.count <= 524288, grant.utf8.count == 32 else {throw invalid}
        let batch = try JSONDecoder().decode(Batch.self, from:data)
        guard batch.v == 1, batch.grant == grant, batch.chats.count <= 200 else {throw invalid}
        var result = Self(received:at,more:batch.more ?? false,next:batch.next)
        for thread in batch.chats {
            let jid = "phone.whatsapp." + thread.id
            guard thread.source == "whatsapp", (1...160).contains(thread.id.utf8.count),
                  result.posts[jid] == nil, (1...1024).contains(thread.name.utf8.count),
                  (0...253402300799999).contains(thread.at), (0...2147483647).contains(thread.unread),
                  thread.messages.count <= 100 else {throw invalid}
            var ids = Set<String>()
            let ordered = thread.messages.sorted {a,b in
                a.at != b.at ? a.at < b.at : (a.order ?? 0) < (b.order ?? 0)
            }
            let posts = try ordered.map { m -> Post in
                guard (1...160).contains(m.id.utf8.count), ids.insert(m.id).inserted,
                      (0...253402300799999).contains(m.at), (1...16384).contains(m.text.utf8.count),
                      (m.sender?.utf8.count ?? 0) <= 1024 else {throw invalid}
                return Post(id:m.id,mine:m.mine,text:m.text,kind:"text",at:Double(m.at),sender:m.sender)
            }
            // Only explicit, non-content metadata can advance a media preview.
            // It is never converted into a synthetic chat bubble or text receipt.
            var kind="text", stamp=max(Double(thread.at),posts.last?.at ?? 0)
            if let marker=thread.preview, ["photo","other"].contains(marker.kind),
               (0...253402300799999).contains(marker.at), Double(marker.at)>=stamp {
                stamp=Double(marker.at)
                kind=marker.kind
            }
            result.posts[jid] = posts
            let row=Chat(jid:jid,name:thread.name,at:stamp,unread:thread.unread,
                text:kind=="text" ? (posts.last?.text ?? ""):"",kind:kind,fav:thread.fav,pinned:thread.pinned,
                archived:thread.archived,pinRank:thread.pinRank,provider:"phone",writable:false,group:thread.group,isSelf:thread.isSelf)
            if row.isSelf != nil && !row.ownPhoneConversation {throw invalid}
            result.rows.append(row)
        }
        return result
    }
}

// Store only authenticated ciphertext. A restored link must still own the
// exact grant before we touch this file, even when starting without a network.
actor PhoneInboxStore {
    private let path: URL
    private var key: SymmetricKey?
    private struct Envelope: Codable {
        let received: Date
        let data: Data
    }
    init(folder: URL = LocalJournal.folder, key: SymmetricKey? = nil) {
        path = folder.appendingPathComponent("phone-inbox.v1")
        self.key = key
    }
    private func secret() throws -> SymmetricKey {
        if let key {return key}
        let raw = try Secrets.accountKey(create:!FileManager.default.fileExists(atPath:path.path),label:"phone-inbox/v1")
        let value = SymmetricKey(data:raw)
        key = value
        return value
    }
    func read(grant: String) throws -> PhoneInbox {
        guard FileManager.default.fileExists(atPath:path.path) else {return PhoneInbox()}
        guard let size = try path.resourceValues(forKeys:[.fileSizeKey]).fileSize, size <= 1<<20 else {
            throw CocoaError(.fileReadTooLarge)
        }
        let box = try AES.GCM.SealedBox(combined:Data(contentsOf:path))
        let bytes = try AES.GCM.open(box,using:secret(),authenticating:Data(grant.utf8))
        let saved = try JSONDecoder().decode(Envelope.self,from:bytes)
        return try PhoneInbox.decode(saved.data,grant:grant,at:saved.received)
    }
    func replace(_ data: Data, grant: String) throws -> PhoneInbox {
        let now = Date()
        let inbox = try PhoneInbox.decode(data,grant:grant,at:now)
        let bytes = try JSONEncoder().encode(Envelope(received:now,data:data))
        let box = try AES.GCM.seal(bytes,using:secret(),authenticating:Data(grant.utf8))
        guard let sealed = box.combined else {throw CocoaError(.fileWriteUnknown)}
        try sealed.write(to:path,options:.atomic)
        try FileManager.default.setAttributes([.posixPermissions:0o600],ofItemAtPath:path.path)
        var target = path
        var attributes = URLResourceValues()
        attributes.isExcludedFromBackup = true
        try target.setResourceValues(attributes)
        return inbox
    }
    func remove() throws {
        key = nil
        if FileManager.default.fileExists(atPath:path.path) {try FileManager.default.removeItem(at:path)}
    }
}

extension Genie {
    func applyInbox(_ copy: PhoneInbox, preserveThread:Bool=false) {
        phoneInbox = copy
        if let current = selected, current.provider == "phone" {
            if let row = copy.rows.first(where:{$0.id == current.id}) {
                selected = row
                if !preserveThread {recent = copy.posts[row.id] ?? []}
            } else if !preserveThread {setTab(tab)}
        }
        if preserveThread,let id=history.resumeRoom {
            // Never revive the old row, its media, or its route. Wait for a
            // freshly authorized visible row. Navigation always takes priority.
            if selected != nil || panel != nil || device.archiveError==true || device.resetPending==true ||
                device.snapshotGrant==nil || device.snapshotGrant != inboxGrant || device.archiveEpoch != history.epoch {
                history.resumeRoom=nil
            } else if let fresh=visible.first(where:{$0.provider=="phone" && $0.id==id}) {
                show(fresh)
            } else if device.archiveComplete==true {history.resumeRoom=nil}
        }
        if history.resumeRoom==nil && copy.rows.isEmpty && (source == "phone" || source == "whatsapp" && !linked) && (!preserveThread || (device.archiveCount ?? 0)==0) {source = "main"}
    }

    func beginHistory(_ epoch:String,empty:Bool) {
        let replacing=history.epoch != nil
        let keep=settledRoomForRefresh()
        let oldSource=source, oldQuery=query, oldFilter=filter
        earlier=EarlierTexts()
        history=ChatHistory(epoch:epoch)
        inboxFailure=false
        if replacing || empty {applyInbox(PhoneInbox())}
        if let keep,replacing {
            source=oldSource
            if oldQuery != query {query=oldQuery}
            filter=oldFilter
            history.resumeRoom=keep
        }
    }
    private func settledRoomForRefresh()->String? {
        guard history.epoch != nil, panel==nil, !restartingPair, !preparingLink,
              device.resetPending != true, device.archiveError != true, let grant=inboxGrant,
              device.snapshotGrant==grant,let row=selected,row.provider=="phone" else{return nil}
        return row.id
    }

    // Reconcile only successful authoritative link replies. A provider
    // timeout or an offline phone is never a request to destroy a local copy.
    func refreshInbox(_ reply: Reply, stamp: UUID) async {
        let grant = reply.hasPhone && reply.resetPending != true ? reply.snapshotGrant : nil
        if inboxGrant != grant || !inboxChecked {
            let reset = inboxGrant != nil || grant == nil
            if inboxGrant != nil {query = ""}
            selectionID=UUID();macTail=MacTextTail()
            inboxGrant = grant
            inboxChecked = true
            inboxRev = nil
            inboxFailure = false
            earlier=EarlierTexts()
            history = ChatHistory()
            matchedThread=nil
            lookupJob=UUID()
            applyInbox(PhoneInbox())
            if reset {
                do {try await inboxStore.remove()}
                catch {inboxChecked = false; self.error = l("Couldn’t remove the local copy.","לא הצלחנו למחוק את העותק המקומי.")}
            }
        }
        guard stamp == phoneChange, let grant, grant.utf8.count == 32 else {return}
        // Once archive transfer starts it owns the visible rows. A stale
        // thumbnail cache must never revive a hidden or removed conversation.
        if reply.archiveError==true {
            if history.epoch != nil {
                earlier=EarlierTexts()
                history=ChatHistory()
                applyInbox(PhoneInbox())
            }
            history.failed=true
            return
        }
        if let epoch=reply.archiveEpoch, reply.archiveRev != nil {
            if history.epoch != epoch {
                beginHistory(epoch,empty:reply.archiveCount==0)
            }
            if !history.previewRemoved {
                do {try await inboxStore.remove()}
                catch {inboxFailure=true;return}
                guard stamp==phoneChange, grant==inboxGrant, epoch==history.epoch else {return}
                history.previewRemoved=true
                inboxFailure=false
            }
            await refreshHistory()
            return
        }
        guard history.epoch == nil else {return}
        guard inboxRev != (reply.snapshotRev ?? "") else {return}
        do {
            let copy: PhoneInbox
            if let rev = reply.snapshotRev, !rev.isEmpty {
                let batch = await phone.ask(Command("phone.snapshotRead",id:grant))
                guard stamp == phoneChange, batch.error == nil, batch.snapshotGrant == grant,
                      batch.snapshotRev == rev, let data = batch.bytes else {return}
                copy = try await inboxStore.replace(data,grant:grant)
            } else {
                copy = try await inboxStore.read(grant:grant)
            }
            guard stamp == phoneChange, inboxGrant == grant, history.epoch == nil else {return}
            inboxRev = reply.snapshotRev ?? ""
            inboxFailure = false
            applyInbox(copy)
        } catch {
            guard stamp == phoneChange, inboxGrant == grant, history.epoch == nil else {return}
            applyInbox(history.list)
            inboxFailure = true
            inboxRev = reply.snapshotRev ?? ""
        }
    }
    func openPhoneInbox() {
        setTab(.chats)
        source = "phone"
        panel = nil
    }
}

extension Genie {
    // A second session on this Mac may belong to a completely different
    // account. Match only the same account AND conversation, never its label.
    nonisolated static func phoneRoute(owner:String,jid:String) -> String {
        let digest = SHA256.hash(data:Data(("wa:"+owner+":"+jid).utf8))
        return "phone.whatsapp." + digest.map {String(format:"%02x",$0)}.joined()
    }
    func indexLocalThreads() {
        var routes = [String:Chat]()
        if linked, !phoneInbox.rows.isEmpty, let owner = whatsappOwner, owner.utf8.count == 64 {
            for chat in rows where chat.provider == nil {
                let id = Self.phoneRoute(owner:owner,jid:chat.jid)
                if phoneInbox.posts[id] != nil {routes[id] = chat}
            }
        }
        localThreads = routes
    }
}
