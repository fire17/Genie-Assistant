import SwiftUI

extension Chat {
    var ownPhoneConversation:Bool {isSelf==true && group==false && phoneRoom != nil}
    func matchesSelfLabel(_ query:String)->Bool {
        ownPhoneConversation && ["you","note to self","אני","פתק לעצמי"].contains(query.trimmingCharacters(in:.whitespacesAndNewlines).lowercased())
    }
    var phoneRoom:String? {
        guard provider=="phone",id.hasPrefix(ChatHistory.prefix) else{return nil}
        let value=String(id.dropFirst(ChatHistory.prefix.count))
        return value.utf8.count==64 && value.utf8.allSatisfy{(48...57).contains($0) || (97...102).contains($0)} ? value:nil
    }
}

// The worker issues one nonce per live owner grant. Keep phone replies outside
// local-provider outboxes and never replay a send after losing the response.
struct PhoneReplyBox {
    struct Attempt {
        let grant:String,room:String,nonce:String,text:String
        var state="queued"
        var waiting:Bool {state=="queued" || state=="handed"}
    }
    private(set) var attempt:Attempt?
    private(set) var drafts:[String:String]=[:]
    private var scope:String?
    private var epoch:String?
    var busy:Bool {attempt?.waiting==true}
    mutating func update(_ device:Reply) {
        guard device.hasPhone,device.resetPending != true,let grant=device.snapshotGrant,
              device.archiveError != true else {self=Self();return}
        if scope != grant || epoch != device.archiveEpoch {self=Self();scope=grant;epoch=device.archiveEpoch}
        guard let a=attempt,a.waiting,device.relayID==a.nonce,device.relayChat==a.room else{return}
        resolve(device,nonce:a.nonce)
    }
    mutating func edit(_ text:String,room:String,grant:String) {
        guard grant==scope else{return}
        drafts[room]=text.isEmpty ? nil:text
    }
    mutating func completedDirectSend(room:String) {
        if let a=attempt,a.room==room,!a.waiting {attempt=nil}
    }
    func permitted(_ device:Reply)->Bool {
        guard let scope,scope==device.snapshotGrant,epoch==device.archiveEpoch,device.hasPhone,device.resetPending != true,
              device.relayReady==true,device.archiveError != true,device.relayNonce?.utf8.count==32 else{return false}
        return !busy && device.relayNonce != attempt?.nonce
    }
    mutating func begin(_ device:Reply,row:Chat)->Command? {
        guard row.isSelf==nil || row.ownPhoneConversation,permitted(device),let grant=scope,let room=row.phoneRoom,let nonce=device.relayNonce,
              let text=drafts[room],text.utf8.count<=4096,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{return nil}
        var command=Command("phone.relaySend",text:text,phase:grant,id:room)
        // Reuse a discriminator that older workers reject. An unrecognized
        // optional flag on its own could silently become an ordinary reply.
        if row.ownPhoneConversation {command.before="self"}
        command.transfer=nonce
        attempt=Attempt(grant:grant,room:room,nonce:nonce,text:text)
        return command
    }
    mutating func resolve(_ response:Reply,nonce:String) {
        guard var a=attempt,a.nonce==nonce,a.waiting else{return}
        let valid=response.error==nil && response.relayID==nonce && response.relayChat==a.room && response.snapshotGrant==a.grant
        let state=valid ? response.relayState:nil
        if a.state=="handed" && state=="queued" {return}
        switch state {
        case "queued","handed","failed":a.state=state!
        case "sent":a.state="sent"
        default:a.state="unknown"
        }
        if (a.state=="sent" || a.state=="unknown") && drafts[a.room]==a.text {drafts[a.room]=nil}
        attempt=a
    }
}

extension Genie {
    func replyThroughPhone(_ row:Chat) {
        guard !sending,panel==nil,selected?.provider=="phone",selected?.id==row.id,
              !preparingLink,!restartingPair,!inboxFailure,!history.failed,!loading,
              route(for:row) == .phone,
              let request=replyBox.begin(device,row:row),let nonce=request.transfer else{return}
        Task {
            let answer=await phone.ask(request)
            replyBox.resolve(answer,nonce:nonce)
        }
        Task {
            // This watchdog only changes the label. It cannot send a message.
            try? await Task.sleep(for:.seconds(60))
            replyBox.resolve(Reply(error:"timeout"),nonce:nonce)
        }
    }
}

struct PhoneReplyField:View {
    @ObservedObject var g:Genie
    let row:Chat
    let room:String
    let grant:String
    let epoch:String?
    @FocusState private var focus:Bool
    private var value:String {g.replyBox.drafts[room] ?? ""}
    private var route:WhatsAppRoute {g.route(for:row)}
    private var status:String {
        if value.utf8.count>4096 {return g.l("Shorten this message to send it.","יש לקצר את ההודעה לפני השליחה.")}
        if let a=g.replyBox.attempt,a.room==room, a.waiting || value.isEmpty {
            switch a.state {
            case "queued":return g.l("Waiting for Android…","בהמתנה לאנדרואיד…")
            case "handed":return g.l("Sending from Android…","שולחים מאנדרואיד…")
            case "failed":return g.l("Not sent · Check Genie on Android","לא נשלח · בדקו את ג׳יני באנדרואיד")
            case "unknown":return g.l("Unconfirmed · Check WhatsApp before sending again","אין אישור · בדקו בוואטסאפ לפני שליחה נוספת")
            default:break
            }
        }
        switch route {
        case .direct: return g.l("WhatsApp on this Mac","WhatsApp במק")
        case .draft:
            if row.ownPhoneConversation {return g.l("Note to self · Waiting for Android","פתק לעצמי · בהמתנה לאנדרואיד")}
            if g.device.archiveComplete==false {return g.l("Syncing · You can draft a reply","מסנכרנים · אפשר לכתוב טיוטה")}
            if g.destination(row) != nil {return g.l("Reconnecting WhatsApp on this Mac…","מתחברים מחדש ל־WhatsApp במק…")}
            if g.device.online != true {
                if g.device.replySetup != nil {return g.l("Draft only","טיוטה בלבד")}
                return g.l("Phone offline · Draft only","הטלפון לא מחובר · טיוטה בלבד")
            }
            return g.l("Draft only","טיוטה בלבד")
        case .phone:break
        }
        if g.replyBox.attempt?.room==room && g.replyBox.attempt?.state=="sent" && value.isEmpty {
            return g.l("Sent from Android","נשלח מאנדרואיד")
        }
        if row.ownPhoneConversation {return g.l("Note to self · Via Android","פתק לעצמי · דרך אנדרואיד")}
        return g.l("WhatsApp via Android · No extra device","WhatsApp דרך אנדרואיד · בלי מכשיר נוסף")
    }
    private var canSend:Bool {
        guard grant==g.inboxGrant,grant==g.device.snapshotGrant,epoch==g.history.epoch,epoch==g.device.archiveEpoch,
              !g.sending,!value.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
              value.utf8.count<=4096,!g.loading,!g.inboxFailure,!g.history.failed else{return false}
        switch route {
        case .direct(let target):return g.activeDestination(row)==target
        case .phone:return true
        case .draft:return false
        }
    }
    private func send(_ shown:WhatsAppRoute) {
        guard canSend,shown==route else{return}
        switch shown {
        case .direct(let target):g.sendOnMac(row,to:target)
        case .phone:g.replyThroughPhone(row)
        case .draft:break
        }
    }
    var body:some View {
        let shown=route
        let direct=if case .direct=shown {true} else {false}
        VStack(alignment:.leading,spacing:8) {
            HStack {
                Label(status,systemImage:direct ? "desktopcomputer":shown == .phone ? "iphone":"pencil").font(.callout).foregroundStyle(.secondary)
                Spacer()
                WhatsAppRouteOptions(g:g)
            }
            HStack(spacing:10) {
                TextField(g.l("Message","הודעה"),text:Binding(get:{value},set:{g.replyBox.edit($0,room:room,grant:grant)}),axis:.vertical)
                    .lineLimit(1...5).textFieldStyle(.plain).font(.system(size:15)).focused($focus)
                    .onKeyPress(keys:[.return],phases:.down){ event in
                        if event.modifiers.contains(.shift){return .ignored}
                        send(shown)
                        return .handled
                    }.padding(.horizontal,16).padding(.vertical,12).frame(minHeight:44)
                    .background(.white.opacity(0.07),in:RoundedRectangle(cornerRadius:22))
                Button {send(shown);focus=true} label:{
                    Image(systemName:"arrow.up").font(.system(size:19,weight:.bold)).foregroundStyle(.black)
                        .frame(width:43,height:43).background(.mint,in:Circle())
                }.buttonStyle(.plain).disabled(!canSend)
                    .accessibilityIdentifier(row.ownPhoneConversation ? "genie.whatsapp.self.send":"genie.whatsapp.reply")
                    .accessibilityLabel(row.ownPhoneConversation ? g.l("Send note to self via Android","שליחת פתק לעצמי דרך אנדרואיד"):direct ? g.l("Send from this Mac","שליחה מהמק"):g.l("Send via Android","שליחה דרך אנדרואיד"))
            }
        }.padding(16)
    }
}
