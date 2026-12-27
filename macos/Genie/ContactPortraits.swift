import AppKit
import SwiftUI

struct PhonePortrait:Decodable {
    let chat:String
    let bytes:Data
}

// Only visible rows may request a thumbnail. The same room can appear
// simultaneously in the sidebar and conversation header.
struct PortraitScope:Equatable {
    let grant:String,epoch:String
    init?(_ device:Reply) {
        guard device.portraitsReady==true,device.mediaReady==true,device.photoReady==true,
              device.hasPhone,device.resetPending != true,device.archiveError != true,
              device.archiveComplete==true || device.archiveAppend==true,
              let grant=device.snapshotGrant,let epoch=device.archiveEpoch else{return nil}
        self.grant=grant;self.epoch=epoch
    }
}

@MainActor final class ContactPortraits:ObservableObject {
    struct Key:Equatable {
        let scope:PortraitScope
        let room:String
        let priority:Bool
    }
    @Published private(set) var images=[String:NSImage]()
    private var scope:PortraitScope?
    private var visible=[UUID:Key]()
    private var due=[String:Date]()
    private var task:Task<Void,Never>?
    private var generation=UUID()
    private var lastSeen=Date.distantPast
    private var expiry:Task<Void,Never>?
    private var reader:(any MediaReader)?
    private var failures=0

    func heartbeat(_ device:Reply) {
        let next=PortraitScope(device)
        if scope != next {
            scope=next
            visible.removeAll()
            clear()
        }
        guard next != nil else{return}
        lastSeen=Date()
        if let reader {schedule(reader)}
    }
    private func expireIfStale() {
        if expiry==nil {
            expiry=Task{[weak self] in
                while !Task.isCancelled {
                    try? await Task.sleep(for:.seconds(1))
                    guard let self,!Task.isCancelled else{return}
                    if !self.fresh {
                        self.expiry=nil
                        self.clear()
                        return
                    }
                }
            }
        }
    }
    private var fresh:Bool {(0..<6).contains(Date().timeIntervalSince(lastSeen))}
    func picture(_ key:Key?)->NSImage? {
        guard let key,key.scope==scope,fresh else{return nil}
        return images[key.room]
    }
    private func clear() {
        generation=UUID()
        task?.cancel();task=nil
        expiry?.cancel();expiry=nil
        failures=0;due.removeAll()
        if !images.isEmpty {images.removeAll()}
    }
    func display(_ id:UUID,_ key:Key?,_ reader:any MediaReader) {
        visible[id]=key
        let rooms=Set(visible.values.map(\.room))
        due=due.filter{rooms.contains($0.key)}
        if images.keys.contains(where:{!rooms.contains($0)}) {images=images.filter{rooms.contains($0.key)}}
        if visible.isEmpty {
            self.reader=nil
            clear()
        } else if let key,key.scope==scope {
            self.reader=reader
            schedule(reader)
        }
    }
    private func schedule(_ reader:any MediaReader) {
        guard task==nil,let scope,fresh,!visible.isEmpty else{return}
        expireIfStale()
        let now=Date()
        guard visible.values.contains(where:{$0.scope==scope && (due[$0.room] ?? .distantPast)<=now}) else{return}
        let run=generation
        task=Task{[weak self] in
            try? await Task.sleep(for:.milliseconds(140))
            guard let self,!Task.isCancelled,self.generation==run else{return}
            await self.fetch(reader,run:run)
        }
    }
    private func fetch(_ reader:any MediaReader,run:UUID) async {
        guard let scope,run==generation else{return}
        defer {if run==generation {task=nil;schedule(reader)}}
        while fresh && !Task.isCancelled && run==generation {
            let keys=visible.values.filter{$0.scope==scope}
            if keys.isEmpty{return}
            var rooms=[String]()
            for key in keys.sorted(by:{$0.priority && !$1.priority}) {
                if rooms.count>=10 {break}
                if !rooms.contains(key.room) && (due[key.room] ?? .distantPast)<=Date() {rooms.append(key.room)}
            }
            // The normal status heartbeat schedules later refreshes. New
            // visible rows wake the reader immediately, even after a miss.
            if rooms.isEmpty {return}
            let token=UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
            var request=Command("phone.portraitQuery",text:rooms.joined(separator:","),phase:scope.grant,id:scope.epoch)
            request.transfer=token
            let issued=await reader.ask(request)
            var result:[PhonePortrait]?
            if issued.portraitState=="queued" {
                var poll=Command("phone.portraitRead",phase:scope.grant,id:scope.epoch)
                poll.transfer=token
                for _ in 0..<39 {
                    try? await Task.sleep(for:.milliseconds(400))
                    guard run==generation,fresh,!Task.isCancelled else{return}
                    let reply=await reader.ask(poll)
                    if reply.portraitState=="waiting"{continue}
                    if reply.error==nil,reply.portraitID==token,reply.portraitState=="ready" {result=reply.portraits}
                    break
                }
            }
            guard run==generation,fresh,!Task.isCancelled else{return}
            failures=result==nil ? min(4,failures+1):0
            var next=images
            for room in rooms where visible.values.contains(where:{$0.room==room && $0.scope==scope}) {
                if let data=result?.first(where:{$0.chat==room})?.bytes,data.count<=32768,let pic=NSImage(data:data) {
                    next[room]=pic;due[room]=Date().addingTimeInterval(300)
                } else {
                    next.removeValue(forKey:room)
                    due[room]=Date().addingTimeInterval(result==nil ? TimeInterval(4 << failures):90)
                }
            }
            if !next.isEmpty || !images.isEmpty {images=next}
        }
    }
}
