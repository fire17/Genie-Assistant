import Foundation
import CryptoKit

// Read older local text without changing the active provider, its cursor,
// unread state, send destination or draft. A new grant, account, generation
// or leading native message invalidates these rows before the next render.
struct EarlierTexts {
    struct Key: Equatable {
        let grant, epoch, owner, jid: String
        let first: String?
        let time: Double?
        var opaque: String {String(Genie.phoneRoute(owner:owner,jid:jid).dropFirst(ChatHistory.prefix.count))}
        func messageID(_ id:String) -> String {
            SHA256.hash(data:Data((opaque+":"+id).utf8)).map{String(format:"%02x",$0)}.joined()
        }
    }
    var key:Key?
    var items=[Post]()
    var cursor:String?
    var busy=false
    var job=UUID()

    mutating func prepend(_ page:PhoneInbox, for target:Key, before:String?) throws {
        let id=ChatHistory.prefix+target.opaque
        guard key==target else {throw CocoaError(.fileReadCorruptFile)}
        if page.rows.isEmpty && !page.more {cursor=nil;return}
        let posts=try ChatHistory.thread(page,id:id,before:before,existing:[])
        let seen=Set(items.map(\.id))
        // No reliable order between providers inside a single second.
        // Keep the native boundary intact if a snapshot has no exact cursor.
        let earlier=posts.filter { post in
            !seen.contains(post.id) && (target.time.map{post.at < $0} ?? true)
        }
        items=earlier+items
        cursor=page.more ? page.next:nil
    }
}

extension Genie {
    var earlierKey:EarlierTexts.Key? {
        guard linked, !loading, !hasHistory, tab != .saved, let row=selected, row.provider==nil,
              let owner=whatsappOwner, owner.utf8.count==64, let grant=inboxGrant, grant==device.snapshotGrant,
              let epoch=history.epoch, epoch==device.archiveEpoch, device.archiveError != true,
              device.archiveComplete==true || device.online==false else {return nil}
        return .init(grant:grant,epoch:epoch,owner:owner,jid:row.id,first:recent.first?.id,time:recent.first?.at)
    }
    var hasEarlierTexts:Bool {
        earlier.cursor != nil && earlier.key != nil && earlierKey==earlier.key
    }
    func loadEarlierTexts(older:Bool=false) async {
        guard let key=earlierKey else {earlier=EarlierTexts();return}
        if older {
            guard hasEarlierTexts, !earlier.busy else {return}
        } else {earlier=EarlierTexts(key:key)}
        let token=UUID()
        earlier.job=token
        earlier.busy=true
        defer {if token==earlier.job {earlier.busy=false}}
        var cursor=older ? earlier.cursor:key.first.map{key.messageID($0)}
        let initial=earlier.items.count
        var retryHead = !older && cursor != nil
        // A photo, or a message received solely on this Mac, has no archive
        // cursor. Walk only as far as the first page preceding that message.
        while !Task.isCancelled && earlierKey==key && token==earlier.job {
            let reply=await phone.ask(Command("phone.archiveThread",key.opaque,id:key.grant,before:cursor))
            guard !Task.isCancelled, token==earlier.job, earlierKey==key else {return}
            if reply.error != nil && retryHead {retryHead=false;cursor=nil;continue}
            do {
                let page=try ChatHistory.page(reply:reply,grant:key.grant,epoch:key.epoch,at:Date())
                try earlier.prepend(page,for:key,before:cursor)
                guard earlier.items.count==initial, let more=earlier.cursor else {return}
                retryHead=false
                cursor=more
            } catch {
                if older {self.error=l("Couldn’t load older texts. Try again.","טעינת ההודעות הישנות נכשלה. נסו שוב.")}
                return
            }
        }
    }
}
