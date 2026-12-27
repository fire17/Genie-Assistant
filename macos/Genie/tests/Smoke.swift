import SwiftUI
import AppKit
import CryptoKit

private actor PortraitFixture:MediaReader {
    var batches=[[String]]()
    let jpg:Data
    init(_ jpg:Data){self.jpg=jpg}
    func ask(_ command:Command) async ->Reply {
        var r=Reply()
        if command.op=="phone.portraitQuery" {
            let rows=command.text!.components(separatedBy:",")
            precondition(!rows.isEmpty && rows.count<=10 && Set(rows).count==rows.count)
            batches.append(rows)
            r.portraitState="queued"
        }else {
            precondition(command.op=="phone.portraitRead")
            r.portraitState="ready";r.portraitID=command.transfer
            r.portraits=batches.last!.map{PhonePortrait(chat:$0,bytes:jpg)}
        }
        return r
    }
}

private actor MediaFixture:MediaReader {
    let key:PhotoSource
    let body:Data
    private var last:Command?
    private(set) var reads=0
    private var missingIndexes=0, missingPhotos=0
    private var nextIndex:Data?
    private(set) var queries=[String]()
    func interrupt(indexes:Int=0,photos:Int=0,next:Data?=nil) {
        missingIndexes=indexes;missingPhotos=photos;nextIndex=next
    }
    private var deliveredPiece=false
    private(set) var cancelledID:String?
    private var hold=false
    func pauseTransfers(){hold=true}
    init(_ key:PhotoSource,_ body:Data){self.key=key;self.body=body}
    func ask(_ command:Command) async -> Reply {
        var reply=Reply()
        if command.op=="phone.photoQuery" {
            precondition(command.id==key.room && command.phase==key.grant)
            queries.append(command.before ?? "index")
            if command.before==nil,missingIndexes>0 {missingIndexes-=1;return reply}
            if command.before != nil,missingPhotos>0 {missingPhotos-=1;return reply}
            last=command
            deliveredPiece=false
        }
        reply.photoRequest=last?.transfer
        reply.photoChat=key.room
        if command.op=="phone.photoQuery" {return reply}
        reply.snapshotGrant=key.grant
        if command.op=="phone.status" {
            reply.photoState="ready";reply.archiveEpoch=key.epoch
            reply.photoReady=true;reply.mediaReady=key.clips
            reply.mediaMaxBytes=key.maxClip
            if key.maxClip==PhotoSource.full,last?.before != nil,hold || !deliveredPiece {
                deliveredPiece=true
                reply.photoState="handed"
                reply.photoReceived=1<<20
            }
        } else if command.op=="phone.photoCancel" {
            cancelledID=command.before
        } else if command.op=="phone.photoRead" {
            precondition(command.transfer==last?.transfer && command.before==last?.before)
            reads+=1
            if key.maxClip==PhotoSource.full,command.before != nil {
                reply.bytes=Data(repeating:9,count:3900000);reply.mime="video/mp4"
            } else {reply.bytes=command.before==nil ? (nextIndex ?? body):Data([1,2,3])}
        }
        return reply
    }
}

// Only local history queries are allowed, never a provider send or phone request.
private actor LocalMediaFixture:MediaReader {
    private var reads=0
    func ask(_ command:Command) async ->Reply {
        precondition(command.op=="thread" && command.jid=="77@lid")
        reads+=1
        if reads==1 {
            precondition(command.phase=="sync" && command.before==nil)
            let batch=(0..<80).map{i in
                Post(id:"local.\(i)",mine:false,text:"",kind:i==1 ? "photo":"notice",at:Double(10+i),thumbRev:i==1 ? "rev":nil)
            }
            return Reply(messages:Array(batch.reversed()),more:true)
        }
        if reads==2 {
            precondition(command.phase=="page" && command.before=="local.0")
            let note=Post(id:"note",mine:false,text:"",kind:"audio",at:9,thumbRev:"note-r")
            let hidden=Post(id:"removed",mine:false,text:"",kind:"deleted",at:7)
            let clip=Post(id:"film",mine:false,text:"",kind:"video",at:6,thumbRev:"vid-r")
            return Reply(messages:[note,note,hidden,clip],more:false)
        }
        precondition(reads==3 && command.phase=="sync")
        return Reply(messages:[],more:false)
    }
}

@main struct Smoke {
    @MainActor static func main() {
        let app = NSApplication.shared
        app.setActivationPolicy(.prohibited)
        app.finishLaunching()
        let waReply=try! JSONDecoder().decode(Reply.self,from:Data(#"{"linked":true,"phase":"online","account":"wa-owner","rev":4}"#.utf8))
        precondition(waReply.account=="wa-owner" && waReply.genieProfile==nil)
        let localReply=try! JSONDecoder().decode(Reply.self,from:Data(#"{"genieProfile":{"id":"owner","revision":1,"fields":{"name":"Example"}}}"#.utf8))
        precondition(localReply.account==nil && localReply.genieProfile?.name=="Example")
        let g = Genie()
        let target = URL(fileURLWithPath:CommandLine.arguments[1])
        let targetFolder=target
        var sdkReady=false
        Task {
            let runtime=TelegramRuntime()
            do {
                try await runtime.start(sdk:target.appendingPathComponent("Telegram.js"))
                let idle=await runtime.ask("status")
                let denied=await runtime.ask("send",["jid":"unknown","text":"synthetic"])
                let closed=await runtime.close()
                sdkReady=idle.state=="idle" && denied.error != nil && closed
            }catch{print("WebKit did not start")}
        }
        let deadline=Date().addingTimeInterval(12)
        while !sdkReady && Date()<deadline{RunLoop.current.run(until:.init(timeIntervalSinceNow:0.05))}
        print("Telegram WebKit boot",sdkReady)
        let frame = CGRect(x:0,y:0,width:1024,height:680)
        let window = NSWindow(contentRect:frame,styleMask:[.borderless],backing:.buffered,defer:false)
        window.setFrameOrigin(NSPoint(x:-20000,y:-20000))
        window.sharingType = .none
        let screen = NSHostingView(rootView:DesktopView(g:g))
        screen.frame = frame
        window.contentView = screen
        func render(_ name:String) {
            screen.layoutSubtreeIfNeeded()
            RunLoop.current.run(until:.init(timeIntervalSinceNow:0.12))
            screen.layoutSubtreeIfNeeded()
            RunLoop.current.run(until:.init(timeIntervalSinceNow:0.48))
            screen.layoutSubtreeIfNeeded()
            let bitmap = screen.bitmapImageRepForCachingDisplay(in:screen.bounds)!
            screen.cacheDisplay(in:screen.bounds,to:bitmap)
            try! bitmap.representation(using:.png,properties:[:])!.write(to:target.appendingPathComponent(name+".png"))
        }
        g.hebrew = false
        render("welcome")
        g.hebrew = true
        window.setContentSize(.init(width:825,height:590))
        render("welcome-he")
        g.panel = .account
        render("create")
        g.device=Reply(offer:ProposedIdentity(id:String(repeating:"a",count:32),name:"דוגמה",ticket:"fixture"),paired:true)
        render("enroll")
        g.device=Reply(genieProfile:Profile(id:String(repeating:"b",count:32),revision:4,fields:["name":"דוגמה","main.telegram":"1","dot.telegram":"1"]),sharing:true,lastSync:Date().timeIntervalSince1970-37,paired:true)
        render("account")
        let exported=try! Recovery.seal(g.device.genieProfile!)
        let plain=try! Recovery.open(exported.0,with:exported.1)
        let restored=try! JSONDecoder().decode(Profile.self,from:plain)
        precondition(restored.name=="דוגמה" && restored.id==g.device.genieProfile!.id)
        precondition((try? Recovery.open(exported.0,with:Data(repeating:0,count:32).base64EncodedString()))==nil)
        var broken=exported.0
        broken[broken.count-1] ^= 1
        precondition((try? Recovery.open(broken,with:exported.1))==nil)
        g.panel = .recovery
        render("recovery")
        g.panel = .gmail
        render("gmail")
        g.panel = .devices
        render("devices")
        g.linkRestore = .locked
        render("restore-locked")
        g.linkRestore = .idle
        let current=Date()
        let phone=DirectoryDevice(id:"fixture-1",kind:"android",name:"Work phone",
            lastSeen:Int64(current.timeIntervalSince1970*1000),primary:true,services:[
                DirectoryService(id:"whatsapp",state:"active",account:"Work"),
                DirectoryService(id:"sms",state:"dependent")
            ])
        let earlier=DirectoryDevice(id:"fixture-2",kind:"iphone",name:"Personal",
            lastSeen:phone.lastSeen-90000,primary:false,services:[DirectoryService(id:"telegram",state:"active")])
        precondition(phone.fresh(at:current) && !earlier.fresh(at:current) && !phone.fresh(at:current.addingTimeInterval(46)))
        g.directoryApproved=true
        g.device.devices=[phone,earlier]
        g.device.hasPrimary=true
        g.device.active=true
        g.whatsappOwner="PRIVATE_FIXTURE"
        g.directoryID=String(repeating:"a",count:32)
        g.linked=true;g.phase="offline"
        g.mailPhase="ready"
        g.telegramPhase="ready"
        precondition(g.macServices.map(\.state)==["offline","active","offline"])
        g.lastMailSuccess=Date();g.phase="online"
        precondition(g.macServices.allSatisfy{$0.state=="active"})
        let command=g.directoryCommand()
        precondition(command.op=="phone.directory" && g.linkedDevices.count==2 && g.device.hasPhone)
        let report=String(decoding:command.bytes!,as:UTF8.self)
        precondition(!report.contains("PRIVATE_FIXTURE") && !report.contains("fixture-1"))
        g.codexLogin = .signedIn
        precondition(g.directoryCommand().bytes.map{!String(decoding:$0,as:UTF8.self).contains("codex")} == true)
        precondition(!MacCodex.trusted(URL(fileURLWithPath:"/usr/bin/true")))
        let full=DirectoryDevice(id:"fixture-3",kind:"android",name:"Personal",lastSeen:phone.lastSeen,primary:false,
            services:[DirectoryService(id:"whatsapp",state:"active"),DirectoryService(id:"telegram",state:"syncing"),
                      DirectoryService(id:"gmail",state:"active")])
        var retry=LinkRetry()
        precondition(!retry.due(paired:false,listening:false,now:current))
        precondition(retry.due(paired:true,listening:false,now:current))
        precondition(!retry.due(paired:true,listening:false,now:current.addingTimeInterval(4)))
        precondition(retry.due(paired:true,listening:false,now:current.addingTimeInterval(5)))
        precondition(!retry.due(paired:true,listening:false,now:current.addingTimeInterval(14)))
        retry.suspend()
        precondition(!retry.due(paired:true,listening:false,now:current.addingTimeInterval(600)))
        precondition(!retry.due(paired:true,listening:true,now:current) && retry.failures==0)
        precondition(g.setup(at:current).actions.isEmpty && g.setup(at:current).hasSIM)
        precondition(g.setup(at:current.addingTimeInterval(60)).hasSIM==false)
        g.whatsappOwner=String(repeating:"a",count:64)
        g.selfCheck = .confirming(g.whatsappOwner!,g.checkText)
        render("self-he")
        g.selfCheck = .accepted
        render("self-ack")
        g.selfCheck = .idle
        render("directory-he")
        g.hebrew=false;render("directory-en")
        g.device.hasPrimary=false
        precondition(!g.device.hasPhone && g.device.paired==true)
        g.hebrew=true;g.telegramPhase="idle";g.mailPhase="idle";g.whatsappOwner=nil

        g.panel=nil;g.linked=false;g.phase="idle"
        precondition(g.setup(at:current).actions==["whatsapp"])
        let noReport=DirectoryDevice(id:"fixture-4",kind:"android",name:"Phone",lastSeen:phone.lastSeen,primary:true,services:[])
        precondition(PhoneSetup(devices:[noReport],local:g.macServices,now:current).waiting)
        precondition(!PhoneSetup(devices:[noReport],local:g.macServices,now:current.addingTimeInterval(50)).waiting)
        g.device.devices=[phone,earlier,full]
        precondition(g.setup(at:current).actions==["whatsapp","telegram","gmail"])
        let offline=g.setup(at:current.addingTimeInterval(50))
        precondition(offline.fromLastReport && offline.actions==["whatsapp","telegram","gmail"])
        precondition(!g.setup(at:current).fromLastReport)
        g.directoryApproved=false
        precondition(g.setup(at:current).actions.isEmpty)
        g.directoryApproved=true
        g.telegramPhase="connecting";g.mailPhase="waiting";g.phase="qr"
        precondition(g.setup(at:current).actions.isEmpty)
        g.telegramPhase="idle";g.mailPhase="idle";g.phase="idle"
        g.device.hasPrimary=true
        precondition(!g.pollWhatsApp || !g.stateConfirmed)
        precondition(g.panel==nil && g.phase=="idle" && g.telegramPhase=="idle")
        var backoff=StateReadRetry()
        backoff.failed(now:current)
        precondition(backoff.after==current.addingTimeInterval(2))
        for _ in 1...20 {backoff.failed(now:current)}
        precondition(backoff.after==current.addingTimeInterval(60))
        let ack=Reply(id:"accepted",cached:true,account:"fixture")
        precondition(SelfCheck.receipt(ack,expected:"other") == .unconfirmed)
        precondition(SelfCheck.receipt(ack,expected:"fixture") == .accepted)
        precondition(SelfCheck.receipt(Reply(account:"fixture"),expected:"fixture") == .unconfirmed)
        precondition(SelfCheck.receipt(Reply(id:"x",cached:false,account:"fixture"),expected:"fixture") == .cachePending)
        render("setup-he")
        g.hebrew=false;render("setup-en")
        let grant=String(repeating:"f",count:32)
        let otherGrant=String(repeating:"e",count:32)
        let owner=String(repeating:"0",count:64)
        let native=Chat(jid:"77@lid",name:"Maya")
        let id=Genie.phoneRoute(owner:owner,jid:native.id)
        let opaque=String(id.dropFirst("phone.whatsapp.".count))
        let body=Data("""
        {"v":1,"grant":"\(grant)","chats":[
          {"id":"\(opaque)","source":"whatsapp","name":"מאיה","at":36000000,"unread":1,"pinned":true,"archived":false,"fav":false,
          "messages":[{"id":"b","text":"נהדר, נתראה שם!","mine":true,"at":36000000},{"id":"a","text":"ניפגש בגינה בעשר?","mine":false,"at":35900000}]},
          {"id":"next","source":"whatsapp","name":"Garden club","at":37000000,"unread":4,"pinned":false,"archived":false,"fav":true,
           "messages":[{"id":"b","text":"Bring the seedlings","sender":"Maya","mine":false,"at":37000000}]}
        ]}
        """.utf8)
        let copy=try! PhoneInbox.decode(body,grant:grant,at:current)
        let tail=Data("""
        {"v":1,"grant":"\(grant)","chats":[
            {"id":"tail","source":"whatsapp","name":"Group","at":100,"group":true,"unread":3,"pinned":false,"archived":false,"fav":false,
             "preview":{"kind":"other","at":202,"mine":true},
             "messages":[{"id":"z","text":"First","at":200,"mine":false,"order":1},{"id":"a","text":"Last","at":200,"mine":true,"order":2}]},
            {"id":"old","source":"whatsapp","name":"Old","at":100,"unread":0,"pinned":false,"archived":false,"fav":false,
             "preview":{"kind":"photo","at":101,"mine":true},
             "messages":[{"id":"y","text":"Newer","at":201,"mine":true}]}
        ]}
        """.utf8)
        do {
            let waiting=Genie()
            waiting.panel=nil;waiting.device.paired=true;waiting.device.snapshotGrant=grant
            waiting.selectChannel("whatsapp")
            precondition(waiting.source=="whatsapp" && waiting.panel==nil && waiting.qr==nil)
            waiting.device.snapshotGrant=nil
            waiting.selectChannel("whatsapp")
            precondition(waiting.panel == .devices && waiting.qr==nil)
            precondition(!WhatsAppApp.trusted(URL(fileURLWithPath:"/usr/bin/true")))
        }
        let media=try! PhoneInbox.decode(tail,grant:grant,at:current)
        do {
            let client=Genie()
            client.panel=nil;client.device.snapshotGrant=grant;client.inboxGrant=grant
            client.history.epoch="before";client.device.archiveEpoch="after"
            client.applyInbox(media);client.selectChannel("whatsapp");client.filter = .groups
            client.show(media.rows[0])
            client.beginHistory("after",empty:true)
            precondition(client.selected==nil && client.recent.isEmpty && client.phoneInbox.rows.isEmpty)
            precondition(client.source=="whatsapp" && client.filter == .groups)
            client.applyInbox(copy,preserveThread:true)
            precondition(client.selected==nil)
            var fresh=media
            fresh.posts[fresh.rows[0].id]=[Post(id:"fresh",mine:false,text:"New",kind:"text",at:205)]
            client.applyInbox(fresh,preserveThread:true)
            precondition(client.selected?.id==fresh.rows[0].id && client.posts.map(\.id)==["fresh"])
            client.device.archiveEpoch="again"
            client.beginHistory("again",empty:true)
            client.setTab(.saved)
            client.applyInbox(media,preserveThread:true)
            precondition(client.selected==nil && client.tab == .saved)
            client.setTab(.chats);client.show(media.rows[0])
            client.device.archiveEpoch="search"
            client.beginHistory("search",empty:false)
            client.query="Group"
            client.applyInbox(media,preserveThread:true)
            precondition(client.selected==nil && client.history.resumeRoom==nil)
            client.query="";client.show(media.rows[0])
            client.beginHistory("different",empty:false)
            client.device.archiveEpoch="different";client.device.snapshotGrant=otherGrant
            client.applyInbox(media,preserveThread:true)
            precondition(client.selected==nil && client.history.resumeRoom==nil)
        }
        let sidebar=Genie()
        sidebar.applyInbox(media)
        sidebar.selectChannel("whatsapp")
        precondition(sidebar.source=="whatsapp" && sidebar.activeSources==["main","whatsapp"])
        precondition(sidebar.visible.map(\.at)==[202,201] && sidebar.visible.map(\.kind)==["other","text"])
        precondition(sidebar.visible.last?.text=="Newer" && sidebar.visible[0].text.isEmpty)
        precondition(media.posts[media.rows[0].id]?.map(\.id)==["z","a"])
        sidebar.filter = .groups
        precondition(sidebar.visible.map(\.id)==["phone.whatsapp.tail"])
        sidebar.selectChannel("main")
        precondition(sidebar.filter == .all && sidebar.visible.count==2 && !sidebar.showDot("whatsapp"))
        precondition((try? PhoneInbox.decode(body,grant:otherGrant,at:current))==nil)
        let duplicate=String(decoding:body,as:UTF8.self).replacingOccurrences(of:"next",with:opaque)
        precondition((try? PhoneInbox.decode(Data(duplicate.utf8),grant:grant,at:current))==nil)
        // A grant or privacy generation change invalidates all in-flight pages.
        let valid=Reply(snapshotGrant:grant,archiveRev:"1",archiveEpoch:"A",bytes:body)
        precondition((try? ChatHistory.page(reply:valid,grant:grant,epoch:"A",at:current)) != nil)
        precondition((try? ChatHistory.page(reply:valid,grant:grant,epoch:"B",at:current)) == nil)
        precondition((try? ChatHistory.page(reply:valid,grant:otherGrant,epoch:"A",at:current)) == nil)
        var pages=ChatHistory()
        var first=copy
        first.rows.removeLast();first.more=true;first.next="1"
        try! pages.acceptList(first,offset:0,rev:"1")
        precondition(pages.more==1 && pages.list.rows.count==1)
        precondition((try? pages.acceptList(copy,offset:1,rev:"2"))==nil)
        try! pages.acceptList(copy,offset:1,rev:"1")
        precondition(pages.more==nil && pages.list.rows.count==2)
        first.next="0"
        precondition((try? pages.acceptList(first,offset:0,rev:"1"))==nil)
        first.next="a"
        let older=try! ChatHistory.thread(first,id:id,before:"b",existing:[copy.posts[id]!.last!])
        precondition(older.map(\.id)==["a","b"])
        let head=Array(older.suffix(1))
        let keep=ChatHistory.reconcile(current:older,incoming:head,atHead:true,previous:nil,next:"b")
        precondition(keep.posts.map(\.id)==["a","b"] && keep.cursor==nil)
        let middle=ChatHistory.reconcile(current:older,incoming:head,atHead:true,previous:"a",next:"b")
        precondition(middle.posts.count==2 && middle.cursor=="a")
        let reset=ChatHistory.reconcile(current:older,incoming:head,atHead:false,previous:nil,next:nil)
        precondition(reset.posts.count==1 && reset.cursor==nil)
        precondition((try? ChatHistory.thread(first,id:id,before:"a",existing:older))==nil)
        precondition((try? ChatHistory.thread(first,id:"other",before:nil,existing:[]))==nil)
        try! pages.acceptList(PhoneInbox(),offset:0,rev:"3")
        precondition(pages.list.rows.isEmpty && pages.list.posts.isEmpty)
        var persistence=false
        Task {
            let key=SymmetricKey(size:.bits256)
            let store=PhoneInboxStore(folder:target,key:key)
            _=try! await store.replace(body,grant:grant)
            let restart=PhoneInboxStore(folder:target,key:key)
            let cached=try! await restart.read(grant:grant)
            precondition(cached.posts[id]?.map(\.id)==["a","b"])
            let denied=try? await restart.read(grant:otherGrant)
            precondition(denied==nil)
            let file=target.appendingPathComponent("phone-inbox.v1")
            var raw=try! Data(contentsOf:file)
            precondition(raw.range(of:Data("seedlings".utf8))==nil)
            raw[raw.count-1] ^= 1
            try! raw.write(to:file)
            let corrupt=try? await restart.read(grant:grant)
            precondition(corrupt==nil)
            try! await restart.remove()
            precondition(!FileManager.default.fileExists(atPath:file.path))
            persistence=true
        }
        let until=Date().addingTimeInterval(5)
        while !persistence && Date()<until {RunLoop.current.run(until:.init(timeIntervalSinceNow:0.05))}
        precondition(persistence)
        g.device.snapshotGrant=grant;g.inboxGrant=grant
        g.device.archiveCount=327;g.device.archiveMessages=10901;g.device.archiveComplete=false
        g.device.archiveRev="first";g.applyInbox(copy)
        var trace=TransferTrace()
        var sample=g.device
        sample.archiveEpoch="test-series"
        sample.archiveComplete=true
        trace.observe(previous:sample,current:sample,at:0)
        precondition(trace.points.isEmpty)
        var quickTrace=TransferTrace()
        quickTrace.observe(previous:sample,current:sample,pairedAt:1,at:2)
        precondition(quickTrace.finished && quickTrace.span==1 && quickTrace.added==10901)
        sample.archiveComplete=false
        for t in 1...250 {
            trace.observe(previous:sample,current:sample,at:Double(t))
            if t<60 || t>110 {sample.archiveMessages! += t%10}
        }
        sample.archiveComplete=true
        trace.observe(previous:sample,current:sample,at:251)
        precondition(trace.points.count<=96 && trace.span==250 && trace.finished && trace.added==sample.archiveMessages!-10901)
        trace.observe(previous:sample,current:sample,at:300)
        precondition(trace.span==250)
        for rtl in [true,false] {
            let plot=TransferPlot(trace:trace,hebrew:rtl).padding().frame(width:340)
                .background(Color(red:0.08,green:0.13,blue:0.23)).environment(\.colorScheme,.dark)
                .environment(\.layoutDirection,rtl ? .rightToLeft:.leftToRight)
            let image=ImageRenderer(content:plot)
            image.scale=2
            let png=NSBitmapImageRep(cgImage:image.cgImage!).representation(using:.png,properties:[:])!
            try! png.write(to:target.appendingPathComponent(rtl ? "progress-he.png":"progress-en.png"))
        }
        var next=sample
        next.snapshotGrant="new"
        trace.observe(previous:sample,current:next,at:301)
        precondition(trace.points.isEmpty)
        next.archiveComplete=false
        trace.observe(previous:next,current:next,at:302)
        trace.observe(previous:next,current:next,at:304)
        trace.observe(previous:next,current:next,at:308)
        precondition(trace.points.count==2 && trace.span==6 && trace.added==0)
        next.resetPending=true
        trace.observe(previous:next,current:next,at:309)
        precondition(trace.points.isEmpty)
        var preview=copy.rows[0]
        preview.text=copy.posts[preview.id]!.last!.text
        let originalPosts=g.phoneInbox.posts[preview.id]!
        g.phoneInbox.posts[preview.id]=[Post(id:"test",mine:true,text:preview.text,kind:"text",at:7100)]
        precondition(g.sentPreviewTime(preview)==7100)
        preview.draftPreview="draft"
        precondition(g.sentPreviewTime(preview)==nil)
        g.phoneInbox.posts[preview.id]=originalPosts
        var times=ImportTiming()
        times.observe(ready:true,done:true,at:1)
        precondition(times.first==nil)
        times.begin(at:3)
        times.renderedOutgoing(50,at:4)
        times.renderedOutgoing(25,at:6)
        precondition(times.sentPreview==1)
        times.renderedOutgoing(75,at:7)
        precondition(times.sentPreview==4)
        times.renderedOutgoing(Date().timeIntervalSince1970*1000+60000,at:9)
        precondition(times.sentPreview==4)
        times.observe(ready:true,done:false,at:4)
        times.observe(ready:true,done:true,at:16)
        times.observe(ready:true,done:true,at:30)
        precondition(times.first==1 && times.complete==13)
        times.begin(at:32)
        precondition(times.first==nil && times.complete==nil && times.sentPreview==nil)
        var awake=Reply(archiveRev:"page",archiveAt:12000,online:true)
        precondition(awake.receivingHistory(at:Date(timeIntervalSince1970:13)))
        precondition(!awake.receivingHistory(at:Date(timeIntervalSince1970:27)))
        awake.archiveComplete=true
        precondition(!awake.receivingHistory(at:Date(timeIntervalSince1970:13)))
        let reported=g.device
        precondition(HistoryMeter(reported).fraction==nil)
        g.device.online=true
        g.device.archiveAt=current.timeIntervalSince1970*1000
        g.device.archiveTotal=16001
        let progress=HistoryMeter(g.device,now:current)
        precondition(progress.saved==10901 && progress.remaining==5100 && progress.moving)
        precondition(progress.fraction==10901.0/16001)
        precondition(!HistoryMeter(g.device,now:current.addingTimeInterval(11)).moving)
        render("progress-en")
        g.hebrew=true;render("progress-he");g.hebrew=false
        g.device.archiveTotal=6
        precondition(HistoryMeter(g.device).fraction==nil)
        g.device.archiveTotal=10901
        precondition(!HistoryMeter(g.device).done)
        g.device.archiveComplete=true
        precondition(HistoryMeter(g.device).done && HistoryMeter(g.device).remaining==0)
        g.device=reported
        g.device.resetSupported=true;g.device.resetLease="one"
        g.device.archiveListRev="preview"
        precondition(g.device.listRevision=="preview")
        g.device.archiveRev="second"
        precondition(g.device.listRevision=="preview")
        g.device.archiveListRev=nil
        precondition(g.device.listRevision=="second")
        g.device.online=true
        precondition(g.syncInterval(foreground:true)==950 && g.syncInterval(foreground:false)==4000)
        let pairingTarget=g.device.resetTarget
        precondition(pairingTarget != nil && !g.canRestartPairing)
        g.panel = .devices
        precondition(g.canRestartPairing)
        render("reset-en")
        g.hebrew=true;render("reset-he")
        g.device.resetLease="changed"
        precondition(pairingTarget != g.device.resetTarget)
        g.device.resetSupported=false
        precondition(g.device.resetTarget==nil)
        g.device.resetSupported=true;g.device.resetPending=true
        precondition(g.device.resetTarget==nil && g.syncInterval(foreground:true)==500)
        render("reset-wait")
        g.device.resetPending=false
        g.device.devices=[full]
        precondition(g.device.resetTarget==nil)
        g.device=reported;g.panel=nil;g.hebrew=false
        render("sync-en")
        g.device.archiveComplete=true
        g.hebrew=true;render("saved-he");g.hebrew=false
        g.device.archiveRev=nil;g.device.archiveCount=nil;g.device.archiveMessages=nil;g.device.archiveComplete=nil
        g.device.online=false
        g.applyInbox(copy)
        precondition(g.visible.map(\.id)==[id,"phone.whatsapp.next"])
        g.query="בגינה"
        precondition(g.visible.map(\.id)==[id])
        g.openPhoneInbox()
        g.show(copy.rows[0])
        precondition(!g.canSend && g.recent.map(\.id)==["a","b"] && !g.loading)
        g.draft="no send";g.send();precondition(!g.sending && g.queued.isEmpty);g.draft=""
        let beforeStatus=g.device
        g.device.archiveComplete=true;g.device.online=true;g.device.archiveAt=current.timeIntervalSince1970*1000
        g.device.devices=[full]
        g.source="main"
        render("channels-en");g.hebrew=true;render("channels-he");g.hebrew=false
        g.source="phone"
        g.device=beforeStatus
        render("inbox-en")
        g.hebrew=true
        render("inbox-he")
        let beforeReply=g.device
        var phoneStatus=g.device
        phoneStatus.relayNonce=grant;phoneStatus.relayReady=true;phoneStatus.online=true
        g.device=phoneStatus;g.replyBox.update(phoneStatus)
        g.replyBox.edit("Hello",room:opaque,grant:grant)
        precondition(g.replyBox.permitted(phoneStatus))
        do {
            let remote=Genie()
            remote.device=phoneStatus;remote.inboxGrant=grant;remote.panel=nil
            remote.replyBox.update(phoneStatus);remote.applyInbox(copy)
            let room=copy.rows[0]
            remote.selected=room;remote.history.epoch=phoneStatus.archiveEpoch
            precondition(remote.route(for:room) == .phone)
            remote.replyBox.edit("Keep me",room:opaque,grant:grant)
            remote.device.relayReady=false;remote.replyBox.update(remote.device)
            precondition(remote.route(for:room) == .draft && remote.replyBox.drafts[opaque]=="Keep me")
            remote.device=phoneStatus;remote.replyBox.update(remote.device)
            precondition(remote.route(for:room) == .phone && remote.replyBox.attempt==nil)
            remote.history.epoch="stale"
            precondition(remote.route(for:room) == .draft)
        }
        var photoStatus=phoneStatus
        photoStatus.archiveEpoch="one";photoStatus.archiveComplete=false;photoStatus.photoReady=true
        precondition(PhotoSource(copy.rows[0],device:photoStatus)==nil)
        photoStatus.archiveComplete=true
        do {
            var status=photoStatus
            status.mediaReady=true
            precondition(PortraitScope(status)==nil)
            status.portraitsReady=true
            let scope=PortraitScope(status)!
            let store=ContactPortraits()
            let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:3,pixelsHigh:3,bitsPerSample:8,samplesPerPixel:3,hasAlpha:false,isPlanar:false,colorSpaceName:.deviceRGB,bytesPerRow:0,bitsPerPixel:0)!
            let reader=PortraitFixture(bitmap.representation(using:.jpeg,properties:[:])!)
            let slot=UUID(),second=UUID()
            let key=ContactPortraits.Key(scope:scope,room:opaque,priority:true)
            store.heartbeat(status)
            store.display(slot,key,reader);store.display(second,key,reader)
            func spin(_ ok:()->Bool){
                let end=Date().addingTimeInterval(3)
                while !ok() && Date()<end {RunLoop.current.run(until:.init(timeIntervalSinceNow:0.025))}
                precondition(ok())
            }
            spin{store.picture(key) != nil}
            store.display(second,nil,reader)
            precondition(store.picture(key) != nil)
            let next=ContactPortraits.Key(scope:scope,room:String(repeating:"8",count:64),priority:false)
            store.display(second,next,reader)
            spin{store.picture(next) != nil}
            store.display(slot,nil,reader)
            precondition(store.picture(key)==nil && store.picture(next) != nil)
            status.mediaReady=false;store.heartbeat(status)
            precondition(store.picture(next)==nil && PortraitScope(status)==nil)
        }
        let pictures=PhotoSource(copy.rows[0],device:photoStatus)!
        precondition(pictures.command("Query",grant).id==opaque)
        let item=#"{"id":"\#(opaque)","at":123,"mine":true}"#
        precondition(PhonePhoto.read(Data("[\(item)]".utf8))?.count==1)
        precondition(PhonePhoto.read(Data("[\(item),\(item)]".utf8))==nil)
        photoStatus.photoRequest=grant;photoStatus.photoChat=opaque;photoStatus.bytes=body
        precondition(pictures.bytes(photoStatus,grant)==body && pictures.bytes(photoStatus,otherGrant)==nil)
        do {
            var access=photoStatus
            access.mediaReady=true
            let fixture=Genie(),media=ConversationMedia()
            let row=copy.rows[0]
            fixture.inboxGrant=grant;fixture.panel=nil;fixture.device=access;fixture.selected=row
            let key=fixture.openMedia!
            fixture.device.photoReady=false
            precondition(fixture.openMedia==nil && media.needsStatus(row,current:nil))
            fixture.device=access
            let wire=Data("[\(item)]".utf8)
            let reader=MediaFixture(key,wire)
            var done=false
            Task { @MainActor in
                defer{done=true}
                await reader.interrupt(indexes:1)
                await media.load(fixture,source:key,reader:reader)
                precondition(!media.failed && media.items.count==1 && !media.needsStatus(row,current:key))
                let photo=media.items[0]
                await reader.interrupt(photos:1)
                let bytes=await media.photo(photo,fixture,source:key)
                let attempts=await reader.queries
                precondition(bytes==Data([1,2,3]) && attempts==["index","index",opaque,"index",opaque])
                // The original item is no longer visible on a second query.
                await reader.interrupt(photos:1,next:Data("[]".utf8))
                let removed=await media.photo(photo,fixture,source:key)
                let afterRemoval=await reader.queries
                precondition(removed==nil && media.items.isEmpty && !media.failed && afterRemoval==attempts+[opaque,"index"])
                let unavailable=MediaFixture(key,wire)
                await unavailable.interrupt(indexes:3)
                await media.load(fixture,source:key,reader:unavailable)
                let missed=await unavailable.queries
                precondition(missed==["index","index"] && media.needsStatus(row,current:key) && media.failed)
                let empty=MediaFixture(key,Data("[]".utf8))
                await media.load(fixture,source:key,reader:empty)
                let successful=await empty.queries
                precondition(successful==["index"] && !media.failed && !media.needsStatus(row,current:key))
                let revoked=MediaFixture(key,wire)
                await media.load(fixture,source:key,reader:revoked)
                await revoked.interrupt(photos:1)
                let recheck=Task {await media.photo(photo,fixture,source:key)}
                for _ in 0..<30 {
                    if await revoked.queries.count==2 {break}
                    try? await Task.sleep(for:.milliseconds(5))
                }
                fixture.device.snapshotGrant=otherGrant
                let stale=await recheck.value
                let stopped=await revoked.queries
                precondition(stale==nil && stopped==["index",opaque])
            }
            let end=Date().addingTimeInterval(6)
            while !done && Date()<end {RunLoop.current.run(until:.init(timeIntervalSinceNow:0.025))}
            precondition(done)
        }
        do {
            var permission=photoStatus
            permission.mediaReady=true
            let fixture=Genie()
            fixture.inboxGrant=grant;fixture.panel=nil;fixture.device=permission;fixture.selected=copy.rows[0]
            guard let src=fixture.openMedia else {fatalError("missing source")}
            let media=ConversationMedia()
            let wire=Data("""
            [{"id":"\(opaque)","at":234,"mine":false,"kind":"photo"},
             {"id":"\(owner)","at":234,"mine":true,"kind":"photo"},
             {"id":"\(String(repeating:"a",count:64))","at":123,"mine":false,"kind":"voice","size":21,"seconds":2},
             {"id":"\(String(repeating:"b",count:64))","at":235,"mine":true,"kind":"video","post":"\(owner)","size":3900000}]
            """.utf8)
            let reader=MediaFixture(src,wire)
            var mediaDone=false
            Task {
                defer{mediaDone=true}
                await media.load(fixture,source:src,reader:reader)
                let afterIndex=await reader.reads
                precondition(afterIndex==1 && media.items.count==4)
                let rows=media.timeline([],current:src)
                precondition(rows.map(\.post.kind)==["voice","photo","photo","video"])
                precondition(Set(rows.map(\.id)).count==4)
                let nativeVideo=Post(id:owner,mine:true,text:"",kind:"video",at:235)
                precondition(media.timeline([DisplayPost(post:nativeVideo,channel:"phone",secondary:false)],current:src).count==4)
                let result=await media.read(media.items[1],fixture,source:src)
                precondition(result?.bytes==Data([1,2,3]))
                let movie=media.items[0]
                precondition(movie.type=="video" && !src.accepts(movie))
                let refused=await media.read(movie,fixture,source:src)
                precondition(refused==nil)
                var capable=permission
                capable.mediaMaxBytes=16<<20
                fixture.device=capable
                let upgraded=fixture.openMedia!
                precondition(upgraded != src && upgraded.accepts(movie))
                let pipeline=MediaFixture(upgraded,wire)
                await media.load(fixture,source:upgraded,reader:pipeline)
                var forged=capable
                forged.bytes=Data(repeating:0,count:3900000);forged.mime="audio/ogg"
                precondition(upgraded.bytes(forged,grant,item:movie)==nil)
                forged.mime="video/mp4"
                precondition(upgraded.bytes(forged,grant,item:movie)?.count==3900000)
                precondition(upgraded.bytes(forged,grant,item:media.items[1])==nil)
                forged.mediaMaxBytes=Int.max
                precondition(PhotoSource.limit(forged)==PhotoSource.legacy)
                let read=Task {await media.read(movie,fixture,source:upgraded)}
                for _ in 0..<40 where media.progress==nil {try? await Task.sleep(for:.milliseconds(5))}
                precondition(media.progress?.id==movie.id && (media.progress?.fraction ?? 0)>0)
                var appending=capable
                appending.archiveComplete=false;appending.archiveAppend=true
                fixture.device=appending
                precondition(fixture.openMedia==upgraded)
                let refresh=Task{await media.refresh(fixture,source:upgraded)}
                let loaded=await read.value
                await refresh.value
                precondition(loaded?.bytes.count==3900000 && media.progress==nil)
                precondition(media.items.count==4 && media.source==upgraded && !media.failed)
                fixture.device.archiveAppend=false
                precondition(fixture.openMedia==nil)
                fixture.device=capable
                await pipeline.pauseTransfers()
                let stopped=Task {await media.read(movie,fixture,source:upgraded)}
                for _ in 0..<40 where media.progress==nil {try? await Task.sleep(for:.milliseconds(5))}
                stopped.cancel()
                let ignored=await stopped.value
                for _ in 0..<40 {
                    if await pipeline.cancelledID != nil {break}
                    try? await Task.sleep(for:.milliseconds(5))
                }
                let cancelledID=await pipeline.cancelledID
                precondition(cancelledID==movie.id && ignored==nil && media.progress==nil)
                fixture.device=permission
                await media.load(fixture,source:src,reader:reader)
                fixture.device.photoReady=false
                let stale=await media.read(media.items[1],fixture,source:src)
                precondition(stale==nil && media.timeline([],current:fixture.openMedia).isEmpty)
                fixture.device=permission;fixture.mediaHeartbeat = .distantPast
                precondition(fixture.openMedia==nil)
                fixture.device=permission;fixture.device.snapshotGrant=otherGrant
                precondition(fixture.openMedia==nil)
                media.reset()
                precondition(media.items.isEmpty && media.source==nil)
                precondition(VoiceNote.caf(Data("OggS".utf8))==nil)
            }
            let end=Date().addingTimeInterval(3)
            while !mediaDone && Date()<end {RunLoop.current.run(until:.init(timeIntervalSinceNow:0.025))}
            precondition(mediaDone)
        }
        g.device=photoStatus
        g.replyBox.update(photoStatus)
        g.replyBox.edit("Hello",room:opaque,grant:grant)
        render("reply-he")
        g.device=phoneStatus;g.replyBox.update(phoneStatus);g.replyBox.edit("Hello",room:opaque,grant:grant)
        do {
            let packet=String(decoding:body,as:UTF8.self).replacingOccurrences(of:"מאיה\"",with:"Note to self\",\"group\":false,\"isSelf\":true")
            let note=try! PhoneInbox.decode(Data(packet.utf8),grant:grant,at:current).rows[0]
            var box=g.replyBox
            precondition(note.ownPhoneConversation && !copy.rows[0].ownPhoneConversation)
            precondition(box.begin(phoneStatus,row:note)?.before=="self")
            let invalid=packet.replacingOccurrences(of:"\"group\":false",with:"\"group\":true")
            precondition((try? PhoneInbox.decode(Data(invalid.utf8),grant:grant,at:current))==nil)
            let account=Genie()
            account.device=phoneStatus;account.replyBox=g.replyBox;account.history.epoch=phoneStatus.archiveEpoch
            account.panel=nil;account.linked=true;account.selected=note;account.phase="online";account.whatsappOwner=owner
            var direct=native;direct.at=note.at+1
            account.inboxGrant=grant;account.rows=[direct];account.phoneInbox=copy
            account.phoneInbox.rows=[note];account.query="פתק לעצמי"
            precondition(account.preferredInbox(for:"whatsapp").map(\.id)==[note.id])
            precondition(account.route(for:note) == .phone && account.activeDestination(note)==nil)
            precondition(account.route(for:copy.rows[0]) == .draft && account.activeDestination(copy.rows[0])==nil)
            account.device.relayReady=false
            precondition(account.route(for:note) == .draft)
        }
        var testBox=g.replyBox
        let outbound=testBox.begin(phoneStatus,row:copy.rows[0])
        precondition(outbound?.transfer==grant && outbound?.phase==grant && outbound?.id==opaque && outbound?.jid==nil)
        precondition(testBox.begin(phoneStatus,row:copy.rows[0])==nil)
        var unknown=testBox
        unknown.resolve(Reply(error:"unavailable"),nonce:grant)
        precondition(unknown.drafts[opaque]==nil && unknown.attempt?.state=="unknown" && !unknown.permitted(phoneStatus))
        testBox.edit("New draft",room:opaque,grant:grant)
        phoneStatus.relayID=grant;phoneStatus.relayState="sent";phoneStatus.relayChat=opaque
        testBox.update(phoneStatus)
        precondition(!testBox.busy && testBox.drafts[opaque]=="New draft")
        phoneStatus.snapshotGrant=otherGrant
        testBox.update(phoneStatus)
        precondition(testBox.drafts.isEmpty && testBox.attempt==nil)
        g.device=beforeReply;g.replyBox=PhoneReplyBox()
        g.linked=true;g.whatsappOwner=String(repeating:"a",count:64);g.rows=[native]
        g.source="main";precondition(g.visible.count==3 && g.localThreads.isEmpty)
        g.whatsappOwner=owner
        precondition(g.visible.count==2 && g.localThreads[id]?.jid==native.jid)
        precondition(g.localRoute(for:copy.rows[0])?.jid==native.jid)
        do {
            let fixture=Genie(), reader=LocalMediaFixture()
            var restricted=native
            restricted.writable=false
            fixture.panel=nil;fixture.phase="online";fixture.linked=true
            fixture.whatsappOwner=owner;fixture.inboxGrant=grant;fixture.device=beforeReply
            fixture.device.online=false;fixture.device.photoReady=false
            fixture.history.epoch=fixture.device.archiveEpoch
            fixture.applyInbox(copy);fixture.rows=[restricted]
            let row=copy.rows[0]
            fixture.selected=row
            var done=false
            Task { @MainActor in
                defer {done=true}
                guard let local=fixture.localReadTarget(row) else {fatalError("missing read-only route")}
                precondition(fixture.destination(row)==nil && fixture.route(for:row) == .draft && fixture.openMedia==nil)
                fixture.replyBox.update(fixture.device)
                fixture.replyBox.edit("Draft",room:opaque,grant:grant)
                fixture.sendOnMac(row,to:local)
                precondition(!fixture.sending && fixture.replyBox.drafts[opaque]=="Draft")
                await fixture.findLocalThread(row,reader:reader)
                precondition(fixture.hasHistory && fixture.posts.map(\.kind)==["photo"])
                await fixture.findLocalThread(row,older:true,reader:reader)
                let posts=fixture.posts
                precondition(!fixture.hasHistory && posts.map(\.kind)==["video","audio","photo"])
                precondition(posts.allSatisfy{fixture.nativeMediaTarget($0)?.0==native.jid})
                var stale=posts[0];stale.thumbRev="old";precondition(fixture.nativeMediaTarget(stale)==nil)
                fixture.device.resetPending=true;precondition(fixture.posts.isEmpty && fixture.nativeMediaTarget(posts[0])==nil)
                fixture.device.resetPending=false;fixture.device.snapshotGrant=otherGrant
                precondition(fixture.posts.isEmpty && fixture.nativeMediaTarget(posts[0])==nil)
                fixture.device.snapshotGrant=grant;fixture.device.archiveEpoch="changed"
                precondition(fixture.nativeMediaTarget(posts[0])==nil)
                fixture.device.archiveEpoch=fixture.history.epoch
                await fixture.findLocalThread(row,reader:reader)
                precondition(fixture.posts.isEmpty && fixture.nativeMediaTarget(posts[0])==nil)
                fixture.whatsappOwner=String(repeating:"c",count:64)
                precondition(fixture.localReadTarget(row)==nil && fixture.destination(row)==nil)
            }
            let end=Date().addingTimeInterval(3)
            while !done && Date()<end {RunLoop.current.run(until:.init(timeIntervalSinceNow:0.025))}
            precondition(done)
        }
        // The phone is offline, no relay permission, and the matching
        // Mac provider is online. The copy itself stays read-only.
        do {
            let oldPhase=g.phase
            let oldHistory=g.history
            g.history=ChatHistory();g.device.archiveEpoch=nil;g.device.online=false
            g.phase="online";g.replyBox.update(g.device)
            let row=copy.rows[0]
            guard let target=g.activeDestination(row) else {fatalError("no independent reply")}
            precondition(!g.replyBox.permitted(g.device) && !g.canTransmit)
            precondition(g.route(for:row) == .direct(target))
            g.phase="offline";g.device.relayReady=true;g.device.relayNonce=grant;g.device.online=true
            g.replyBox.update(g.device)
            precondition(g.route(for:row) == .phone)
            g.device.relayReady=false;g.device.online=false;g.replyBox.update(g.device)
            precondition(g.route(for:row) == .draft)
            g.phase="online"
            precondition(target.matches(Reply(chats:[native],account:owner)))
            precondition(!target.matches(Reply(chats:[native],account:"other")))
            precondition(!target.matches(Reply(chats:[Chat(jid:"88@lid",name:native.name)],account:owner)))
            let latest=Post(id:"x",mine:true,text:"מהמק",kind:"text",at:36001000)
            g.macTail.accept([latest,latest],for:target)
            g.macTail.acknowledge(latest,for:target)
            precondition(g.posts.count==3 && g.posts.last?.text==latest.text)
            let merged=g.posts
            precondition(g.macTail.joined(merged,for:target).count==3)
            g.replyBox.edit("שלום",room:opaque,grant:grant)
            render("direct-reply-he");g.hebrew=false;render("direct-reply-en");g.hebrew=true
            let fixtureImage=try! Data(contentsOf:targetFolder.appendingPathComponent("Brand.png"))
            let photo=Post(id:"pic1",mine:false,text:"",kind:"photo",at:36002000,originalID:"image",thumbRev:"local",localPhoto:fixtureImage)
            let note=Post(id:"clip1",mine:true,text:"",kind:"audio",at:36003000,originalID:"voice",thumbRev:"local",size:4308)
            let film=Post(id:"clip2",mine:false,text:"",kind:"video",at:36004000,originalID:"movie",thumbRev:"local",size:1048576)
            g.macTail.items=[photo,note,film]
            precondition(g.posts.suffix(3).map(\.kind)==["photo","audio","video"])
            render("inline-media-he");g.hebrew=false;render("inline-media-en");g.hebrew=true
            g.macTail.accept([Post(id:"x",mine:true,text:"removed",kind:"deleted",at:36001000)],for:target)
            precondition(g.posts.count==2)
            g.device.resetPending=true;g.sendOnMac(row,to:target);precondition(!g.sending)
            g.device=beforeReply;g.device.archiveEpoch=nil;g.device.snapshotGrant=otherGrant
            precondition(g.activeDestination(row)==nil)
            g.device.snapshotGrant=grant;g.device.archiveEpoch="rotated"
            precondition(g.destination(row)==nil)
            g.device.archiveEpoch=nil;g.panel = .devices
            g.sendOnMac(row,to:target);precondition(!g.sending);g.panel=nil
            g.phase="offline";precondition(g.activeDestination(row)==nil)
            let stamp=g.selectionID
            g.whatsappOwner=String(repeating:"a",count:64)
            precondition(g.selectionID != stamp && g.destination(row)==nil)
            g.whatsappOwner=owner;g.device=beforeReply;g.phase=oldPhase
            g.history=oldHistory;g.replyBox=PhoneReplyBox()
        }
        precondition(g.visible.contains(where:{$0.id==id}))
        g.source="whatsapp";precondition(g.visible.count==2)
        g.rows[0].at=38000000
        precondition(g.visible.count==2 && g.visible.contains(where:{$0.id==native.id}))
        g.rows=[native]
        g.source="phone";precondition(g.visible.count==2)
        let scoped=Genie()
        scoped.device.genieProfile=Profile(id:"scope",revision:1,fields:["unified":"1","main.telegram":"1","dot.whatsapp":"1","row:main:wa:"+owner+":"+native.jid:"0","row:archive:wa:"+owner+":"+native.jid:"1"])
        scoped.linked=true;scoped.whatsappOwner=owner
        scoped.telegramPhase="ready"
        var local=native;local.identityPhone="+15105550002";local.unread=4
        scoped.rows=[local];scoped.telegramRows=[Chat(jid:"tg.1.2",name:"Test",provider:"telegram",identityPhone:local.identityPhone)]
        var one=copy;one.rows=[copy.rows[0]];one.rows[0].unread=0
        scoped.applyInbox(one)
        precondition(scoped.visible.map(\.id)==["tg.1.2"] && scoped.aggregation.peers.isEmpty)
        precondition(!scoped.showDot("whatsapp"))
        scoped.rows=[]
        precondition(scoped.visible.map(\.id)==["tg.1.2"])
        scoped.whatsappOwner=String(repeating:"1",count:64)
        precondition(scoped.visible.count==2)
        scoped.whatsappOwner=owner
        scoped.source="whatsapp";scoped.tab = .archive
        precondition(scoped.visible.map(\.id)==[id])
        precondition(!Reply().awaitingArchive && Reply(archiveComplete:false).awaitingArchive)
        one.rows=copy.rows;one.rows[1].pinned=true;one.rows[0].pinRank=200;one.rows[1].pinRank=150
        sidebar.applyInbox(one)
        precondition(sidebar.visible.map(\.id)==[id,"phone.whatsapp.next"])
        let direct=Genie()
        direct.device=Reply(snapshotGrant:grant,archiveEpoch:"first",archiveComplete:true)
        direct.history.epoch="first";direct.inboxGrant=grant
        direct.linked=true;direct.whatsappOwner=owner;direct.selected=native
        direct.recent=[Post(id:"local",mine:false,text:"New message",kind:"text",at:36000000)]
        let key=direct.earlierKey!
        precondition(key.opaque==opaque && key.messageID("local").utf8.count==64)
        direct.earlier=EarlierTexts(key:key)
        try! direct.earlier.prepend(first,for:key,before:nil)
        precondition(direct.timeline.map(\.id)==["phone/a","whatsapp/local"])
        direct.phase="offline"
        precondition(direct.canSend && !direct.canTransmit)
        direct.phase="online"
        precondition(direct.canTransmit)
        precondition(direct.canSend && direct.selected?.id==native.id && direct.hasEarlierTexts)
        direct.whatsappOwner=String(repeating:"a",count:64)
        precondition(direct.timeline.count==1 && !direct.hasEarlierTexts)
        direct.whatsappOwner=owner;direct.device.archiveEpoch="reset"
        precondition(direct.timeline.count==1 && direct.earlierKey==nil)
        direct.device.archiveEpoch="first";direct.hasHistory=true
        precondition(direct.timeline.count==1)
        direct.hasHistory=false;direct.device.snapshotGrant=nil
        precondition(direct.timeline.count==1)
        g.applyInbox(PhoneInbox())
        precondition(g.selected==nil && g.recent.isEmpty && g.source=="main")
        g.inboxGrant=nil;g.device.snapshotGrant=nil;g.rows=[];g.whatsappOwner=nil;g.linked=false
        g.hebrew=true;g.device.devices=[phone,earlier]
        g.panel = .telegram
        render("telegram")
        g.panel = nil
        g.linked = true
        g.phase = "online"
        g.rows = [Chat(jid:"test1",name:"Maya",at:36000000,text:"הגעתי הביתה"), Chat(jid:"test2",name:"Garden",at:32200000,unread:5,text:"Saturday morning",fav:true)]
        g.selected = g.rows[0]
        g.recent = [Post(id:"a",mine:false,text:"שלחתי לך את התמונה",kind:"text",at:35000000),Post(id:"b",mine:true,text:"תודה!",kind:"text",at:35300000),Post(id:"c",mine:false,text:"הגעתי הביתה",kind:"text",at:36000000)]
        precondition(g.posts.count == 3)
        g.filter = .unread
        precondition(g.visible.map(\.id) == ["test2"])
        g.filter = .all
        g.telegramPhase="ready"
        g.telegramRows=[Chat(jid:"tg.1.2",name:"Studio",at:34300000,unread:1,text:"See you soon",provider:"telegram",writable:true)]
        precondition(g.visible.map(\.id)==["test1","tg.1.2","test2"])
        precondition(g.showDot("telegram"))
        g.source="telegram";precondition(g.visible.map(\.id)==["tg.1.2"])
        g.source="main"
        render("thread")
        let a=Chat(jid:"15550101234@s.whatsapp.net",name:"Demo",at:1234,unread:2)
        let b=Chat(jid:"tg.1.3",name:"Different name",at:1235,unread:3,provider:"telegram",identityPhone:"+15550101234")
        let extra=Chat(jid:"9@lid",name:"Demo",identityPhone:"+15550101234")
        let pair=Aggregation(rows:[a,b],enabled:true)
        precondition(pair.combine([a,b]).first?.unread==5 && pair.peers[b.id]?.jid==a.jid)
        precondition(Aggregation(rows:[a,b,extra],enabled:true).peers.isEmpty)
        precondition(Aggregation(rows:[a,b],enabled:false).peers.isEmpty)
        var group=b;group.group=true
        precondition(Aggregation(rows:[a,group],enabled:true).peers.isEmpty)
        var hidden=b;hidden.archived=true
        precondition(Aggregation(rows:[a,hidden],enabled:true).peers.isEmpty)
        let test=Genie()
        test.device=g.device;test.linked=true;test.telegramPhase="ready";test.rows=[a];test.telegramRows=[b]
        test.selected=a;test.recent=[Post(id:"1",mine:true,text:"Hi",kind:"text",at:3000)]
        test.otherLoaded=b.id;test.otherPosts=[Post(id:"1",mine:false,text:"Hey",kind:"text",at:2000)]
        precondition(test.timeline.map(\.id)==["telegram/1","whatsapp/1"])
        test.hasRows=true;precondition(test.timeline.count==1)
        test.hasRows=false;test.query="Demo";precondition(test.timeline.count==1)
        test.query="";test.source="whatsapp";precondition(test.timeline.count==1)
        g.device = Reply(paired:false,active:true)
        g.panel = .scanPhone
        g.qr = Mark.brand.tiffRepresentation
        g.scanInternet=true
        let t=Date()
        var invite=PhoneInvitation(remaining:120000,now:t)
        precondition(invite.seconds(t)==120 && invite.seconds(t.addingTimeInterval(60))==60)
        invite.refresh(120000,now:t.addingTimeInterval(90))
        precondition(invite.seconds(t.addingTimeInterval(119.99))==1 && invite.seconds(t.addingTimeInterval(120))==0)
        invite.refresh(nil,now:t)
        precondition(invite.seconds(t)==0)
        precondition(BrowserWire.parse(Data(("confirm-v3\n"+String(repeating:"a",count:78)).utf8))?.0=="confirm-v3")
        precondition(BrowserWire.parse(Data(("confirm-v3\n"+String(repeating:"a",count:241)).utf8))==nil)
        g.invitation=PhoneInvitation(action:"internetBrowserQuick",remaining:90000)
        precondition(g.invitation.browser && g.invitation.alternate=="internetQuick")
        render("scan-test")
        g.invitation=PhoneInvitation(remaining:115000)
        g.hebrew=true;render("quick-qr-he")
        g.device.code="000000"
        render("quick-match-he")
        g.hebrew=false;render("quick-match-en")
        g.invitation=PhoneInvitation(action:"addQuick",remaining:9000)
        precondition(g.invitation.additional && g.invitation.alternate=="addBrowserQuick")
        render("extra-match")
        g.invitation.refresh(nil)
        render("quick-expired")
        g.scanInternet=false;g.qr=nil;g.device.code=nil;g.hebrew=true
        precondition(WhatsAppNumberPane.normalized("+1 (555) 010-4444")=="+15550104444")
        for bad in ["--","0","555","1234+567","012345678","1234567890123456","12345abc"] {
            precondition(WhatsAppNumberPane.normalized(bad)==nil)
        }
        g.panel = .scanWA;g.byNumber=true;g.waCode="ABCD-EFGH"
        render("code-test")
        g.byNumber=false;g.waCode=nil
        g.panel = nil
        g.hebrew = false
        g.setTab(.saved)
        precondition(g.posts.isEmpty && g.selected == nil)
        render("saved")
        precondition(sdkReady)
        test.whatsappOwner=String(repeating:"a",count:64)
        let route=test.organizationID(a)!
        test.device.genieProfile?.fields["row:archive:"+route]="1"
        precondition(test.organized([a]).first?.archived==true)
        test.whatsappOwner=String(repeating:"b",count:64)
        precondition(test.organized([a]).first?.archived==false)
        test.device.genieProfile?.fields["row:main:telegram:1:tg.1.3"]="0"
        precondition(!test.onMain(b))
        print("Native UI smoke passed")
    }
}
