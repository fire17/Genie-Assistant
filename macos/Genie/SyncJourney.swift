import SwiftUI

// The local confirmation is bound to the precise pairing being displayed.
// The lease never leaves this process except on the private worker pipe.
struct ResetTarget:Equatable {
    let id:String
    let lease:String
}
extension Reply {
    var resetTarget:ResetTarget? {
        guard hasPhone,resetSupported==true,resetPending != true,let primary=mainPhone,
              primary.kind=="android",primary.browser != true,!primary.id.isEmpty,
              let lease=resetLease,!lease.isEmpty else {return nil}
        return ResetTarget(id:primary.id,lease:lease)
    }
}

// Monotonic observations only for this foreground enrollment. No IDs,
// content or cross-launch timing estimates are collected.
struct ImportTiming {
    private(set) var start:TimeInterval?
    private var pairedWallMs:Double=0
    private(set) var first:TimeInterval?
    private(set) var complete:TimeInterval?
    private(set) var sentPreview:TimeInterval?
    private var newestSent:Double?
    mutating func renderedOutgoing(_ timestamp:Double,at time:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard let start,time>=start,timestamp<=pairedWallMs,
              timestamp>(newestSent ?? -1) else{return}
        newestSent=timestamp;sentPreview=time-start
    }
    mutating func begin(at time:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        self=Self();start=time
        pairedWallMs=(Date().timeIntervalSince1970-max(0,ProcessInfo.processInfo.systemUptime-time))*1000
    }
    mutating func observe(ready:Bool,done:Bool,at time:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard let start, time>=start else {return}
        if ready && first==nil {first=time-start}
        if done && complete==nil {complete=time-start}
    }
}
extension Reply {
    // A presence heartbeat or photo pull does not mean we received any history.
    var awaitingArchive:Bool { archiveComplete==false || archiveError==true }
    func receivingHistory(at now:Date=Date())->Bool {
        guard online==true,archiveComplete != true,archiveError != true,
              let at=archiveAt,archiveRev != nil else {return false}
        let age=now.timeIntervalSince1970-at/1000
        return age>=0 && age<10
    }
}
extension Genie {
    func sentPreviewTime(_ row:Chat)->Double? {
        guard row.provider=="phone",row.kind=="text",row.draftPreview?.isEmpty != false,
              let newest=phoneInbox.posts[row.id]?.last,newest.mine,
              newest.text==row.text else{return nil}
        return newest.at
    }
    var canRestartPairing:Bool {
        panel == .devices && linkRestore == .idle && device.resetTarget != nil &&
        !restartingPair && !preparingLink && !accountBusy && !sending && !replyBox.busy &&
        preview==nil && picked==nil && selfCheck != .sending && !loading
    }
    func syncInterval(foreground:Bool)->Int {
        if restartingPair || device.resetPending==true {return device.online==true ? 500:2000}
        if panel == .scanPhone {return 750}
        if foreground && replyBox.busy {return 450}
        if foreground && device.hasPhone && device.online==true && device.snapshotGrant != nil && device.archiveComplete==false {
            return phoneInbox.rows.isEmpty ? 400:950
        }
        return foreground ? 2000:4000
    }
}

struct RestartPairing:View {
    @ObservedObject var g:Genie
    @State private var target:ResetTarget?
    var body:some View {
        if g.restartingPair || g.device.resetPending==true {
            HStack(spacing:12) {
                ProgressView().controlSize(.small)
                VStack(alignment:.leading,spacing:4) {
                    Text(g.l("Finishing disconnect","משלימים את הניתוק")).font(.headline)
                    Text(g.l("Open Genie on Android. Setup will return when the phone confirms.","פתחו את ג׳יני באנדרואיד. ההצטרפות תיפתח מחדש כשהטלפון יאשר את הניתוק."))
                        .foregroundStyle(.secondary).font(.callout).fixedSize(horizontal:false,vertical:true)
                }
                Spacer(minLength:0)
            }.padding(14).background(.mint.opacity(0.08),in:RoundedRectangle(cornerRadius:16))
        } else if let phone=g.device.mainPhone,g.device.hasPhone,phone.kind=="android",phone.browser != true {
            HStack(spacing:12) {
                Image(systemName:"arrow.counterclockwise.circle").font(.title2).foregroundStyle(.mint)
                VStack(alignment:.leading,spacing:3) {
                    Text(g.l("Set up this phone again","הגדרה מחדש של הטלפון")).font(.headline)
                    Text(g.device.resetTarget == nil ?
                         g.l("Open the updated Genie on Android to enable both-device disconnect.","פתחו את ג׳יני המעודכנת באנדרואיד כדי לנתק בשני הצדדים.") :
                         g.l("Clear the synced copy on this Mac and pair again.","מחיקת העותק המסונכרן במק וצימוד מחדש."))
                        .foregroundStyle(.secondary).font(.callout).fixedSize(horizontal:false,vertical:true)
                }
                Spacer()
                Button(g.l("Start over…","התחלה מחדש…")){target=g.device.resetTarget}.disabled(!g.canRestartPairing)
            }.padding(13).background(.white.opacity(0.055),in:RoundedRectangle(cornerRadius:16))
            .alert(g.l("Disconnect this phone and start over?","לנתק את הטלפון ולהתחיל מחדש?"),
                   isPresented:Binding(get:{target != nil},set:{if !$0 {target=nil}}),presenting:target) {saved in
                Button(g.l("Cancel","ביטול"),role:.cancel){}
                Button(g.l("Disconnect and clear copy","ניתוק ומחיקת העותק"),role:.destructive) {
                    Task{await g.checkPhone("resetLink",member:saved.id,reset:saved)}
                }
            } message:{ _ in
                Text(g.l("Removes this pairing and the Android chat copy on this Mac. Originals stay on Android. Saved notes, independent accounts, your Genie profile and other devices stay as they are.",
                         "הצימוד ועותק השיחות מאנדרואיד במק יימחקו. המקור בטלפון, פתקים מקומיים, חשבונות עצמאיים, פרופיל ג׳יני ומכשירים אחרים יישמרו."))
            }
        }
    }
}

struct SyncJourney:View {
    @ObservedObject var g:Genie
    @State private var expanded=false
    private func stage(_ icon:String,_ name:String,_ state:String,_ active:Bool,_ color:Color)->some View {
        HStack(spacing:10){
            Image(systemName:icon).frame(width:22).foregroundStyle(active ? color:Color.secondary)
            Text(name).fontWeight(.medium)
            Spacer(minLength:4)
            Text(state).foregroundStyle(active ? color:Color.secondary).multilineTextAlignment(.trailing)
        }.font(.callout).fixedSize(horizontal:false,vertical:true)
    }
    var body:some View {
        if g.device.hasPhone && g.device.snapshotGrant != nil && !g.restartingPair {
            VStack(spacing:12){
                Button {
                    expanded.toggle()
                } label:{
                    HStack {
                        Image(systemName:"point.3.connected.trianglepath.dotted").foregroundStyle(.mint)
                        Text(g.l("How sync works","מה מסתנכרן עכשיו")).fontWeight(.medium)
                        Spacer()
                        Image(systemName:expanded ? "chevron.up":"chevron.down").foregroundStyle(.secondary)
                    }.contentShape(Rectangle())
                }.buttonStyle(.plain)
                if expanded {
                    let ready = !g.phoneInbox.rows.isEmpty
                    let done=g.device.archiveComplete==true
                    let online=g.device.online==true
                    let busy=g.history.failed || g.inboxFailure
                    stage("iphone",g.l("Phone link","קישור לטלפון"),online ? g.l("Online","מחובר"):g.l("Offline","לא מקוון"),online,.mint)
                    stage("tray.full",g.l("Inbox","תיבת השיחות"),ready ? g.l("Available now","זמינה עכשיו"):done ? g.l("Empty","ריקה"):g.l("Waiting","בהמתנה"),ready,.mint)
                    stage("clock.arrow.circlepath",g.l("History","היסטוריה"),busy ? g.l("Check sync","נדרשת בדיקה"):done ? g.l("Saved","נשמרה"):g.device.receivingHistory() ? g.l("Receiving","בטעינה"):online ? g.l("Waiting for history","בהמתנה להיסטוריה"):g.l("Paused","מושהית"),busy || done || g.device.receivingHistory(),busy ? .orange:done ? .mint:.cyan)
                    TransferPlot(trace:g.transferTrace,hebrew:g.hebrew)
                    if let first=g.importTiming.first {
                        stage("timer",g.l("Pair to first list","מצימוד עד לתיבה"),String(format:"%.1f s",first),true,.mint)
                    }
                    if let sent=g.importTiming.sentPreview {
                        stage("arrow.up.message",g.l("Latest sent preview shown","תצוגה של ההודעה האחרונה ששלחת"),String(format:"%.1f s",sent),true,.mint)
                    }
                    if let elapsed=g.importTiming.complete {
                        stage("stopwatch",g.l("Initial sync","סנכרון ראשון"),String(format:"%.1f s",elapsed),true,.mint)
                    }
                    stage("text.bubble",g.l("Open chat","שיחה פתוחה"),g.history.threadBusy ? g.l("Loading","בטעינה"):g.l("On demand","לפי דרישה"),true,.cyan)
                    Divider()
                    ForEach(g.macServices.filter{$0.id != "gmail"},id:\.id) {service in
                        let direct=service.state=="active"
                        stage(Sources.icon(service.id),Sources.name(service.id),direct ? g.l("Direct","חיבור ישיר"):service.state=="syncing" ? g.l("Connecting","מתחבר"):service.state=="offline" ? g.l("Offline","מנותק"):g.l("No direct link","אין חיבור ישיר"),direct,.purple)
                    }
                    Text(g.l("Browse saved text while history fills in. Sending and receiving with the phone off requires a direct account connection.",
                             "אפשר לקרוא את מה שכבר נשמר בזמן שההיסטוריה נטענת. שליחה וקבלה כשהטלפון כבוי דורשות חיבור ישיר לחשבון."))
                        .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                }
            }.padding(14).background(.white.opacity(0.055),in:RoundedRectangle(cornerRadius:16))
        }
    }
}
