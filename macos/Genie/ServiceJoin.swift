import SwiftUI
import Network

// This retries a local state read, never a send or a login.
struct StateReadRetry {
    private(set) var after=Date.distantPast
    private(set) var delay=2.0
    mutating func failed(now:Date=Date()) {
        after=now.addingTimeInterval(delay)
        delay=min(delay*2,60)
    }
}
enum SelfCheck:Equatable {
    case idle, confirming(String,String), sending, accepted, cachePending, unavailable, unconfirmed
}
extension Genie {
    var pollWhatsApp:Bool {
        if panel == .scanWA {return true}
        return stateConfirmed ? linked : Date()>=stateRetry.after
    }
    func transportChanged(_ event:String) async {
        if linked { _=await wa.ask(Command("network",phase:event)) }
        if (linked && event != "down") || !stateConfirmed {await poll()}
    }
    // A self-check never accepts a destination, adds a contact or uses the phone
    // as a proxy. Both the lookup and send must agree on the signed-in account.
    var checkText:String {l("Genie · WhatsApp test from my Mac","Genie · בדיקת WhatsApp מהמק שלי")}
    func runSelfCheck(for owner:String, text:String) async {
        guard selfCheck == .confirming(owner,text), linked,phase=="online",whatsappOwner==owner,
              owner.count==64,text==checkText else {return}
        selfCheck = .sending
        let target=await wa.ask(Command("self"))
        guard selfCheck == .sending else {return}
        guard target.account==owner, target.chats?.count==1, target.error==nil,
              whatsappOwner==owner,linked,phase=="online" else {selfCheck = .unavailable;return}
        let reply=await wa.ask(Command("sendSelf",text:text,id:owner))
        guard selfCheck == .sending,whatsappOwner==owner else {return}
        selfCheck = SelfCheck.receipt(reply,expected:owner)
    }
}
extension SelfCheck {
    static func receipt(_ reply:Reply,expected:String) -> Self {
        guard reply.account==expected,reply.error==nil,reply.id?.isEmpty==false else {return .unconfirmed}
        return reply.cached==true ? .accepted:.cachePending
    }
}

struct MacWhatsAppCheck:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(alignment:.leading,spacing:5) {
            switch g.selfCheck {
            case .idle:
                Button {if let owner=g.whatsappOwner {g.selfCheck = .confirming(owner,g.checkText)}} label:{
                    Label(g.l("Test WhatsApp with a message to yourself","בדיקת WhatsApp בהודעה לעצמך"),systemImage:"paperplane")
                }.buttonStyle(.borderless).disabled(!g.linked || g.phase != "online" || g.whatsappOwner?.count != 64)
            case .confirming(let owner,let text):
                Text(text).font(.callout)
                HStack {
                    Button(g.l("Cancel","ביטול")){g.selfCheck = .idle}
                    Button(g.l("Send to myself only","שליחה לעצמי בלבד")) {
                        Task {await g.runSelfCheck(for:owner,text:text)}
                    }.disabled(g.whatsappOwner != owner || !g.linked || g.phase != "online" || text != g.checkText)
                }
            case .sending:ProgressView(g.l("Sending to yourself…","שולח לעצמך…")).controlSize(.small)
            default:
                HStack {
                    switch g.selfCheck {
                    case .accepted:
                        Label(g.l("WhatsApp accepted the test from this Mac","WhatsApp אישרה את השליחה מהמק"),systemImage:"checkmark.circle").foregroundStyle(.mint)
                    case .cachePending:
                        Text(g.l("WhatsApp accepted the test. Local history is pending.","WhatsApp אישרה את השליחה. ההיסטוריה המקומית טרם התעדכנה."))
                    case .unavailable:Text(g.l("Couldn’t verify this account. Nothing sent.","אימות החשבון נכשל. לא נשלחה הודעה."))
                    default:Text(g.l("No confirmation. Check your chat before retrying.","אין אישור. בדקו בשיחה לפני ניסיון נוסף."))
                    }
                    Spacer()
                    Button(g.l("Done","סיום")){g.selfCheck = .idle}
                }
            }
        }.frame(maxWidth:.infinity,alignment:.leading)
         .onDisappear {if case .confirming = g.selfCheck {g.selfCheck = .idle}}
    }
}

// Path changes and wakeups are signals only. The engine decides whether a
// connection may restart. It owns backoff and ignores duplicate transitions.
@MainActor func watchWhatsAppPath(_ g:Genie) async {
    let monitor=NWPathMonitor()
    defer {monitor.cancel()}
    let events=AsyncStream<Bool>(bufferingPolicy:.bufferingNewest(1)) {stream in
        monitor.pathUpdateHandler={path in stream.yield(path.status == .satisfied)}
        monitor.start(queue:DispatchQueue(label:"genie.mac.network"))
    }
    var previous:Bool?
    for await available in events {
        guard !Task.isCancelled else {break}
        if previous != nil && previous != available {await g.transportChanged(available ? "up":"down")}
        previous=available
    }
}
