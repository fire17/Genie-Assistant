import Foundation
import CryptoKit

// A phone copy is already a local, authorized data source. A Mac reply also
// needs its own provider session and an exact owner + conversation match.
struct CopyDestination: Equatable {
    let owner, room, grant, jid: String
    let epoch: String?
    var copyID:String { ChatHistory.prefix + room }
    func matches(_ reply:Reply)->Bool {
        reply.error==nil && reply.account==owner && reply.chats?.count==1 &&
        reply.chats?.first?.provider==nil && reply.chats?.first?.id==jid
    }
    func message(_ post:Post)->Post {
        let hash=SHA256.hash(data:Data((room+":"+post.id).utf8)).map{String(format:"%02x",$0)}.joined()
        return Post(id:hash,mine:post.mine,text:post.kind=="audio" ? "":post.text,kind:post.kind,at:post.at,originalID:post.id,
                      sender:post.sender,caption:post.caption,thumbRev:post.thumbRev,size:post.size)
    }
}

// The most recent native texts stay visible if the phone goes away. Join by
// exactly the same ID as the Android export, including equal-second siblings.
struct MacTextTail {
    var target:CopyDestination?
    var items=[Post]()
    mutating func accept(_ batch:[Post], for key:CopyDestination) {
        target=key
        var seen=Set<String>()
        // Replace the authoritative recent window, including an empty one.
        // A deleted, hidden or reclassified post must not survive a refresh.
        items=batch.suffix(100).filter{(($0.kind=="text" && !$0.text.isEmpty) ||
            (["photo","video","audio"].contains($0.kind) && $0.thumbRev != nil)) && seen.insert($0.id).inserted}.map(key.message)
    }
    mutating func acknowledge(_ post:Post, for key:CopyDestination) {
        if target != key {self=Self(target:key)}
        let item=key.message(post)
        if !items.contains(where:{$0.id==item.id}) {items.append(item)}
    }
    func joined(_ posts:[Post], for key:CopyDestination?) -> [Post] {
        guard let key,target==key,!items.isEmpty else{return posts}
        let ids=Set(posts.map(\.id)), stamp=posts.last?.at ?? 0
        let extra=items.filter{($0.at>=stamp || $0.kind != "text") && !ids.contains($0.id)}
        return extra.isEmpty ? posts:(posts+extra).sorted{$0.at<$1.at}
    }
}

extension Genie {
    func destination(_ row:Chat)->CopyDestination? {
        guard let room=row.phoneRoom,let owner=whatsappOwner,owner.utf8.count==64,
              let grant=inboxGrant,device.snapshotGrant==grant,device.hasPhone,
              !restartingPair,!preparingLink,device.resetPending != true,device.archiveError != true,
              history.epoch==device.archiveEpoch,let match=localRoute(for:row),match.writable != false,
              Self.phoneRoute(owner:owner,jid:match.id)==row.id else{return nil}
        return CopyDestination(owner:owner,room:room,grant:grant,jid:match.id,epoch:device.archiveEpoch)
    }
    func activeDestination(_ row:Chat)->CopyDestination? {
        guard panel==nil,selected?.id==row.id,tab != .saved,phase=="online",!loading,
              !replyBox.busy,!inboxFailure,!history.failed else{return nil}
        return destination(row)
    }
    func sendOnMac(_ row:Chat, to target:CopyDestination) {
        guard !sending,activeDestination(row)==target,
              let text=replyBox.drafts[target.room],text.utf8.count<=4096,
              !text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{return}
        sending=true
        let selection=selectionID
        Task {
            defer {sending=false}
            let check=await wa.ask(Command("resolveCopy",row.id,id:target.owner))
            guard selection==selectionID,activeDestination(row)==target,
                  replyBox.drafts[target.room]==text else{return}
            guard target.matches(check) else {
                error=l("Couldn’t verify this WhatsApp chat. Your draft is saved.","השיחה לא אומתה ב־WhatsApp. הטיוטה נשמרה.")
                return
            }
            let reply=await wa.ask(Command("sendCopy",row.id,text:text,id:target.owner))
            guard target.grant==inboxGrant,target.epoch==device.archiveEpoch,whatsappOwner==target.owner else{return}
            // A preflight failure never crossed the network. Lost receipts
            // are ambiguous. Neither case may fall back to a phone send.
            if reply.error=="unavailable" && reply.account==nil && reply.id==nil {
                error=l("WhatsApp disconnected before sending. Your draft is saved.","החיבור נותק לפני השליחה. הטיוטה נשמרה.")
                return
            }
            if replyBox.drafts[target.room]==text {replyBox.edit("",room:target.room,grant:target.grant)}
            guard reply.account==target.owner,reply.error==nil,let id=reply.id,!id.isEmpty else {
                error=l("Delivery unconfirmed. Check WhatsApp before resending.","השליחה לא אושרה. בדקו ב־WhatsApp לפני שליחה נוספת.")
                return
            }
            replyBox.completedDirectSend(room:target.room)
            if selection==selectionID && destination(row)==target {
                macTail.acknowledge(Post(id:id,mine:true,text:text,kind:"text",at:reply.at ?? Date().timeIntervalSince1970*1000),for:target)
                lastSent+=1
            }
            if reply.cached==false {error=l("WhatsApp accepted your message. Local history hasn’t updated. Don’t resend.","ההודעה התקבלה ב־WhatsApp. ההיסטוריה המקומית טרם התעדכנה. אין לשלוח שוב.")}
            await list()
        }
    }
}
