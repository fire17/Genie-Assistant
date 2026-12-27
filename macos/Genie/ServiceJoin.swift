import SwiftUI
import Network

// Arm only at the local transition from no phone to a newly confirmed primary.
// Neither a restored link nor a directory update alone can start sign-in.
struct ServiceJoin {
    private var until: Date?
    private var wantsTelegram=false
    var pending:Bool {until != nil || wantsTelegram}
    mutating func arm(now:Date=Date()) {until=now.addingTimeInterval(90)}
    mutating func next(phone:DirectoryDevice?,now:Date,foreground:Bool,waReady:Bool,waActive:Bool) -> String? {
        guard let until else {return nil}
        guard now<until, foreground else {self=Self();return nil}
        guard let phone,phone.primary==true,phone.kind=="android",phone.browser != true,phone.fresh(at:now),
              let services=phone.services,!services.isEmpty else {return nil}
        let active=Set(services.filter{$0.state=="active"}.map(\.id))
        if !waActive && active.contains("whatsapp") {
            guard take(phone:phone,now:now,foreground:foreground,restored:waReady) else {return nil}
            wantsTelegram=active.contains("telegram")
            return "whatsapp"
        }
        if active.contains("telegram") {self=Self();return "telegram"}
        return nil
    }
    mutating func linkedWhatsApp() -> Bool {
        defer {self=Self()}
        return wantsTelegram
    }
    mutating func take(phone:DirectoryDevice?,now:Date,foreground:Bool,restored:Bool) -> Bool {
        guard let until else {return false}
        guard now<until, foreground else {self=Self();return false}
        guard restored, let phone, phone.primary==true, phone.browser != true,
              phone.kind=="android",phone.fresh(at:now),
              phone.services?.contains(where:{$0.id=="whatsapp" && $0.state=="active"})==true else {return false}
        self=Self()
        return true
    }
}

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
    func prepareDirectAccess() {
        guard join.pending && !quickLink && device.hasPhone && directoryApproved else {return}
        switch join.next(phone:device.mainPhone,now:Date(),foreground:canOfferLogin,
                         waReady:stateConfirmed && phase=="idle",waActive:linked) {
        case "whatsapp":linkWhatsApp(inline:true)
        case "telegram":offerTelegram()
        default:break
        }
    }
    var canOfferLogin:Bool {
        NSApp.isActive && panel==nil && preview==nil && selected==nil && tab == .chats && query.isEmpty
    }
    func offerTelegram() {
        guard canOfferLogin, !telegramStored,telegramPhase=="idle",
              let primary=device.mainPhone,primary.fresh(at:Date()) else {return}
        let epoch=telegramEpoch
        Task {
            guard await TelegramVault.shared.configured() != nil,telegramEpoch==epoch,
                  canOfferLogin,telegramPhase=="idle",!telegramStored,directoryApproved,device.hasPhone,
                  let current=device.mainPhone,current.id==primary.id,current.fresh(at:Date()),
                  current.kind=="android",current.browser != true,
                  current.services?.contains(where:{$0.id=="telegram" && $0.state=="active"})==true else {return}
            panel = .telegram
        }
    }
    var pollWhatsApp:Bool {
        if quickLink || panel == .scanWA {return true}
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

struct QuickLinkCard:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(spacing:10) {
            HStack {
                Label("WhatsApp",systemImage:"qrcode.viewfinder").foregroundStyle(.mint).font(.headline)
                Spacer()
                Button(g.l("Later","אחר כך")){g.stopQuickLink()}.buttonStyle(.borderless)
            }
            if let data=g.quickQR, let image=NSImage(data:data) {
                Image(nsImage:image).resizable().interpolation(.none).frame(width:208,height:208)
                    .padding(8).background(.white,in:RoundedRectangle(cornerRadius:14))
                    .accessibilityLabel(g.l("Scan in WhatsApp","סריקה ב־WhatsApp"))
            } else { ProgressView().frame(height:96) }
            Text(g.l("On your phone, open WhatsApp → Linked devices → Link a device. Scan once to use this Mac with your phone off.",
                     "בטלפון פתחו WhatsApp ← מכשירים מקושרים ← קישור מכשיר. סרקו פעם אחת כדי להשתמש במק גם כשהטלפון כבוי."))
              .foregroundStyle(.secondary).font(.callout).fixedSize(horizontal:false,vertical:true)
        }.padding(16).background(.white.opacity(0.075),in:RoundedRectangle(cornerRadius:18))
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
