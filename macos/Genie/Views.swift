import SwiftUI

private let mint = Color(red:0.53,green:0.97,blue:0.91)
private let lilac = Color(red:0.77,green:0.73,blue:1)
private let ink = Color(red:0.06,green:0.09,blue:0.17)
private let sheen = LinearGradient(colors:[mint,Color(red:0.66,green:0.84,blue:1),lilac,Color(red:1,green:0.83,blue:0.91)],startPoint:.leading,endPoint:.trailing)
private let tile = RoundedRectangle(cornerRadius:16,style:.continuous)

struct Aurora: View {
    var body: some View {
        ZStack {
            Color(red:0.061,green:0.086,blue:0.157)
            RadialGradient(colors:[Color(red:0.13,green:0.36,blue:0.43),.clear],center:.topLeading,startRadius:0,endRadius:770)
            RadialGradient(colors:[Color(red:0.25,green:0.20,blue:0.39),.clear],center:.bottomTrailing,startRadius:0,endRadius:660)
        }.ignoresSafeArea()
    }
}
struct Mark: View {
    let size:CGFloat
    static let brand: NSImage = {
        let location = Bundle.main.url(forResource:"Brand",withExtension:"png") ?? Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("Brand.png")
        return NSImage(contentsOf:location) ?? NSApp.applicationIconImage
    }()
    var body: some View {
        Image(nsImage:Self.brand).resizable().interpolation(.high).frame(width:size,height:size)
            .clipShape(RoundedRectangle(cornerRadius:size*0.23,style:.continuous)).shadow(color:.black.opacity(0.18),radius:9,y:5)
            .accessibilityHidden(true)
    }
}
struct Line: View {
    var body: some View {
        Rectangle().fill(sheen).frame(height:1.5).shadow(color:mint.opacity(0.5),radius:7)
    }
}
struct Wave: Shape {
    var offset: Double
    func path(in rect:CGRect) -> Path {
        var path = Path()
        for i in 0...160 {
            let x = Double(i)/160
            let y = 0.5 + 0.43*sin(x * .pi)*sin(x*2.6 * .pi+offset)
            let point = CGPoint(x:rect.width*x,y:rect.height*y)
            if i == 0 {path.move(to:point)} else {path.addLine(to:point)}
        }
        return path
    }
}
struct BrandArt: View {
    var body: some View {
        ZStack {
            ForEach(0..<3) { i in
                Circle().stroke(.white.opacity(0.06+0.03*Double(i)),lineWidth:1).frame(width:CGFloat(364-65*i))
            }
            Circle().fill(RadialGradient(colors:[mint.opacity(0.21),.clear],center:.center,startRadius:10,endRadius:175)).frame(width:360)
            ForEach(0..<12) { i in
                Wave(offset:0.7+Double(i)*0.23).stroke(sheen,lineWidth:i == 11 ? 2:0.9)
                    .frame(height:192).opacity(i == 11 ? 0.85:0.24)
            }
            Mark(size:108).rotationEffect(.degrees(-8))
            Image(systemName:"sparkles").font(.system(size:31)).offset(x:90,y:-80).foregroundStyle(mint)
            Image(systemName:"sparkle").font(.system(size:17)).offset(x:-85,y:79).foregroundStyle(lilac)
        }.accessibilityHidden(true)
    }
}
struct ActionRow: View {
    let symbol:String, title:String, detail:String
    var primary = false
    let perform:()->Void
    @State private var hovered = false
    var body: some View {
        Button(action:perform) {
            HStack(spacing:14) {
                Image(systemName:symbol).font(.system(size:20,weight:.medium)).frame(width:38,height:38)
                    .background(primary ? Color.white.opacity(0.32):mint.opacity(0.1),in:Circle())
                    .foregroundStyle(primary ? ink:mint)
                VStack(alignment:.leading,spacing:4) {
                    Text(title).font(.system(size:16,weight:.semibold))
                    Text(detail).font(.system(size:13)).opacity(0.78).fixedSize(horizontal:false,vertical:true)
                }
                Spacer(minLength:4)
                Image(systemName:"chevron.forward").font(.system(size:13,weight:.bold)).opacity(0.65)
            }.foregroundStyle(primary ? ink:.white).padding(16).frame(maxWidth:.infinity,alignment:.leading)
                .background { if primary { tile.fill(sheen) } else { tile.fill(.white.opacity(hovered ? 0.13:0.065)) } }
                .overlay(tile.stroke(.white.opacity(hovered ? 0.4:0.14))).contentShape(tile)
        }.buttonStyle(.plain).onHover { hovered = $0 }
    }
}
struct Welcome: View {
    @ObservedObject var g: Genie
    var body: some View {
        HStack(spacing:0) {
            VStack(alignment:.leading,spacing:0) {
                HStack(spacing:10) { Mark(size:31); Text("Genie").font(.system(size:21,weight:.bold,design:.rounded)) }.padding(36)
                Spacer()
                BrandArt().frame(maxHeight:380)
                Spacer()
                HStack(spacing:6) {
                    Image(systemName:"lock.shield.fill").foregroundStyle(mint)
                    Text(g.l("Your data lives on this Mac","המידע שלך נשמר במק הזה"))
                }.font(.system(size:13,weight:.medium)).foregroundStyle(.secondary).padding(36)
            }.clipped()
            VStack(alignment:.leading,spacing:16) {
                HStack {
                    Spacer()
                    Button(g.hebrew ? "English":"עברית"){g.hebrew.toggle()}.buttonStyle(.plain).foregroundStyle(mint)
                }
                Spacer()
                Text(g.l("Welcome to Genie","ברוכים הבאים לג׳יני")).font(.system(size:33,weight:.bold,design:.rounded))
                Text(g.l("Start here, or bring your phone along.","אפשר להתחיל כאן או לקשר את הטלפון.")).font(.system(size:16)).foregroundStyle(.secondary).padding(.bottom,12)
                ActionRow(symbol:"iphone.and.arrow.forward",title:g.l("Link my phone","צימוד הטלפון שלי"),detail:g.l("Scan and approve on your phone to sync chats and profile","סריקה ואישור בטלפון לסנכרון שיחות ופרופיל"),primary:true){
                    Task{await g.checkPhone("internetQuick")}
                }
                ActionRow(symbol:"person.crop.circle",title:g.l("Genie account","חשבון Genie"),detail:g.l("Profile and other connection options","פרופיל ואפשרויות חיבור נוספות")){g.panel = .devices}
                if !g.linked {
                    ActionRow(symbol:"bubble.left.and.bubble.right",title:g.l("Connect WhatsApp","חיבור WhatsApp"),detail:g.l("Use a linked device on this Mac","התחברות כמכשיר מקושר עצמאי")){g.linkWhatsApp()}
                }
                Button { g.proceed(); g.setTab(.saved) } label: {
                    Text(g.l("Start on this Mac only","התחלה במק בלבד")).foregroundStyle(mint).padding(10).frame(maxWidth:.infinity)
                }.buttonStyle(.plain).font(.system(size:14,weight:.medium))
                Spacer()
            }.padding(30).frame(minWidth:412,idealWidth:508,maxWidth:550).background(.black.opacity(0.19))
        }
    }
}
struct Devices: View {
    @ObservedObject var g:Genie
    @State private var copied = false
    @State private var includeLayout = true

    // Clipboard is used only on an explicit tap. Clear this copy after 90
    // seconds, never a later clipboard item. Only the public routing address
    // is present, never the six-digit challenge or a device credential.
    private func copyEndpoint() {
        let current = g.phoneChange
        Task { @MainActor in
            guard let value=await g.remote.publicLink(),g.phoneChange==current,
                  g.canCopyRoutingLink else{return}
            let board=NSPasteboard.general
            let item=NSPasteboardItem()
            item.setString(value,forType:.string)
            item.setData(Data(),forType:NSPasteboard.PasteboardType("org.nspasteboard.TransientType"))
            board.clearContents()
            guard board.writeObjects([item]) else{return}
            let change=board.changeCount
            copied=true
            Task { @MainActor in
                try? await Task.sleep(for:.seconds(90))
                if board.changeCount==change {board.clearContents()}
            }
            try? await Task.sleep(for:.seconds(3))
            copied=false
        }
    }

    var body: some View {
        let wa = g.panel == .scanWA
        VStack(alignment:.leading,spacing:g.panel == .devices ? 20:14) {
            HStack {
                Mark(size:34)
                Text(g.l("My connections","החיבורים שלי")).font(.title2.bold())
                Spacer()
                Button { if g.panel == .devices { g.proceed() } else { g.cancel() } } label: {
                    Image(systemName:"xmark.circle.fill").font(.title2)
                }.buttonStyle(.plain).keyboardShortcut(.cancelAction).accessibilityLabel(g.l("Close","סגירה"))
            }
            if g.panel == .devices {
                Connections(g:g)
            } else {
                Text(wa ? g.l("Connect WhatsApp","חיבור WhatsApp") : g.scanInternet ? g.l("Link your phone","צימוד טלפון") : g.l("Link your Android phone","צימוד טלפון אנדרואיד")).font(.system(size:24,weight:.semibold))
                if !wa && g.phoneOnly {
                    PhoneOnlyCode(g:g)
                } else if wa && g.byNumber {
                    WhatsAppNumberPane(g:g)
                } else if !wa, let code = g.device.code, !code.isEmpty {
                    Text(g.l("Confirm matching digits. Linked devices share service status. This Mac will save the primary Android phone’s available WhatsApp text history if enabled during pairing.", "אשרו רק אם הספרות תואמות. המכשירים ישתפו את מצב השירותים. אם האפשרות נבחרה בצימוד, המק ישמור את היסטוריית הטקסט הזמינה של WhatsApp מהטלפון הראשי."))
                    Text(code).font(.system(size:42,weight:.medium,design:.monospaced)).tracking(6).foregroundStyle(mint).environment(\.layoutDirection,.leftToRight)
                    if g.device.approved == true {
                        Text(g.l("Finish linking on your phone.","השלימו את הצימוד בטלפון."))
                    } else {
                        if g.canEnrollProfile {
                            VStack(alignment:.leading,spacing:5) {
                                Toggle(g.l("Sync Genie profile and layout","סנכרון פרופיל Genie וסידור התיבה"),isOn:$includeLayout)
                                    .toggleStyle(.checkbox).font(.headline)
                                Text(g.l("If selected on Android, use the phone’s Genie ID and name or create an ID together. Sync channel order, Main and unread dots. Genie prepares WhatsApp linking when available. Confirm in WhatsApp.",
                                         "אם נבחר גם באנדרואיד, נשתמש במזהה Genie ובשם מהטלפון או ניצור מזהה משותף. נסנכרן את סדר הערוצים, ראשי וחיוויי קריאה. כשהשירות זמין, Genie תכין קוד קישור לאישור ב־WhatsApp."))
                                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                            }.padding(12).frame(maxWidth:.infinity,alignment:.leading)
                                .background(mint.opacity(0.08),in:RoundedRectangle(cornerRadius:14))
                        }
                        Button(g.l("Codes match","הקודים זהים")) {
                            let action = includeLayout && g.canEnrollProfile ? "approvePersonal":"approve"
                            Task{await g.checkPhone(action,member:code)}
                        }.controlSize(.large).buttonStyle(.borderedProminent)
                    }
                } else {
                    Text(wa ? g.l("On your phone, open WhatsApp → Linked devices → Link a device and scan this code.","פתחו בטלפון את WhatsApp, בחרו מכשירים מקושרים ואז קישור מכשיר וסרקו את הקוד.") : g.scanInternet ? g.l("Scan with your phone. If the camera shows text, paste the link in My connections → Link or manage a Mac. A relay may see network addresses.","סרקו במצלמה. אם מוצג טקסט, הדביקו את הקישור ב״החיבורים שלי״ ← ״צימוד וניהול מק״. שרת ממסר עשוי לראות כתובות רשת.") : g.l("On the same Wi-Fi, scan with your camera. If you get text, paste it in My connections → Link or manage a Mac.","התחברו לאותה רשת אלחוטית וסרקו. אם מוצג טקסט, הדביקו אותו ב״החיבורים שלי״ ← ״צימוד וניהול מק״.")).font(.body).lineSpacing(3).fixedSize(horizontal:false,vertical:true)
                    Group {
                        if let data = g.qr, let image = NSImage(data:data) {
                            Image(nsImage:image).resizable().interpolation(.none).frame(width:208,height:208).padding(8).background(.white,in:tile).accessibilityLabel(g.l("Scan with your phone","סריקה בטלפון"))
                        } else if !wa || ["expired","error","idle","offline"].contains(g.phase) {
                            VStack { Text(g.l("This code isn’t available.","הקוד לא זמין."))
                                Button(g.l("Get a new code","קוד חדש")){ if wa { g.linkWhatsApp() } else { Task {await g.checkPhone(g.device.paired == true ? "add" : g.scanInternet ? "internet":"start")} } }
                            }.frame(height:156)
                        } else { ProgressView().frame(height:164) }
                    }.frame(maxWidth:.infinity)
                    if wa {
                        Button(g.l("Link with a phone number","קישור באמצעות מספר טלפון")){g.selectPhoneNumber()}
                            .buttonStyle(.borderless).foregroundStyle(mint)
                    }
                    if !wa && g.canCopyRoutingLink {
                        Button {copyEndpoint()} label:{
                            Label(copied ? g.l("Copied","הועתק") : g.l("Copy phone link","העתקת קישור לטלפון"),systemImage:copied ? "checkmark":"doc.on.doc")
                        }.buttonStyle(.borderless).foregroundStyle(mint).disabled(copied)
                    }
                    Label(wa ? g.l("Keep the code private.","שמרו על הקוד פרטי.") : g.l("Valid for 2 minutes. Linked devices see names, account labels and service status. Web links are directory only.","הקוד תקף לשתי דקות. מכשירים מקושרים רואים שמות, תוויות חשבון ומצב שירותים. בדפדפן מוצג הלוח בלבד."),systemImage:"lock").font(.callout).foregroundStyle(.secondary)
                }
            }
        }.disabled(g.preparingLink).overlay { if g.preparingLink { LinkProgress(g:g) } }.padding(30).frame(width:g.panel == .devices ? 620:455).background(Aurora()).clipShape(RoundedRectangle(cornerRadius:24)).overlay(RoundedRectangle(cornerRadius:24).stroke(.white.opacity(0.16))).shadow(radius:32)
    }
}
struct ContactIcon:View {
    var row: Chat?
    var body:some View {
        ZStack {
            Circle().fill(LinearGradient(colors:[mint.opacity(0.4),lilac.opacity(0.45)],startPoint:.topLeading,endPoint:.bottomTrailing))
            if let data = row?.avatar?.bytes,let pic = NSImage(data:data) {
                Image(nsImage:pic).resizable().scaledToFill()
            } else if let row {
                Text(String(row.name.prefix(1))).font(.system(size:17,weight:.bold))
            } else { Image(systemName:"bookmark.fill") }
        }.frame(width:42,height:42).clipShape(Circle())
    }
}
struct Sidebar:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(spacing:14) {
            HStack(spacing:10) {
                Mark(size:29)
                Text("Genie").font(.system(size:23,weight:.bold,design:.rounded))
                Spacer()
                Button {g.panel = .devices} label: {
                    Image(systemName:"laptopcomputer.and.iphone").font(.system(size:18)).foregroundStyle(g.device.online == true ? mint:.white)
                }.help(g.l("My connections","החיבורים שלי")).keyboardShortcut(",",modifiers:.command)
            }.padding(.horizontal,18)
            HStack {
                Image(systemName:"magnifyingglass")
                TextField(g.l("Search chats","חיפוש בשיחות"),text:$g.query).textFieldStyle(.plain)
                if !g.query.isEmpty { Button {g.query=""} label:{Image(systemName:"xmark.circle.fill")} }
            }.font(.system(size:14)).padding(11).background(.black.opacity(0.23),in:Capsule()).padding(.horizontal,14).disabled(g.activeSources.count==1)
            if g.tab != .saved {
                if g.activeSources.count > 1 {
                    ScrollView(.horizontal,showsIndicators:false){HStack {
                        ForEach(g.activeSources,id:\.self){id in
                            Button {g.setTab(g.tab);g.source=id} label:{
                                HStack(spacing:5){
                                    Text(id=="main" ? g.l("Main","ראשי"):id=="phone" ? g.l("From phone","מהטלפון"):Sources.name(id)).lineLimit(1)
                                    if g.showDot(id){Circle().fill(mint).frame(width:6,height:6)}
                                }.foregroundStyle(g.source==id ? mint:Color.secondary)
                            }.buttonStyle(.plain)
                        }
                        Spacer()
                    }.padding(.horizontal,18)}.frame(height:20)
                }
                HStack {
                    ForEach(Filter.allCases,id:\.self) { filter in
                        Button {
                            g.filter = filter
                        } label:{
                            Text(filter == .all ? g.l("All","הכול") : filter == .favorites ? g.l("Favorites","מועדפים") : g.l("Unread","לא נקראו"))
                                .font(.system(size:12,weight:.medium)).padding(.horizontal,12).padding(.vertical,6)
                                .background(g.filter == filter ? mint.opacity(0.17):.white.opacity(0.05),in:Capsule()).foregroundStyle(g.filter == filter ? mint:Color.secondary)
                        }
                    }
                    Spacer(minLength:0)
                }.padding(.horizontal,15)
            }
            ScrollView {
                LazyVStack(spacing:3) {
                    if g.tab == .saved {
                        HStack {
                            ContactIcon(row:nil)
                            VStack(alignment:.leading,spacing:4) {Text(g.title).font(.headline);Text(g.l("Private notes and photos","פתקים ותמונות פרטיים")).foregroundStyle(.secondary)}
                            Spacer()
                        }.padding(12).background(.white.opacity(0.08),in:tile)
                    } else if g.activeSources.count==1 && (g.device.paired==true || g.linkRestore != .idle) {
                        ActionRow(symbol:"laptopcomputer.and.iphone",title:g.l("My connections","החיבורים שלי"),detail:g.l("Set up services on this Mac","הגדרת השירותים במק הזה")){g.panel = .devices}
                    } else if g.activeSources.count==1 {
                        ActionRow(symbol:"plus",title:g.l("Connect WhatsApp","חיבור WhatsApp"),detail:g.l("Start with a QR code","התחלה עם קוד QR")){g.linkWhatsApp()}
                    } else {
                        ForEach(g.visible) { row in
                            Button {g.together=true;g.show(row)} label:{
                                HStack(spacing:11) {
                                    ContactIcon(row:row)
                                    VStack(alignment:.leading,spacing:5) {
                                        HStack {Text(row.name).font(.system(size:15,weight:.semibold)).lineLimit(1);Spacer()
                                            Text(Date(timeIntervalSince1970:row.at/1000),style:.time).font(.caption).foregroundStyle(row.unread>0 ? mint:Color.secondary)
                                        }
                                        HStack {
                                            Image(systemName:row.provider=="phone" ? "iphone":Sources.icon(row.channel)).font(.caption2).help(row.provider=="phone" ? g.l("From phone","מהטלפון"):Sources.name(row.channel))
                                            if row.combined==true {Image(systemName:"link").font(.caption2)}
                                            if row.pinned { Image(systemName:"pin.fill").font(.caption2) }
                                            if let d = row.draftPreview,!d.isEmpty {
                                                Text(g.l("Draft · ","טיוטה · ")+d).foregroundStyle(mint).lineLimit(1)
                                            } else {
                                                Text(row.kind=="audio" ? g.l("Voice message","הודעה קולית") : row.kind=="photo" ? g.l("Photo","תמונה") : row.text).lineLimit(1)
                                            }
                                            Spacer(minLength:1)
                                            if row.unread>0 { Text("\(row.unread)").font(.caption.bold()).foregroundStyle(ink).padding(.horizontal,6).padding(.vertical,2).background(mint,in:Capsule()) }
                                        }.foregroundStyle(.secondary)
                                    }
                                }.padding(11).background(g.selected?.id == row.id ? .white.opacity(0.12):.clear,in:tile).contentShape(tile)
                            }.contextMenu{ChatDecisions(g:g,row:row)}
                                .onChange(of:g.panel==nil ? g.sentPreviewTime(row):nil,initial:true){_,timestamp in
                                    if let timestamp {g.importTiming.renderedOutgoing(timestamp)}
                                }
                        }
                        if let offset=g.history.more, g.source=="phone" || g.source=="main" && g.allowedOnMain("whatsapp") {
                            Button(g.l("More conversations","שיחות נוספות")) {Task {await g.refreshHistory(append:true)}}
                                .foregroundStyle(mint).padding(10).disabled(g.history.fetching)
                                .task(id:offset) {await g.refreshHistory(append:true)}
                        }
                        if g.moreMail && (g.source=="gmail" || g.source=="main" && g.allowedOnMain("gmail")) {Button(g.l("More email","עוד הודעות דואר")){Task{await g.listMail(append:true)}}.foregroundStyle(mint).padding(10)}
                        if g.moreTelegram && (g.source=="telegram" || g.source=="main" && g.allowedOnMain("telegram")) {Button(g.l("More Telegram chats","עוד שיחות מטלגרם")){Task{_=await g.listTelegram(append:true)}}.foregroundStyle(mint).padding(10)}
                        if g.hasRows && (g.source=="whatsapp" || g.source=="main" && g.allowedOnMain("whatsapp")) { Button(g.l("Load more","עוד שיחות")) {Task{await g.list(append:true)}}.foregroundStyle(mint).padding(10) }
                        if g.visible.isEmpty {
                            if g.device.snapshotGrant != nil && g.device.archiveComplete != true && g.phoneInbox.rows.isEmpty && g.query.isEmpty && (g.source=="main" || g.source=="phone") {
                                Label(g.device.online==true ? g.l("Loading recent chats…","טוענים שיחות אחרונות…"):g.l("Waiting for phone","ממתינים לטלפון"),systemImage:"arrow.triangle.2.circlepath").foregroundStyle(.secondary).padding()
                            } else {Text(g.l("No chats here yet","אין כאן שיחות עדיין")).foregroundStyle(.secondary).padding()}
                        }
                    }
                }.padding(.horizontal,8)
            }
            Divider()
            HStack {
                nav(.chats,"bubble.left.and.bubble.right",g.l("Chats","שיחות"))
                nav(.saved,"bookmark",g.l("Saved","שמורים"))
                nav(.archive,"archivebox",g.l("Archive","ארכיון"))
            }.padding(.bottom,14)
        }.buttonStyle(.plain).padding(.top,31).frame(minWidth:292,idealWidth:330,maxWidth:395,maxHeight:.infinity).background(.black.opacity(0.19))
    }
    func nav(_ tab:Tab,_ icon:String,_ title:String)->some View {
        Button { g.setTab(tab) } label: {
            VStack(spacing:6) {
                Image(systemName:icon+(tab == g.tab ? ".fill":"")).font(.system(size:17))
                Text(title).font(.system(size:12,weight:.medium))
            }.foregroundStyle(g.tab == tab ? mint:Color.secondary).frame(maxWidth:.infinity).contentShape(Rectangle())
        }
    }
}
struct Bubble:View {
    @ObservedObject var g:Genie
    let post:Post
    @State private var thumbnail:NSImage?
    var body:some View {
        HStack {
            if post.mine { Spacer(minLength:64) }
            VStack(alignment:.leading,spacing:6) {
                if !post.mine, let name = post.sender, !name.isEmpty {Text(name).font(.caption.bold()).foregroundStyle(mint)}
                if post.kind == "photo" {
                    Button {Task {await g.photo(post)}} label:{
                        if let photo = thumbnail {
                            Image(nsImage:photo).resizable().scaledToFit().frame(maxWidth:292,maxHeight:220).clipShape(RoundedRectangle(cornerRadius:12))
                        } else if post.id == g.opening { ProgressView().controlSize(.small).padding() } else { Label(g.l("View photo","הצג תמונה"),systemImage:"photo").font(.headline).padding(12) }
                    }.buttonStyle(.plain)
                    .accessibilityLabel(g.l("View photo","הצגת תמונה"))
                    .task(id:post.id) {
                        let saved = g.tab == .saved
                        let value = post
                        let cg = await Task.detached {
                            guard let data = value.localPhoto ?? (saved ? LocalJournal.photo(value.id):nil),
                                  let source = CGImageSourceCreateWithData(data as CFData, nil),
                                  let image = CGImageSourceCreateThumbnailAtIndex(source,0,[kCGImageSourceCreateThumbnailFromImageAlways:true,kCGImageSourceThumbnailMaxPixelSize:580] as CFDictionary) else {return CGImage?.none}
                            return image
                        }.value
                        thumbnail = cg.map { NSImage(cgImage:$0,size:.zero) }
                    }
                }
                HStack(alignment:.bottom,spacing:12) {
                    let body = post.kind == "photo" ? (post.caption ?? (post.localPhoto == nil && g.tab != .saved ? "" : post.text)) : post.text
                    if !body.isEmpty {Text(body).font(.system(size:15)).textSelection(.enabled).lineSpacing(2).fixedSize(horizontal:false,vertical:true)}
                    HStack(spacing:4) {
                        Text(Date(timeIntervalSince1970:post.at/1000),style:.time)
                        if post.mine && g.tab != .saved { Image(systemName:post.pending == true ? "clock":"checkmark") }
                    }.font(.system(size:11)).opacity(0.66).fixedSize()
                }
            }.padding(.vertical,10).padding(.horizontal,14)
                .foregroundStyle(post.mine ? ink:.white)
                .background { if post.mine { tile.fill(LinearGradient(colors:[Color(red:0.65,green:0.94,blue:0.94),Color(red:0.81,green:0.80,blue:1)],startPoint:.topLeading,endPoint:.bottomTrailing)) } else { tile.fill(.white.opacity(0.1)) } }
                .overlay(tile.stroke(.white.opacity(0.11)))
            if !post.mine { Spacer(minLength:64) }
        }
    }
}
struct ThreadView:View {
    @ObservedObject var g: Genie
    @FocusState var composing:Bool
    var body:some View {
        let alternate=g.otherRoute
        let both=g.together && alternate != nil && g.otherLoaded == alternate?.id
        let sequence=g.timeline
        return VStack(spacing:0) {
            HStack(spacing:12) {
                ContactIcon(row:g.selected)
                VStack(alignment:.leading,spacing:3){
                    Text(g.title).font(.title3.bold()).lineLimit(1)
                    Text(g.tab == .saved ? g.l("Only you · On this Mac","רק לך · במק הזה") : g.selected?.provider=="phone" ? g.l("WhatsApp · From Android","WhatsApp · מאנדרואיד") : g.selected?.provider=="gmail" ? g.l("Gmail · Read only","Gmail · קריאה בלבד") : g.selected?.provider=="telegram" ? "Telegram" : ("WhatsApp · " + (g.phase == "online" ? g.l("Connected directly","מחובר ישירות") : g.phase == "connecting" ? g.l("Connecting…","מתחבר…") : g.l("Offline · Drafts available","לא מחובר · אפשר לכתוב טיוטה")))).font(.callout).foregroundStyle(.secondary)
                }
                Spacer()
                if g.tab == .saved && !g.local.posts.isEmpty {
                    Menu { Button(g.l("Delete last note","מחיקת הפתק האחרון"),role:.destructive) {g.removeLast()} } label:{ Image(systemName:"ellipsis.circle") }.menuStyle(.borderlessButton).fixedSize()
                }
            }.padding(16)
            Divider()
            if let row=g.selected,let other=alternate {
                RouteBar(g:g,row:row,other:other)
                Divider()
            }
            if g.loading { Spacer();ProgressView();Spacer() }
            else if sequence.isEmpty && g.selected?.provider=="phone" {
                Spacer()
                Label(g.l("No recent texts to display","אין הודעות טקסט אחרונות להצגה"),systemImage:"text.bubble").foregroundStyle(.secondary)
                Spacer()
            } else if sequence.isEmpty {
                Spacer()
                Image(systemName:"square.and.pencil").font(.system(size:34)).foregroundStyle(mint).padding()
                Text(g.l("A little space for yourself","מקום קטן בשבילך")).font(.title2.bold())
                Text(g.l("Write a note or add a photo.","אפשר לכתוב פתק או להוסיף תמונה.")).foregroundStyle(.secondary).padding(7)
                Spacer()
            } else {
                ScrollViewReader { scroll in
                    ScrollView {
                        LazyVStack(spacing:7){
                            if g.hasHistory && g.tab != .saved, let jid = g.selected?.id {
                                Button(g.l("Earlier messages","הודעות קודמות")) {
                                    let anchor=sequence.first?.id
                                    Task {
                                        await g.loadChat(jid,older:true)
                                        if let anchor,g.selected?.id==jid {scroll.scrollTo(anchor,anchor:.top)}
                                    }
                                }.disabled(g.history.threadBusy)
                            }
                            if g.hasEarlierTexts {
                                Button(g.l("Earlier messages from Android","הודעות קודמות מאנדרואיד")) {
                                    let anchor=sequence.first?.id
                                    let key=g.earlierKey
                                    Task {
                                        await g.loadEarlierTexts(older:true)
                                        if let anchor,key==g.earlierKey {scroll.scrollTo(anchor,anchor:.top)}
                                    }
                                }.disabled(g.earlier.busy)
                            }
                            ForEach(sequence) { entry in
                                if entry.channel=="phone", g.selected?.provider==nil, entry.post.id==g.earlier.items.first?.id {
                                    Label(g.l("Earlier texts · Saved from Android","הודעות קודמות · נשמרו מאנדרואיד"),systemImage:"iphone").font(.caption).foregroundStyle(.secondary)
                                }
                                VStack(alignment:entry.post.mine ? .trailing:.leading,spacing:3){
                                    if both {
                                        Label(Sources.name(entry.channel),systemImage:Sources.icon(entry.channel)).font(.caption2).foregroundStyle(.secondary)
                                    }
                                    if entry.secondary && entry.post.kind=="photo" {
                                        Button(g.l("Open photo in WhatsApp","פתיחת תמונה ב־WhatsApp")){
                                            if let alternate=g.otherRoute {g.together=false;g.show(alternate)}
                                        }
                                    }else{Bubble(g:g,post:entry.post)}
                                }.environment(\.layoutDirection,.leftToRight).id(entry.id)
                            }
                        }.padding(20)
                    }.defaultScrollAnchor(.bottom)
                    .onChange(of:g.lastSent) { _,_ in
                        if let id = sequence.last?.id {withAnimation(.easeOut(duration:0.17)){ scroll.scrollTo(id,anchor:.bottom) }}
                    }
                }
            }
            Line()
            if let jid = g.selected?.id, let pending = g.unsent[jid] {
                Button(g.l("Recover unsent draft","שחזור טיוטה שלא נשלחה")) {
                    g.draft = pending.text
                    g.picked = pending.localPhoto.map {FilePick(data:$0)}
                    g.unsent[jid] = nil
                }.disabled(!g.draft.isEmpty || g.picked != nil).padding(.top,7)
            }
            if let file = g.picked, let photo = NSImage(data:file.data) {
                HStack {
                    Image(nsImage:photo).resizable().scaledToFit().frame(width:76,height:60).clipShape(RoundedRectangle(cornerRadius:9))
                    Button { g.picked = nil } label:{Image(systemName:"xmark.circle.fill")}.buttonStyle(.plain).accessibilityLabel(g.l("Remove","הסרה"))
                    Spacer()
                }.padding(.horizontal).padding(.top)
            }
            if let row=g.selected, row.provider=="phone" {
                CopiedThreadFooter(g:g,row:row)
            } else {
                HStack(alignment:.bottom,spacing:10) {
                    HStack(spacing:14) {
                        Button{g.choose()} label:{Image(systemName:"paperclip").font(.system(size:19))}.buttonStyle(.plain).accessibilityLabel(g.l("Attach photo","צירוף תמונה")).keyboardShortcut("o",modifiers:.command).disabled(g.selected?.provider != nil)
                        TextField(g.l("Message","הודעה"),text:$g.draft,axis:.vertical).lineLimit(1...6).textFieldStyle(.plain).font(.system(size:15)).focused($composing)
                            .onKeyPress(keys:[.return],phases:.down) { event in
                                if event.modifiers.contains(.shift) {return .ignored}
                                g.send();composing = true;return .handled
                            }
                            .onChange(of:g.draft) { _,_ in g.scheduleDraft() }
                    }.padding(.horizontal,16).padding(.vertical,12).frame(minHeight:44).background(.white.opacity(0.07),in:RoundedRectangle(cornerRadius:22)).overlay(RoundedRectangle(cornerRadius:22).stroke(composing ? mint.opacity(0.65):.white.opacity(0.17)))
                    Button { g.send();composing = true } label:{
                        Image(systemName:"arrow.up").font(.system(size:19,weight:.bold)).foregroundStyle(ink).frame(width:43,height:43).background(sheen,in:Circle())
                    }.buttonStyle(.plain).disabled(!g.canTransmit || g.sending || (g.draft.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty && g.picked == nil)).accessibilityLabel(g.l("Send","שליחה")).keyboardShortcut(.return,modifiers:.command)
                }.padding(17).disabled(g.loading || !g.canSend)
            }
        }.task(id:otherKey){await g.fetchOther()}
    }
    private var otherKey:String {
        guard g.together,let row=g.otherRoute else{return ""}
        return row.id+"/"+String(row.at)+"/"+String(g.telegramRevision ?? 0)
    }
}
struct PhotoView:View {
    @ObservedObject var g:Genie
    let item:OpenImage
    @State var scale:CGFloat = 1
    var body:some View {
        VStack(spacing:12) {
            HStack {
                Text(item.fromPhone ? g.l("From my phone","מהטלפון שלי"):g.l("Photo","תמונה")).font(.title2.bold())
                Spacer()
                if !g.feedback.isEmpty {Text(g.feedback).foregroundStyle(mint)}
                if g.device.hasPhone && !item.fromPhone {
                    Button {Task {await g.sendToPhone(item)}} label:{ Label(g.l("View on phone","הצגה בטלפון"),systemImage:"iphone") }.disabled(g.device.queued == true)
                }
                Button { g.preview = nil } label:{ Image(systemName:"xmark") }.keyboardShortcut(.cancelAction).accessibilityLabel(g.l("Close","סגירה"))
            }
            GeometryReader { geometry in
                if let pic = NSImage(data:item.data) {
                    ScrollView([.horizontal,.vertical]) {
                        Image(nsImage:pic).resizable().scaledToFit().frame(width:geometry.size.width*scale,height:geometry.size.height*scale)
                            .onTapGesture(count:2){scale = scale == 1 ? 2 : 1}
                    }.defaultScrollAnchor(.center)
                }
            }
            HStack { Image(systemName:"minus.magnifyingglass"); Slider(value:$scale,in:1...4).frame(width:150).accessibilityLabel(g.l("Zoom","הגדלה")); Image(systemName:"plus.magnifyingglass") }
        }.padding(24).background(Color.black.opacity(0.88))
    }
}
struct DesktopView:View {
    @ObservedObject var g:Genie
    @Environment(\.accessibilityReduceMotion) var reduce
    var body:some View {
        ZStack {
            Aurora()
            if g.panel == .start {Welcome(g:g).disabled(g.preparingLink || g.restartingPair || g.linkRestore != .idle).overlay {if g.preparingLink {LinkProgress(g:g)}}}
            else {
                HSplitView {
                    Sidebar(g:g)
                    Group {
                        if g.selected != nil || g.tab == .saved { ThreadView(g:g) }
                        else {
                            GeometryReader { geo in
                                ScrollView {
                                    VStack(spacing:10) {
                                        Mark(size:g.device.hasPhone ? 44:74).padding(6)
                                        Text((g.device.genieProfile?.name).flatMap { $0.isEmpty ? nil : $0 }.map { g.l("Welcome, ","שלום, ") + $0 } ?? "Genie").font(.system(size:26,weight:.bold,design:.rounded))
                                        TimelineView(.periodic(from:.now,by:10)) {clock in
                                            let plan = g.setup(at:clock.date)
                                            VStack(spacing:14) {
                                                if g.quickLink {QuickLinkCard(g:g).frame(maxWidth:390)}
                                                if g.restartingPair {RestartPairing(g:g).frame(maxWidth:390)}
                                                else {
                                                    ChatSyncCard(g:g).frame(maxWidth:390)
                                                    SyncJourney(g:g).frame(maxWidth:390)
                                                }
                                                if !plan.actions.isEmpty {
                                                    FinishOnMac(g:g,plan:plan).frame(maxWidth:390)
                                                } else if plan.waiting {
                                                    Label(g.l("Phone linked · Waiting for service status","הטלפון מקושר · ממתינים למצב השירותים"),systemImage:"iphone").foregroundStyle(mint)
                                                } else {
                                                    Text(g.l("Choose a chat or open Saved to keep a note.","בחרו שיחה או פתחו את השמורים כדי לכתוב פתק.")).foregroundStyle(.secondary)
                                                }
                                                if plan.hasSIM {
                                                    Label(g.l("SMS stays on the phone with the SIM.","הודעות SMS נשארות בטלפון עם כרטיס ה־SIM."),systemImage:"simcard").font(.callout).foregroundStyle(.secondary)
                                                }
                                                if !g.linked || g.device.paired == true {
                                                    Button(g.l("My connections","החיבורים שלי")){g.panel = .devices}.controlSize(.large)
                                                }
                                            }
                                        }
                                    }.padding(.vertical,18).frame(maxWidth:.infinity,minHeight:geo.size.height)
                                }
                            }
                        }
                    }.frame(minWidth:475,maxWidth:.infinity,maxHeight:.infinity)
                }.disabled(g.panel != nil || g.preview != nil).accessibilityHidden(g.panel != nil || g.preview != nil)
            }
            if let item = g.preview { PhotoView(g:g,item:item) }
            if g.panel != nil && g.panel != .start {
                Color.black.opacity(0.4).ignoresSafeArea()
                if g.panel == .account {AccountPane(g:g)} else if g.panel == .recovery {RecoveryPanel(g:g)} else if g.panel == .telegram { TelegramPane(g:g) } else if g.panel == .gmail {MailPane(g:g)} else {Devices(g:g)}
            }
            VStack {
                if let item = g.incoming, g.panel == nil, g.preview == nil {
                    Button { g.preview = item; g.incoming = nil } label:{Label(g.l("View photo from phone","הצגת תמונה מהטלפון"),systemImage:"iphone")}.controlSize(.large).padding()
                }
                Spacer()
                if !g.error.isEmpty {
                    Button {g.error = ""} label: {HStack {Image(systemName:"exclamationmark.circle");Text(g.error);Image(systemName:"xmark")}.padding(14).background(.regularMaterial,in:tile)}.buttonStyle(.plain).padding()
                }
            }
        }.animation(reduce ? nil:.easeInOut(duration:0.18),value:g.panel)
            .environment(\.locale,Locale(identifier:g.hebrew ? "he_IL":"en_US"))
            .environment(\.layoutDirection,g.hebrew ? .rightToLeft:.leftToRight)
            .preferredColorScheme(.dark).tint(mint)
            .frame(minWidth:820,minHeight:586)
    }
}
