import SwiftUI

struct ChatSyncCard: View {
    @ObservedObject var g: Genie
    var manage = false
    @State private var stopping = false
    private let accent = Color(red:0.53,green:0.97,blue:0.91)
    private var enabled: Bool {g.device.snapshotGrant != nil}
    private var available: Bool {!g.phoneInbox.rows.isEmpty}
    private var detail: String {
        if g.inboxFailure {return g.l("Check Keychain access and free space, then retry.","בדקו גישה לצרור המפתחות ומקום פנוי ונסו שוב.")}
        if !enabled {
            return g.l("Keep an encrypted copy of recent WhatsApp texts on this Mac for offline reading.",
                       "שמירת עותק מוצפן של הודעות WhatsApp אחרונות במק לקריאה גם ללא חיבור.")
        }
        if let time = g.phoneInbox.received {
            let date = time.formatted(date:.abbreviated,time:.shortened)
            if !available {return g.l("No recent texts · ","אין הודעות טקסט אחרונות · ") + date}
            return g.l("Available offline · ","זמין גם ללא חיבור · ") + date
        }
        return g.l("In the updated Android app, open the Mac link and turn on “Sync recent WhatsApp texts”.",
                   "אחרי עדכון אנדרואיד, פתחו את החיבור למק והפעילו ״סנכרון הודעות WhatsApp אחרונות״.")
    }
    var body: some View {
        if g.linkRestore != .idle {
            HStack(spacing:12) {
                if g.linkRestore == .opening {ProgressView().controlSize(.small)}
                else {Image(systemName:"lock").foregroundStyle(accent)}
                VStack(alignment:.leading,spacing:4) {
                    Text(g.linkRestore == .opening ? g.l("Opening your saved link…","פותחים את החיבור השמור…") : g.l("Your saved link is locked","החיבור השמור נעול")).font(.headline)
                    Text(g.l("Check for a Genie Keychain prompt on your Mac. No new QR needed.",
                             "בדקו אם יש בקשת גישה לצרור המפתחות עבור ג׳יני במק. אין צורך לסרוק מחדש."))
                        .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                }
                Spacer(minLength:0)
                if g.linkRestore == .locked {
                    Button(g.l("Retry","ניסיון חוזר")){Task{await g.checkPhone("guard")}}
                }
            }.padding(15).background(accent.opacity(0.08),in:RoundedRectangle(cornerRadius:16))
        } else if let phone = g.device.mainPhone, phone.kind=="android", phone.browser != true, g.device.hasPhone {
            HStack(spacing:12) {
                Image(systemName:available ? "checkmark.icloud":"iphone.and.arrow.forward")
                    .font(.system(size:21)).foregroundStyle(accent)
                VStack(alignment:.leading,spacing:5) {
                    Text(g.l("Chats from Android","שיחות מאנדרואיד")).font(.headline)
                    Text(detail).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                }
                Spacer(minLength:0)
                if g.inboxFailure && enabled {
                    Button(g.l("Retry","ניסיון חוזר")){g.inboxRev=nil;Task{await g.checkPhone()}}
                } else if available {
                    Button(g.l("View chats","הצגת שיחות")){g.openPhoneInbox()}
                } else if !enabled {
                    Button { Task{await g.checkPhone("snapshotOn",member:phone.id)} } label:{
                        Text(g.l("Sync chats","סנכרון שיחות")).fontWeight(.semibold).foregroundStyle(Color(red:0.07,green:0.15,blue:0.22))
                            .padding(.horizontal,12).padding(.vertical,8).background(accent,in:Capsule())
                    }.buttonStyle(.plain)
                }
                if enabled && manage {
                    Menu {
                        Button(g.l("Stop sync and remove copy","הפסקת סנכרון ומחיקת העותק"),role:.destructive){stopping=true}
                    } label:{Image(systemName:"ellipsis.circle").font(.title3)}
                        .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                        .accessibilityLabel(g.l("Manage chat sync","ניהול סנכרון שיחות"))
                }
            }.disabled(g.preparingLink).padding(15)
            .background(accent.opacity(0.08),in:RoundedRectangle(cornerRadius:16))
            .overlay(RoundedRectangle(cornerRadius:16).stroke(accent.opacity(0.24)))
            .alert(g.l("Remove chats copied from Android?","למחוק את השיחות שהועתקו מאנדרואיד?"),isPresented:$stopping) {
                Button(g.l("Stop and remove","הפסקה ומחיקה"),role:.destructive){Task{await g.checkPhone("snapshotOff",member:phone.id)}}
                Button(g.l("Cancel","ביטול"),role:.cancel){}
            } message:{Text(g.l("The original messages stay on your phone.","ההודעות המקוריות יישארו בטלפון."))}
        }
    }
}

struct CopiedThreadFooter: View {
    @ObservedObject var g: Genie
    let row: Chat
    var body: some View {
        HStack(spacing:12) {
            Image(systemName:"lock.fill").foregroundStyle(.secondary)
            VStack(alignment:.leading,spacing:3) {
                Text(g.l("Offline copy · Read only","עותק מקומי · קריאה בלבד")).font(.headline)
                if let date = g.phoneInbox.received {
                    Text(date.formatted(date:.abbreviated,time:.shortened)).foregroundStyle(.secondary)
                }
            }
            Spacer()
            if g.linked, g.localThreads[row.id] != nil {
                Button(g.l("Reply in WhatsApp","מענה ב־WhatsApp")){g.useLocalThread(row)}
            } else if !g.linked {
                Button(g.l("Connect WhatsApp on Mac","חיבור WhatsApp במק")) {g.openLocalProvider("whatsapp")}
            } else {
                Button(g.l("My connections","החיבורים שלי")){g.panel = .devices}
            }
        }.controlSize(.large).padding(18)
    }
}

// The phone number goes only to the local WhatsApp engine after submit.
// No Genie link identity or message metadata is used to infer it.
struct WhatsAppNumberPane: View {
    @ObservedObject var g: Genie
    @State private var number = ""
    var body: some View {
        VStack(alignment:.leading,spacing:13) {
            if let code = g.waCode {
                Text(g.l("In WhatsApp, choose Linked devices, Link a device, then Link with phone number instead.",
                         "ב־WhatsApp פתחו מכשירים מקושרים, בחרו קישור מכשיר ואז קישור באמצעות מספר טלפון."))
                    .fixedSize(horizontal:false,vertical:true)
                Text(verbatim:code).font(.system(size:35,weight:.medium,design:.monospaced))
                    .tracking(3).environment(\.layoutDirection,.leftToRight).frame(maxWidth:.infinity)
                    .privacySensitive().padding(.vertical,12)
                Label(g.l("Enter this private code only in WhatsApp.","את הקוד הפרטי הזה מזינים רק ב־WhatsApp."),systemImage:"lock").foregroundStyle(.secondary)
            } else if g.requestingCode {
                ProgressView(g.l("Requesting a WhatsApp code…","מבקשים קוד מ־WhatsApp…")).frame(maxWidth:.infinity)
            } else {
                Text(g.l("Enter your WhatsApp number with its country code to link this Mac independently.",
                         "הזינו את מספר ה־WhatsApp שלכם עם קידומת המדינה לחיבור עצמאי במק."))
                    .fixedSize(horizontal:false,vertical:true)
                TextField("+1 234 567 8901",text:$number).textFieldStyle(.roundedBorder)
                    .controlSize(.large).environment(\.layoutDirection,.leftToRight)
                    .privacySensitive().onSubmit {request()}
                if g.numberFailed {
                    Text(g.l("The code expired or couldn’t be issued. Try again or scan the QR code.",
                             "תוקף הקוד פג או שהפקתו נכשלה. נסו שוב או סרקו את קוד ה־QR."))
                        .foregroundStyle(.orange).fixedSize(horizontal:false,vertical:true)
                }
                Button(g.l("Get WhatsApp code","קבלת קוד WhatsApp")) {request()}
                    .buttonStyle(.borderedProminent).controlSize(.large).disabled(Self.normalized(number) == nil)
            }
            Button(g.l("Use QR instead","סריקת QR במקום")){g.linkWhatsApp()}.buttonStyle(.borderless)
        }
    }
    static func normalized(_ input: String) -> String? {
        let clean=input.filter{!" ()-".contains($0)}
        let digits=clean.hasPrefix("+") ? clean.dropFirst():clean[...]
        guard (7...15).contains(digits.utf8.count),digits.first != "0",
              digits.utf8.allSatisfy({(48...57).contains($0)}) else {return nil}
        return "+"+digits
    }
    private func request() {
        guard let value=Self.normalized(number) else {return}
        number=""
        g.linkWhatsApp(number:value)
    }
}
