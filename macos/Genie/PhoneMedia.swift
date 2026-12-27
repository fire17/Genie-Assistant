import SwiftUI

struct PhonePhoto:Decodable,Identifiable {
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
    init?(_ row:Chat,device:Reply) {
        guard let room=row.phoneRoom,!row.archived,device.hasPhone,
              device.resetPending != true,device.archiveError != true,device.archiveComplete==true,
              device.photoReady==true,let grant=device.snapshotGrant,let epoch=device.archiveEpoch else{return nil}
        self.clips=device.mediaReady==true
        self.room=room;self.grant=grant;self.epoch=epoch
    }
    func command(_ op:String,_ token:String,photo:String?=nil)->Command {
        var request=Command("phone.photo"+op,phase:grant,id:room,before:photo)
        request.transfer=token
        return request
    }
    func bytes(_ response:Reply,_ token:String)->Data? {
        guard response.error==nil,response.photoRequest==token,response.snapshotGrant==grant,
              response.photoChat==room,let bytes=response.bytes,bytes.count<=2<<20 else{return nil}
        return bytes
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
    private var busy: String?
    private var worker:(any MediaReader)?

    func reset() {
        if let source,let token=busy,let worker {
            Task{_=await worker.ask(source.command("Cancel",token))}
        }
        generation=UUID();busy=nil;items=[];expanded=nil
        source=nil;reading=false;failed=false;worker=nil
    }
    func load(_ g:Genie,source next:PhotoSource?,reader:(any MediaReader)?=nil) async {
        reset()
        guard let next,g.openMedia==next,!Task.isCancelled else{return}
        source=next;worker=reader ?? g.phone;reading=true
        let stamp=generation
        let data=await read(nil,g,source:next)
        guard stamp==generation,g.openMedia==next,!Task.isCancelled else{return}
        reading=false
        guard let data,let list=PhonePhoto.read(data.bytes),next.clips || list.allSatisfy({$0.type=="photo"}) else {
            failed=true;return
        }
        items=list
    }
    // One phone request at a time. Only visible photo cells enqueue a read.
    // Voice and video always require the user's explicit Play gesture.
    func read(_ item:PhonePhoto?,_ g:Genie,source key:PhotoSource) async -> (bytes:Data,mime:String)? {
        let stamp=generation
        func valid()->Bool {stamp==generation && source==key && g.openMedia==key && !Task.isCancelled}
        if let item,!items.contains(where:{$0.id==item.id}) {return nil}
        while busy != nil && valid() {
            do {try await Task.sleep(for:.milliseconds(100))} catch{return nil}
        }
        guard valid(),let worker else{return nil}
        // Cancelling a queued cell drops its read. If a query already left
        // the worker, consume that single response so scrolling cannot
        // invalidate other visible cells' index. Reset revokes it immediately.
        let token=UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
        busy=token
        return await Task {await transfer(item,g,key,stamp,worker,token)}.value
    }
    private func transfer(_ item:PhonePhoto?,_ g:Genie,_ key:PhotoSource,_ stamp:UUID,_ worker:any MediaReader,_ token:String) async -> (bytes:Data,mime:String)? {
        func valid()->Bool {stamp==generation && source==key && g.openMedia==key}
        var consumed=false
        defer {
            if busy==token {
                busy=nil
                if !consumed {Task { _=await worker.ask(key.command("Cancel",token)) }}
            }
        }
        guard valid() else{return nil}
        let started=await worker.ask(key.command("Query",token,photo:item?.id))
        guard started.photoRequest==token,started.photoChat==key.room,valid() else{return nil}
        var status=await worker.ask(Command("phone.status"))
        let deadline=ContinuousClock.now.advanced(by:.seconds(31))
        while valid(), ContinuousClock.now<deadline {
            guard status.error==nil,status.photoRequest==token,status.photoChat==key.room,
                  status.snapshotGrant==key.grant,status.archiveEpoch==key.epoch,status.photoReady==true,
                  (status.mediaReady==true)==key.clips else{return nil}
            if status.photoState=="ready" {
                let reply=await worker.ask(key.command("Read",token,photo:item?.id))
                guard valid(),let bytes=key.bytes(reply,token) else{return nil}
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
