import SwiftUI

// Derive the visible clock from the worker lifetime. Redisplay, a challenge
// and stale replies cannot extend this particular invitation.
struct PhoneInvitation {
    let action:String
    private var until:Date
    var browser:Bool {action=="internetBrowserQuick" || action=="addBrowserQuick"}
    var additional:Bool {action=="addBrowserQuick" || action=="addQuick"}
    var alternate:String {
        if additional {return browser ? "addQuick":"addBrowserQuick"}
        return browser ? "internetQuick":"internetBrowserQuick"
    }
    init(action:String="internetQuick",remaining:Int?=nil,now:Date=Date()) {
        self.action=action
        until=now.addingTimeInterval(Double(min(120000,max(0,remaining ?? 0)))/1000)
    }
    mutating func refresh(_ remaining:Int?,now:Date=Date()) {
        until=min(until,now.addingTimeInterval(Double(max(0,remaining ?? 0))/1000))
    }
    func seconds(_ now:Date)->Int {
        min(120,max(0,Int(ceil(until.timeIntervalSince(now)))))
    }
}

struct PhoneOnlyCode:View {
    @ObservedObject var g:Genie
    private var scope:String {
        if g.invitation.browser || g.invitation.additional {
            return g.l("Shares the device list and service status only.","שיתוף רשימת המכשירים ומצב השירותים בלבד.")
        }
        return g.l("Keep the code private. Choose what to sync on your phone.","שמרו על הקוד פרטי. בחרו בטלפון מה לסנכרן.")
    }
    var body:some View {
        TimelineView(.periodic(from:.now,by:1)) {clock in
            let left=g.invitation.seconds(clock.date)
            let browser=g.invitation.browser
            VStack(spacing:12) {
                if left>0,let image=g.qr.flatMap(NSImage.init(data:)) {
                    if let code=g.device.code,!code.isEmpty {
                        Image(systemName:"iphone.and.arrow.forward").font(.system(size:32)).foregroundStyle(.mint)
                        Text(g.l("Approve on your phone","אישור בטלפון בלבד")).font(.title2.bold())
                        Text(code).font(.system(size:40,weight:.medium,design:.monospaced))
                            .tracking(5).environment(\.layoutDirection,.leftToRight).foregroundStyle(.mint)
                        Text(g.l("If the digits match, confirm on your phone. This window will close automatically.",
                                 "אם הספרות תואמות, אשרו בטלפון. החלון ייסגר אוטומטית."))
                    } else {
                        Text(browser ? g.l("Scan in Genie on your iPhone or web app.","סרקו מתוך ג׳יני באייפון או באפליקציית הווב.") :
                             g.l("Scan with Android and approve on your phone.","סרקו באנדרואיד ואשרו בטלפון בלבד.")).font(.headline)
                        Image(nsImage:image).resizable().interpolation(.none).frame(width:219,height:219)
                            .padding(8).background(.white,in:RoundedRectangle(cornerRadius:14))
                            .accessibilityLabel(g.l("Scan with your phone","סריקה בטלפון"))
                    }
                    HStack(spacing:7) {
                        Image(systemName:"timer")
                        Text(g.l("Expires in","זמן שנותר"))
                        Text(String(format:"%d:%02d",left/60,left%60)).monospacedDigit().bold()
                            .environment(\.layoutDirection,.leftToRight)
                    }.font(.callout).foregroundStyle(left<=20 ? Color.orange:Color.mint)
                     .padding(.horizontal,13).padding(.vertical,6).background(.white.opacity(0.06),in:Capsule())
                    Text(scope).font(.callout).foregroundStyle(.secondary)
                    if (g.device.code ?? "").isEmpty && g.scanInternet {
                        Button(browser ? g.l("Use Android","צימוד אנדרואיד"):g.l("Use iPhone or web app","צימוד אייפון או אפליקציית ווב")){
                            Task{await g.checkPhone(g.invitation.alternate)}
                        }.buttonStyle(.borderless).foregroundStyle(.mint)
                    }
                } else {
                    Image(systemName:"clock.arrow.circlepath").font(.largeTitle).foregroundStyle(.mint)
                    Text(g.l("This code expired.","תוקף הקוד פג."))
                    Button(g.l("Get a new code","קוד חדש")){Task{await g.checkPhone(g.invitation.action)}}
                        .controlSize(.large).buttonStyle(.borderedProminent)
                }
            }.multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity)
        }
    }
}
