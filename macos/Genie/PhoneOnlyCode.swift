import SwiftUI

/// The invitation is visible only here. Phone approval is required even when
/// the local profile is vacant. Older peers use a separate two-sided code.
struct PhoneOnlyCode:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(spacing:14) {
            if let image=g.qr.flatMap(NSImage.init(data:)) {
                if let code=g.device.code,!code.isEmpty {
                    Image(systemName:"iphone.and.arrow.forward")
                        .font(.system(size:38)).foregroundStyle(.mint)
                    Text(g.l("Approve on your phone","אישור בטלפון בלבד"))
                        .font(.title2.bold())
                    Text(code).font(.system(size:40,weight:.medium,design:.monospaced))
                        .tracking(5).environment(\.layoutDirection,.leftToRight)
                        .foregroundStyle(.mint)
                    Text(g.l("If the numbers match, tap Link on Android. This Mac will open your inbox automatically.",
                             "אם הספרות תואמות, אשרו את הקישור באנדרואיד. התיבה תיפתח כאן אוטומטית."))
                    Button(g.l("New code","קוד חדש")){Task{await g.checkPhone("internetQuick")}}
                } else {
                    Text(g.l("Scan with Android and approve on your phone.","סרקו באנדרואיד ואשרו בטלפון בלבד.")).font(.headline)
                    Image(nsImage:image).resizable().interpolation(.none).frame(width:238,height:238)
                        .padding(6).background(.white,in:RoundedRectangle(cornerRadius:14))
                        .accessibilityLabel(g.l("Scan with your phone","סריקה בטלפון"))
                    Text(g.l("Private code · 2 minutes. Only scan with your own phone. Your phone chooses which chats and profile settings to sync.",
                             "קוד אישי לשתי דקות. יש לסרוק רק בטלפון שלכם. בחרו בטלפון אילו נתונים לסנכרן."))
                        .foregroundStyle(.secondary).font(.callout)
                }
            } else {
                Image(systemName:"clock.arrow.circlepath").font(.largeTitle).foregroundStyle(.mint)
                Text(g.l("The invitation ended. Scan a new code to try again.","ההזמנה הסתיימה. סרקו קוד חדש כדי לנסות שוב."))
                Button(g.l("Get a new code","קוד חדש")){Task{await g.checkPhone("internetQuick")}}
                    .controlSize(.large).buttonStyle(.borderedProminent)
            }
            if (g.device.code ?? "").isEmpty {
                Button(g.l("iPhone or earlier Genie version","אייפון או גרסה קודמת של ג׳יני")){
                    Task{await g.checkPhone("internet")}
                }.buttonStyle(.plain).foregroundStyle(.mint)
            }
        }.multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true).frame(maxWidth:.infinity)
    }
}
