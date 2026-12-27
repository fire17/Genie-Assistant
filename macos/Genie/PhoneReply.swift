import SwiftUI

extension Chat {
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
    func permitted(_ device:Reply)->Bool {
        guard let scope,scope==device.snapshotGrant,epoch==device.archiveEpoch,device.hasPhone,device.resetPending != true,
              device.relayReady==true,device.archiveError != true,device.relayNonce?.utf8.count==32 else{return false}
        return !busy && device.relayNonce != attempt?.nonce
    }
    mutating func begin(_ device:Reply,row:Chat)->Command? {
        guard permitted(device),let grant=scope,let room=row.phoneRoom,let nonce=device.relayNonce,
              let text=drafts[room],text.utf8.count<=4096,!text.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty else{return nil}
        var command=Command("phone.relaySend",text:text,phase:grant,id:room)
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
              device.snapshotGrant==inboxGrant,localRoute(for:row)==nil,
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
    @FocusState private var focus:Bool
    private var value:String {g.replyBox.drafts[room] ?? ""}
    private var direct:CopyDestination? {g.destination(row)}
    private var status:String {
        if value.utf8.count>4096 {return g.l("Shorten this message to send it.","יש לקצר את ההודעה לפני השליחה.")}
        if direct != nil && !g.replyBox.busy {
            return g.phase=="online" ? g.l("WhatsApp on this Mac","WhatsApp במק")
                : g.l("Reconnecting WhatsApp on this Mac…","מתחברים מחדש ל־WhatsApp במק…")
        }
        if let a=g.replyBox.attempt,a.room==room {
            switch a.state {
            case "queued":return g.l("Waiting for Android…","בהמתנה לאנדרואיד…")
            case "handed":return g.l("Sending from Android…","שולחים מאנדרואיד…")
            case "failed":return g.l("Not sent · Check Genie on Android","לא נשלח · בדקו את ג׳יני באנדרואיד")
            case "unknown":return g.l("Unconfirmed · Check WhatsApp before sending again","אין אישור · בדקו בוואטסאפ לפני שליחה נוספת")
            default:break
            }
        }
        if !g.replyBox.permitted(g.device) {return g.l("Waiting for Android","בהמתנה לאנדרואיד")}
        if g.replyBox.attempt?.room==room && g.replyBox.attempt?.state=="sent" && value.isEmpty {
            return g.l("Sent from Android","נשלח מאנדרואיד")
        }
        return g.l("WhatsApp via Android","WhatsApp דרך אנדרואיד")
    }
    private var canSend:Bool {
        guard !g.sending,!value.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty,
              value.utf8.count<=4096,!g.loading,!g.inboxFailure,!g.history.failed else{return false}
        if let direct {return g.activeDestination(row)==direct}
        return g.localRoute(for:row)==nil && g.replyBox.permitted(g.device)
    }
    private func send() {
        guard canSend else{return}
        if let direct {g.sendOnMac(row,to:direct)}
        else {g.replyThroughPhone(row)}
    }
    var body:some View {
        VStack(alignment:.leading,spacing:8) {
            HStack {
                Label(status,systemImage:direct==nil ? "iphone":"desktopcomputer").font(.callout).foregroundStyle(.secondary)
                Spacer()
                if !g.linked && !g.replyBox.busy {
                    Button(g.l("Link WhatsApp on Mac","קישור WhatsApp במק")){g.linkWhatsApp()}
                        .buttonStyle(.borderless).help(g.l("Works with your phone off","עובד גם כשהטלפון כבוי"))
                }
            }
            HStack(spacing:10) {
                TextField(g.l("Message","הודעה"),text:Binding(get:{value},set:{g.replyBox.edit($0,room:room,grant:grant)}),axis:.vertical)
                    .lineLimit(1...5).textFieldStyle(.plain).font(.system(size:15)).focused($focus)
                    .onKeyPress(keys:[.return],phases:.down){ event in
                        if event.modifiers.contains(.shift){return .ignored}
                        send()
                        return .handled
                    }.padding(.horizontal,16).padding(.vertical,12).frame(minHeight:44)
                    .background(.white.opacity(0.07),in:RoundedRectangle(cornerRadius:22))
                Button {send();focus=true} label:{
                    Image(systemName:"arrow.up").font(.system(size:19,weight:.bold)).foregroundStyle(.black)
                        .frame(width:43,height:43).background(.mint,in:Circle())
                }.buttonStyle(.plain).disabled(!canSend).accessibilityLabel(direct==nil ? g.l("Send via Android","שליחה דרך אנדרואיד"):g.l("Send from this Mac","שליחה מהמק"))
            }
        }.padding(16)
    }
}
