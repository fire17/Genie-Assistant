import SwiftUI

struct PhonePhoto:Decodable,Identifiable,Equatable {
    let id:String, at:Int64, mine:Bool
    var kind:String?, size:Int?, seconds:Int?, post:String?
    var type:String {kind ?? "photo"}
    var key:String {"media."+id}
    static func read(_ bytes:Data)->[PhonePhoto]? {
        guard bytes.count<=8192,let items=try? JSONDecoder().decode([PhonePhoto].self,from:bytes),
              items.count<=30,Set(items.map(\.id)).count==items.count,
              items.allSatisfy({ item in
                  ["photo","voice","audio","video"].contains(item.type) && (item.size ?? 0)>=0 &&
                  (item.post == nil || (item.post?.utf8.count==64 && item.post?.utf8.allSatisfy{(48...57).contains($0) || (97...102).contains($0)}==true)) &&
                  (0...253402300799999).contains(item.at) && item.id.utf8.count==64 &&
                  item.id.utf8.allSatisfy{(48...57).contains($0) || (97...102).contains($0)}
              }) else {return nil}
        return items.sorted{$0.at>$1.at}
    }
}

struct PhotoSource:Equatable {
    let room:String, grant:String, epoch:String
    let clips:Bool
    let maxClip:Int
    static let legacy=2 << 20, full=16 << 20
    static func limit(_ device:Reply)->Int {
        device.mediaMaxBytes==full ? full:legacy
    }
    func accepts(_ item:PhonePhoto)->Bool {
        if item.type=="photo" {return true}
        guard clips,let size=item.size else{return false}
        return (1...maxClip).contains(size)
    }
    init?(_ row:Chat,device:Reply) {
        guard let room=row.phoneRoom,!row.archived,device.hasPhone,
              device.resetPending != true,device.archiveError != true,(device.archiveComplete==true || device.archiveAppend==true),
              device.photoReady==true,let grant=device.snapshotGrant,let epoch=device.archiveEpoch else{return nil}
        self.clips=device.mediaReady==true
        self.maxClip=Self.limit(device)
        self.room=room;self.grant=grant;self.epoch=epoch
    }
    func command(_ op:String,_ token:String,photo:String?=nil)->Command {
        var request=Command("phone.photo"+op,phase:grant,id:room,before:photo)
        request.transfer=token
        return request
    }
    func bytes(_ response:Reply,_ token:String,item:PhonePhoto?=nil)->Data? {
        guard response.error==nil,response.photoRequest==token,response.snapshotGrant==grant,
              response.photoChat==room,let bytes=response.bytes,!bytes.isEmpty else{return nil}
        guard let item else{return bytes.count<=8192 ? bytes:nil}
        guard accepts(item) else{return nil}
        if item.type=="photo" {
            return bytes.count<=Self.legacy && (response.mime ?? "image/jpeg")=="image/jpeg" ? bytes:nil
        }
        guard bytes.count==item.size,let mime=response.mime else{return nil}
        if item.type=="video" {return mime=="video/mp4" ? bytes:nil}
        return ["audio/ogg","audio/mp4","audio/aac","audio/wav","audio/mpeg"].contains(mime) ? bytes:nil
    }
}

// The account, history generation and foreground authorization must all still
// match. A suspended worker cannot extend an image's display lifetime forever.
extension Genie {
    var openMedia:PhotoSource? {
        guard !restartingPair,!preparingLink,panel==nil,Date().timeIntervalSince(mediaHeartbeat)<6,
              let row=selected,let src=PhotoSource(row,device:device),src.grant==inboxGrant else{return nil}
        return src
    }
}

protocol MediaReader:Sendable {
    func ask(_ command:Command) async ->Reply
}
extension Worker:MediaReader {}

@MainActor final class ConversationMedia:ObservableObject {
    @Published private(set) var source:PhotoSource?
    @Published private(set) var items=[PhonePhoto]()
    @Published private(set) var reading=false
    @Published private(set) var failed=false
    @Published var expanded:Data?
    private var generation=UUID()
    private var indexRevision=UUID()
    private var reloadPending=false
    @Published private(set) var progress:(id:String,fraction:Double)?
    private var busy: String?
    private var worker:(any MediaReader)?

    func reset() {
        if let source,let token=busy,let worker {
            Task{_=await worker.ask(source.command("Cancel",token))}
        }
        generation=UUID();busy=nil;items=[];expanded=nil;progress=nil;reloadPending=false
        source=nil;reading=false;failed=false;worker=nil
    }
    func load(_ g:Genie,source next:PhotoSource?,reader:(any MediaReader)?=nil) async {
        reset()
        guard let next,g.openMedia==next,!Task.isCancelled else{return}
        source=next;worker=reader ?? g.phone
        await refresh(g,source:next)
    }
    // A new attachment during a transfer must not tear down the player. Keep
    // IDs until a fresh index arrives, coalescing arrivals while it is busy.
    func refresh(_ g:Genie,source key:PhotoSource) async {
        guard source==key,g.openMedia==key,!Task.isCancelled else{return}
        if reading {reloadPending=true;return}
        let stamp=generation
        reading=true
        defer {if stamp==generation {reading=false}}
        repeat {
            reloadPending=false
            var data=await read(nil,g,source:key)
            // A transient miss can occur while the prior room is releasing
            // its pull. Never retry a valid empty list or malformed bytes.
            if data==nil,stamp==generation,g.openMedia==key,!Task.isCancelled {
                do {try await Task.sleep(for:.milliseconds(450))} catch{return}
                guard stamp==generation,g.openMedia==key else{return}
                data=await read(nil,g,source:key)
            }
            guard stamp==generation,g.openMedia==key,!Task.isCancelled else{return}
            guard let data,let list=PhonePhoto.read(data.bytes),key.clips || list.allSatisfy({$0.type=="photo"}) else {
                items=[];expanded=nil;failed=true;return
            }
            failed=false
            indexRevision=UUID()
            if list != items {
                expanded=nil
                items=list
            }
        } while reloadPending
    }
    // A cancelled photo can retire the worker's authorized index. Renew
    // that index once per failure wave, then retry the exact same visible
    // photo only. A grant, room, attachment or lifetime change ends the read.
    func photo(_ item:PhonePhoto,_ g:Genie,source key:PhotoSource) async ->Data? {
        let stamp=generation, index=indexRevision
        func valid()->Bool {
            !Task.isCancelled && stamp==generation && source==key && g.openMedia==key
                && item.type=="photo" && items.contains(item)
        }
        guard valid() else{return nil}
        if let result=await read(item,g,source:key) {
            return valid() && result.mime=="image/jpeg" ? result.bytes:nil
        }
        guard valid() else{return nil}
        do {
            try await Task.sleep(for:.milliseconds(450))
            while valid() && reading {try await Task.sleep(for:.milliseconds(80))}
        } catch {return nil}
        guard valid() else{return nil}
        if indexRevision==index {await refresh(g,source:key)}
        guard valid(),indexRevision != index,let result=await read(item,g,source:key),
              valid(),result.mime=="image/jpeg" else{return nil}
        return result.bytes
    }
    // A text preview does not imply there are no attachments. When a source
    // is unavailable, expose the status even without a media placeholder.
    func needsStatus(_ row:Chat,current:PhotoSource?) -> Bool {
        guard row.provider=="phone",!row.archived,row.kind=="text" else{return false}
        return current==nil || failed || current?.clips==false
    }
    // One phone request at a time. Only visible photo cells enqueue a read.
    // Voice and video always require the user's explicit Play gesture.
    func read(_ item:PhonePhoto?,_ g:Genie,source key:PhotoSource) async -> (bytes:Data,mime:String)? {
        let stamp=generation
        func valid()->Bool {stamp==generation && source==key && g.openMedia==key && !Task.isCancelled}
        if let item,!key.accepts(item) || !items.contains(where:{$0.id==item.id}) {return nil}
        while busy != nil && valid() {
            do {try await Task.sleep(for:.milliseconds(100))} catch{return nil}
        }
        guard valid(),let worker else{return nil}
        if let item,!items.contains(where:{$0.id==item.id}) {return nil}
        // Large transfers negotiate per-item cancellation. With older workers
        // finish the one in-flight read so scrolling cannot erase the index.
        let token=UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
        busy=token
        if let item,item.type != "photo",key.maxClip==PhotoSource.full {
            return await transfer(item,g,key,stamp,worker,token)
        }
        return await Task {await transfer(item,g,key,stamp,worker,token)}.value
    }
    private func transfer(_ item:PhonePhoto?,_ g:Genie,_ key:PhotoSource,_ stamp:UUID,_ worker:any MediaReader,_ token:String) async -> (bytes:Data,mime:String)? {
        func valid()->Bool {stamp==generation && source==key && g.openMedia==key && !Task.isCancelled}
        var consumed=false
        defer {
            if busy==token {
                busy=nil;progress=nil
                if !consumed {
                    let selected=key.maxClip==PhotoSource.full ? item?.id:nil
                    Task { _=await worker.ask(key.command("Cancel",token,photo:selected)) }
                }
            }
        }
        guard valid() else{return nil}
        let started=await worker.ask(key.command("Query",token,photo:item?.id))
        guard started.photoRequest==token,started.photoChat==key.room,valid() else{return nil}
        var status=await worker.ask(Command("phone.status"))
        let large=(item?.size ?? 0)>PhotoSource.legacy
        let deadline=ContinuousClock.now.advanced(by:.seconds(large ? 91:31))
        while valid(), ContinuousClock.now<deadline {
            guard status.error==nil,status.photoRequest==token,status.photoChat==key.room,
                  status.snapshotGrant==key.grant,status.archiveEpoch==key.epoch,status.photoReady==true,
                  (status.mediaReady==true)==key.clips,PhotoSource.limit(status)==key.maxClip else{return nil}
            if large,let item,let total=item.size,let received=status.photoReceived {
                guard (0...total).contains(received) else{return nil}
                let fraction=Double(received)/Double(total)
                if fraction != progress?.fraction {progress=(item.id,fraction)}
            }
            if status.photoState=="ready" {
                let reply=await worker.ask(key.command("Read",token,photo:item?.id))
                guard valid(),let bytes=key.bytes(reply,token,item:item) else{return nil}
                consumed=true
                return (bytes,reply.mime ?? "image/jpeg")
            }
            guard status.photoState=="queued" || status.photoState=="handed" else{return nil}
            do {try await Task.sleep(for:.milliseconds(250))} catch{return nil}
            guard valid() else{return nil}
            status=await worker.ask(Command("phone.status"))
        }
        return nil
    }
    func timeline(_ posts:[DisplayPost],current:PhotoSource?)->[DisplayPost] {
        guard let current,current==source,!items.isEmpty else{return posts}
        let ids=Set(posts.map{$0.post.id})
        var result=posts
        for item in items.reversed() where !ids.contains(item.post ?? "") {
            let post=Post(id:item.key,mine:item.mine,text:"",kind:item.type,at:Double(item.at),size:item.size)
            result.append(DisplayPost(post:post,channel:"phone",secondary:false,attachment:item))
        }
        return result.sorted{$0.post.at<$1.post.at}
    }
}
