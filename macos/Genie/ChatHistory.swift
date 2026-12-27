import Foundation
import CryptoKit

// The worker keeps the encrypted history on disk. Hold only row previews
// and the pages that the user opens. A generation belongs to one grant.
struct ChatHistory {
    static let prefix = "phone.whatsapp."
    var list = PhoneInbox()
    var revision: String?
    var epoch: String?
    var previewRemoved = false
    var listJob = UUID()
    var threadJob = UUID()
    var cursor: String?
    var more: Int?
    var fetching = false
    var threadBusy = false
    var threadRevision:String?
    // Only this opaque key may survive a same-grant archive rebuild.
    var resumeRoom:String?
    var failed = false
    var listQuery = ""

    static func page(reply: Reply, grant: String, epoch: String, at date: Date) throws -> PhoneInbox {
        guard reply.error == nil, reply.archiveEpoch == epoch, reply.snapshotGrant == grant, let rev = reply.archiveRev, !rev.isEmpty,
              let bytes = reply.bytes else {throw CocoaError(.fileReadCorruptFile)}
        return try PhoneInbox.decode(bytes,grant:grant,at:date)
    }
    // The numeric continuation is supplied by the local worker. Reject a
    // non-advancing cursor before it could spin an automatic load.
    mutating func acceptList(_ page: PhoneInbox, offset: Int, rev: String) throws {
        let next = page.next.flatMap(Int.init)
        guard !page.more || (!page.rows.isEmpty && next == offset + page.rows.count),
              offset == 0 || (more == offset && revision == rev) else {throw CocoaError(.fileReadCorruptFile)}
        if offset == 0 {list = PhoneInbox(received:page.received)}
        for row in page.rows where list.posts[row.id] == nil {
            list.rows.append(row)
            list.posts[row.id] = page.posts[row.id] ?? []
        }
        revision = rev
        more = page.more ? next:nil
    }
    static func thread(_ page:PhoneInbox, id:String, before:String?, existing:[Post]) throws -> [Post] {
        guard page.rows.count==1, page.rows.first?.id==id, let posts=page.posts[id],
              !page.more || (page.next != nil && page.next == posts.first?.id && page.next != before) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        guard before != nil else {return posts}
        let loaded = Set(existing.map(\.id))
        return posts.filter{!loaded.contains($0.id)} + existing
    }
    // A reader can reach the very last page (cursor nil) just before a
    // new text arrives. Preserve that earlier prefix even in this case.
    static func reconcile(current:[Post], incoming:[Post], atHead:Bool, previous:String?, next:String?) -> (posts:[Post],cursor:String?) {
        guard atHead, let first=incoming.first, let index=current.firstIndex(where:{$0.id==first.id}),index>0 else {
            return (incoming,next)
        }
        let latest=Set(incoming.map(\.id))
        return (current[..<index].filter{!latest.contains($0.id)}+incoming,previous)
    }

}

extension Reply {
    // A history page may add thousands of older texts without changing a
    // single conversation preview. Older workers only return archiveRev.
    var listRevision:String? { archiveListRev ?? archiveRev }
}

extension Genie {
    func refreshHistory(force:Bool = false, append:Bool = false) async {
        guard let grant = inboxGrant, device.snapshotGrant == grant,
              let rev = device.listRevision, let epoch=history.epoch, epoch==device.archiveEpoch,
              !rev.isEmpty, !history.fetching else {return}
        // Give the open thread its own revision. It can grow even if there
        // are no new previews, and must not wait for a deep list reload.
        if !append,let current=selected,current.provider=="phone",!history.threadBusy,
           (force || device.archiveRev != history.threadRevision) {
            await loadHistoryThread(current.id)
            guard !history.fetching,grant==inboxGrant,epoch==history.epoch,epoch==device.archiveEpoch else {return}
        }
        let term = query
        let extending = append && history.listQuery==term && rev==history.revision
        if extending && history.more==nil {return}
        if !force && !append && !history.failed && rev==history.revision && term==history.listQuery {return}
        let job = UUID()
        history.listJob = job
        history.fetching = true
        defer {if history.listJob == job {history.fetching = false}}
        // An incoming page can move chats to the front. Refresh as far as
        // the reader had scrolled, publishing one coherent window. Never
        // join offsets across two revisions, or shrink to the first page
        // while the user is in the middle of a conversation.
        var window=history
        let depth=window.listQuery==term ? window.list.rows.count:0
        var retries=0
        var offset = extending ? (window.more ?? 0):0
        var expected:String?=extending ? rev:nil
        do {
            while true {
                let reply = await phone.ask(Command("phone.archiveList",text:String(term.prefix(256)),id:grant,offset:offset))
                guard job==history.listJob, grant==inboxGrant, device.snapshotGrant==grant,
                      epoch==device.archiveEpoch, term==query, !Task.isCancelled else {return}
                let at = Date(timeIntervalSince1970:(reply.archiveAt ?? device.archiveAt ?? 0)/1000)
                let page = try ChatHistory.page(reply:reply,grant:grant,epoch:epoch,at:at)
                guard let actual=reply.listRevision else {return}
                if let previous=expected,previous != actual {
                    // A pinned chat or live arrival moved the boundary while
                    // scrolling. Immediately rebase once without mixing offsets.
                    guard retries==0 else {return}
                    retries+=1
                    offset=0;expected=nil
                    continue
                }
                try window.acceptList(page,offset:offset,rev:actual)
                guard let next=window.more, next < depth + (extending ? 1:0) else {break}
                expected=actual
                offset=next
            }
            // Only replace list state. A concurrent thread load owns its
            // own cursor and may have completed while we were reading.
            history.list=window.list
            history.revision=window.revision
            history.more=window.more
            history.listQuery = term
            history.failed = false
            applyInbox(history.list,preserveThread:true)
            history.fetching=false

        } catch {history.failed = true}
    }

    func loadHistoryThread(_ id:String, older:Bool = false) async {
        guard let grant=inboxGrant, device.snapshotGrant==grant, device.archiveRev != nil,
              let epoch=history.epoch,epoch==device.archiveEpoch,
              selected?.id==id, selected?.provider=="phone", id.hasPrefix(ChatHistory.prefix) else {return}
        let cursor = older ? history.cursor:nil
        if older && (cursor==nil || history.threadBusy) {return}
        let job = UUID()
        history.threadJob=job
        history.threadBusy=true
        defer {if history.threadJob==job {history.threadBusy=false}}
        let opaque = String(id.dropFirst(ChatHistory.prefix.count))
        let answer = await phone.ask(Command("phone.archiveThread",opaque,id:grant,before:cursor))
        guard job==history.threadJob, grant==inboxGrant, device.snapshotGrant==grant,
              selected?.id==id, !Task.isCancelled else {return}
        do {
            let page=try ChatHistory.page(reply:answer,grant:grant,epoch:epoch,at:Date())
            if page.rows.isEmpty {
                setTab(tab)
                return
            }
            let pagePosts=try ChatHistory.thread(page,id:id,before:cursor,existing:recent)
            let joined=ChatHistory.reconcile(current:recent,incoming:pagePosts,
                atHead:cursor==nil && page.more,previous:history.cursor,next:page.next)
            if cursor==nil {
                history.threadRevision=answer.archiveRev
                // A selected row may no longer be in the visible search window.
                // Page zero carries the same fresh header as the inbox.
                selected=page.rows.first
            }
            recent=joined.posts
            history.cursor=joined.cursor
            hasHistory=joined.cursor != nil || macTail.hasOlder(for:selected.flatMap(localReadTarget))
            history.failed=false
        } catch {
            history.failed=true
        }
    }

    // Only the private Mac worker may resolve a saved opaque chat ID.
    // Loading a copy never requests a send, marks a read or changes the draft.
    func findLocalThread(_ copy:Chat,older:Bool=false,reader:(any MediaReader)?=nil) async {
        guard linked,let owner=whatsappOwner,owner.utf8.count==64,let grant=inboxGrant,
              copy.phoneRoom != nil,selected?.id==copy.id,!sending else{return}
        let reader=reader ?? wa
        let token=UUID(), epoch=device.archiveEpoch, selection=selectionID
        let cursor=older ? macTail.cursor:nil
        if older && !macTail.hasOlder(for:localReadTarget(copy)) {return}
        lookupJob=token
        func current()->Bool {
            !Task.isCancelled && token==lookupJob && selection==selectionID && linked && whatsappOwner==owner &&
            grant==inboxGrant && device.snapshotGrant==grant && device.archiveEpoch==epoch &&
            selected?.id==copy.id && device.resetPending != true
        }
        guard current() else{return}
        if localThreads[copy.id]==nil && !older {
            let response=await reader.ask(Command("resolveCopy",copy.id,id:owner))
            guard current(),!sending else{return}
            guard response.error==nil,response.account==owner,response.chats?.count==1,
                  let match=response.chats?.first,match.provider==nil,
                  Self.phoneRoute(owner:owner,jid:match.id)==copy.id else{
                matchedThread=nil
                macTail=MacTextTail()
                return
            }
            matchedThread=match
        }
        guard current(),let key=localReadTarget(copy) else{return}
        // Sync reads the native window without a draft. Page only on a
        // user request for older history, regardless of Android presence.
        let page=await reader.ask(Command("thread",key.jid,phase:older ? "page":"sync",before:cursor))
        guard current(),key==localReadTarget(copy) else{return}
        guard page.error==nil,let messages=page.messages else{
            if !older {macTail=MacTextTail();hasHistory=history.cursor != nil}
            return
        }
        let posts=Array(messages.reversed())
        if let cursor {
            macTail.prependMedia(posts,before:cursor,more:page.more==true,for:key)
        } else {
            macTail.accept(posts,for:key,more:page.more==true)
        }
        hasHistory=history.cursor != nil || macTail.hasOlder(for:key)
    }
    func localRoute(for row:Chat) -> Chat? {
        guard linked, let owner=whatsappOwner, row.provider=="phone", inboxGrant != nil else {return nil}
        if let match=localThreads[row.id],Self.phoneRoute(owner:owner,jid:match.id)==row.id {return match}
        guard let matchedThread, Self.phoneRoute(owner:owner,jid:matchedThread.id)==row.id else {return nil}
        return matchedThread
    }
}
