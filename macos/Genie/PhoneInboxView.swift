import SwiftUI

struct ChatSyncCard: View {
    @ObservedObject var g: Genie
    var manage = false
    @State private var stopping = false
    private let accent = Color(red:0.53,green:0.97,blue:0.91)
    private var enabled: Bool {g.device.snapshotGrant != nil}
    private var available: Bool {!g.phoneInbox.rows.isEmpty || (g.device.archiveCount ?? 0)>0}
    private var detail: String {
        if g.history.failed || g.inboxFailure {
            return g.l("Couldn’t open the saved chats. Check Keychain and free space.","לא הצלחנו לפתוח את השיחות. בדקו את צרור המפתחות והמקום הפנוי.")
        }
        if !enabled {
            if g.device.snapshotBlocked==true {
                return g.l("Sync is off. You can resume it from the linked phone.","הסנכרון כבוי. אפשר לחדש אותו בטלפון המקושר.")
            }
            return g.l("Sync starts automatically after approval on Android. For an existing link, open Genie on the phone once.",
                       "הסנכרון מתחיל אוטומטית לאחר האישור באנדרואיד. בחיבור קיים פתחו פעם אחת את ג׳יני בטלפון.")
        }
        if g.device.archiveRev != nil, let total = g.device.archiveCount, let messages = g.device.archiveMessages {
            let stats = g.l("\(total.formatted()) chats · \(messages.formatted()) texts","\(total.formatted()) שיחות · \(messages.formatted()) הודעות")
            if g.device.archiveComplete==true {return stats + g.l(" · Saved on Mac"," · נשמרו במק")}
            if g.device.receivingHistory() {return stats + g.l(" · Syncing"," · בסנכרון")}
            return stats + g.l(" · Waiting for history. Open Genie on Android."," · ממתינים להיסטוריה. פתחו את ג׳יני באנדרואיד.")
        }
        if let time=g.phoneInbox.received {
            return g.l("Recent texts · ","הודעות אחרונות · ")+time.formatted(date:.abbreviated,time:.shortened)
        }
        return g.l("Waiting for the first chats. Keep Genie open on Android.",
                   "ממתינים לשיחות הראשונות. השאירו את ג׳יני פתוחה באנדרואיד.")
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
            VStack(alignment:.leading,spacing:12) {
            HStack(spacing:12) {
                Image(systemName:g.device.archiveComplete==true ? "checkmark.circle.fill":enabled ? "arrow.triangle.2.circlepath":"iphone.and.arrow.forward")
                    .font(.system(size:21)).foregroundStyle(accent)
                VStack(alignment:.leading,spacing:5) {
                    Text(g.l("Chats from Android","שיחות מאנדרואיד")).font(.headline)
                    Text(detail).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                }
                Spacer(minLength:0)
                if (g.inboxFailure || g.history.failed) && enabled {
                    Button(g.l("Retry","ניסיון חוזר")){g.inboxRev=nil;Task{await g.checkPhone();await g.refreshHistory(force:true)}}
                } else if available {
                    Button(g.l("View chats","הצגת שיחות")){g.openPhoneInbox()}
                }
                if enabled && manage {
                    Menu {
                        Button(g.l("Stop sync and remove copy","הפסקת סנכרון ומחיקת העותק"),role:.destructive){stopping=true}
                    } label:{Image(systemName:"ellipsis.circle").font(.title3)}
                        .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                        .accessibilityLabel(g.l("Manage chat sync","ניהול סנכרון שיחות"))
                }
            }
            if enabled && manage && g.device.awaitingArchive {HistoryProgress(g:g)}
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
    private var detail:String {
        if !g.linked {
            return g.l("Link WhatsApp once to send and receive even when your phone is off.",
                       "קישור חד־פעמי ל־WhatsApp מאפשר לשלוח ולקבל גם כשהטלפון כבוי.")
        }
        if g.phase != "online" {return g.l("Reconnecting WhatsApp on this Mac…","מתחברים מחדש ל־WhatsApp במק…")}
        return g.l("No matching chat in the WhatsApp account on this Mac yet.",
                   "עדיין אין שיחה תואמת בחשבון WhatsApp במק.")
    }
    var body: some View {
        if let room=row.phoneRoom,let grant=g.inboxGrant,grant==g.device.snapshotGrant,
           g.destination(row) != nil || g.replyBox.permitted(g.device) ||
           g.replyBox.attempt?.room==room || g.replyBox.drafts[room] != nil {
            PhoneReplyField(g:g,row:row,room:room,grant:grant).id(grant+room)
        } else {
            HStack(spacing:12) {
                Image(systemName:"internaldrive").font(.title2).foregroundStyle(.mint)
                VStack(alignment:.leading,spacing:3) {
                    Text(g.l("Saved on this Mac","נשמר במק")).font(.headline)
                    Text(detail).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                }
                Spacer()
                if g.history.threadBusy {ProgressView().controlSize(.small)}
                if !g.linked {
                    Button(g.l("Link WhatsApp","קישור WhatsApp")){g.linkWhatsApp()}
                        .buttonStyle(.borderedProminent).tint(.mint).foregroundStyle(.black)
                        .disabled(g.preparingLink || g.restartingPair)
                } else {
                    Button(g.l("My connections","החיבורים שלי")){g.panel = .devices}
                }
            }.controlSize(.large).padding(18)
        }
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
