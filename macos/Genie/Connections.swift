import SwiftUI

struct Connections: View {
    @ObservedObject var g: Genie
    @State private var byService = false
    @State private var revoke: DirectoryDevice?
    @State private var unlinkWA = false
    private let accent = Color(red:0.53,green:0.97,blue:0.91)
    private let tile = RoundedRectangle(cornerRadius:16,style:.continuous)

    private func state(_ id: String) -> (String, String, Color) {
        switch id {
        case "active": return (g.l("Active","פעיל"),"checkmark.circle.fill",accent)
        case "syncing": return (g.l("Syncing","בסנכרון"),"arrow.triangle.2.circlepath",.cyan)
        case "action": return (g.l("Sign in","כניסה"),"arrow.forward.circle",.orange)
        case "paused": return (g.l("Paused","מושהה"),"pause.circle",.secondary)
        case "dependent": return (g.l("Needs phone","תלוי בטלפון"),"iphone",.orange)
        case "offline": return (g.l("Offline","לא מחובר"),"wifi.slash",.secondary)
        default: return (g.l("Unknown","לא ידוע"),"questionmark.circle",.secondary)
        }
    }
    private func status(_ s: DirectoryService, stale: Bool = false) -> some View {
        let label = stale ? (g.l("Last known","דיווח אחרון")+" · "+state(s.state).0,"clock",Color.secondary) : state(s.state)
        return Label(label.0, systemImage:label.1)
            .font(.callout.weight(.medium)).foregroundStyle(stale ? Color.secondary : label.2)
            .lineLimit(1).fixedSize()
    }
    private func open(_ id: String) {
        if id == "whatsapp" && g.linked {unlinkWA=true}
        else {g.openLocalProvider(id)}
    }
    private var codexRow: some View {
        HStack(spacing:10) {
            Image(systemName:"terminal").frame(width:22).foregroundStyle(accent)
            Text("Codex CLI").fontWeight(.medium)
            Text(g.l("Local only","מקומי בלבד")).font(.caption).foregroundStyle(.secondary)
            Spacer()
            if g.checkingCodex {
                ProgressView().controlSize(.small)
            } else {
                switch g.codexLogin {
                case .signedIn:Text(g.l("Signed in","בוצעה כניסה")).foregroundStyle(accent)
                case .checkLogin:Text(g.l("Check sign-in","לבדוק כניסה")).foregroundStyle(.orange)
                case .unavailable:Text(g.l("Not detected","לא זוהה")).foregroundStyle(.secondary)
                case .unknown:Text(g.l("Unknown","לא ידוע")).foregroundStyle(.secondary)
                }
            }
            Button{Task{await g.refreshCodex()}} label:{Image(systemName:"arrow.clockwise")}
                .disabled(g.checkingCodex).buttonStyle(.borderless)
                .accessibilityLabel(g.l("Check local Codex sign-in","בדיקת הכניסה המקומית ל־Codex"))
        }.help(g.l("Local CLI sign-in only. No chats or tools are shared.","כניסה מקומית לשורת הפקודה בלבד. אין שיתוף שיחות או כלים."))
    }
    private func localRow(_ s: DirectoryService, grouped: Bool = false) -> some View {
        HStack(spacing:10) {
            Image(systemName:grouped ? "laptopcomputer" : Sources.icon(s.id))
                .frame(width:22).foregroundStyle(accent)
            Text(grouped ? g.l("This Mac","המק הזה") : Sources.name(s.id)).fontWeight(.medium)
            if s.id=="gmail" {Text(g.l("Read only","קריאה בלבד")).foregroundStyle(.secondary).font(.caption)}
            else if s.state=="active" {
                Text(g.l("Direct · Send & receive","ישיר · שליחה וקבלה")).foregroundStyle(.secondary).font(.caption)
            }
            Spacer()
            if s.state=="offline" && s.id=="gmail" {
                Button(g.l("Refresh","רענון")){ Task {await g.listMail()} }
            }
            Button {
                if s.state=="active" {
                    g.proceed()
                    g.setTab(.chats)
                    g.source=s.id
                } else if s.id=="whatsapp" && g.linked {g.proceed();g.setTab(.chats);g.source=s.id}
                else {open(s.id)}
            } label: {
                HStack(spacing:8) {
                    status(s)
                    Image(systemName:"chevron.forward").font(.caption).foregroundStyle(.secondary)
                }.padding(.vertical,5).contentShape(Rectangle())
            }.buttonStyle(.plain)
                .accessibilityLabel(Sources.name(s.id)+" · "+state(s.state).0)
                .help(s.state=="active" ? g.l("Open inbox","פתיחת התיבה"):g.l("Manage on this Mac","ניהול במק הזה"))
            if s.state=="active" || (s.id=="whatsapp" && g.linked) {
                Menu {
                    if s.id=="whatsapp" {
                        Button(g.l("Unlink WhatsApp","ניתוק WhatsApp"),role:.destructive){unlinkWA=true}
                    } else {
                        Button(g.l("Manage on this Mac","ניהול במק הזה")) {open(s.id)}
                    }
                } label:{Image(systemName:"ellipsis.circle")}
                    .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                    .accessibilityLabel(g.l("Manage on this Mac","ניהול במק הזה"))
            }
        }
    }
    @ViewBuilder private func lastSeen(_ d: DirectoryDevice, now: Date) -> some View {
        if d.fresh(at:now) {
            Label(g.l("Online","מחובר"),systemImage:"circle.fill").foregroundStyle(accent)
        } else if let time=d.seen, time<=now {
            HStack(spacing:4) {
                Text(g.l("Last seen","דיווח אחרון"))
                Text(time,style:.relative)
            }.foregroundStyle(.secondary)
        } else {Text(g.l("Linked · No report","מקושר · אין דיווח")).foregroundStyle(.secondary)}
    }
    private func deviceLabel(_ d: DirectoryDevice) -> String {
        let label = d.name.isEmpty ? (d.kind=="iphone" ? "iPhone" : d.kind=="mac" ? "Mac" : "Android") : d.name
        let name = d.kind=="android" && !label.localizedCaseInsensitiveContains("android") ? "Android · "+label:label
        guard let idx = g.linkedDevices.firstIndex(where:{$0.id==d.id}),
              g.linkedDevices.filter({$0.name == d.name}).count>1 else {return name}
        return name + " · " + String(idx+1)
    }
    private func member(_ d: DirectoryDevice, now: Date) -> some View {
        VStack(alignment:.leading,spacing:9) {
            HStack(spacing:10) {
                Image(systemName:d.kind=="mac" ? "laptopcomputer":"iphone").font(.title3)
                Text(verbatim:deviceLabel(d)).lineLimit(1).font(.headline)
                if d.primary==true {Text(g.l("Primary","ראשי")).font(.caption).foregroundStyle(accent)}
                Spacer()
                lastSeen(d,now:now).font(.callout)
                Menu {
                    if !g.device.hasPhone && d.browser != true && d.directoryOnly != true && d.kind == "android" {
                        Button(g.l("Use as primary phone","הגדרה כטלפון הראשי")){
                            Task{await g.checkPhone("primary",member:d.id)}
                        }
                    }
                    Button(g.l("Unlink device","ניתוק המכשיר"),role:.destructive){revoke=d}
                } label: { Image(systemName:"ellipsis.circle").font(.title3) }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                .accessibilityLabel(g.l("Manage device","ניהול המכשיר"))
            }
            if let services=d.services,!services.isEmpty {
                if !d.fresh(at:now) {Text(g.l("Last report · Status may have changed","דיווח אחרון · ייתכן שהמצב השתנה")).font(.caption).foregroundStyle(.secondary)}
                ForEach(services.indices,id:\.self) { index in
                    remoteRow(services[index],stale:!d.fresh(at:now))
                }
            } else {
                Text(g.l("No service status shared yet","טרם שותף מצב השירותים")).foregroundStyle(.secondary)
            }
        }.padding(15).background(.white.opacity(0.06),in:tile)
    }
    private func remoteRow(_ service: DirectoryService, stale: Bool) -> some View {
        HStack(spacing:10) {
            Image(systemName:Sources.icon(service.id)).frame(width:22).foregroundStyle(.secondary)
            Text(verbatim:Sources.name(service.id)).lineLimit(1)
            if let label=service.account {Text(verbatim:label).foregroundStyle(.secondary).lineLimit(1)}
            Spacer()
            if service.id=="sms" {Text(g.l("Phone SIM","SIM בטלפון")).font(.caption).foregroundStyle(.secondary)}
            status(service,stale:stale)
            if g.macServices.contains(where:{$0.id == service.id && $0.state == "action"}) {
                Button(g.l("Set up on Mac","הגדרה במק")) {g.openLocalProvider(service.id)}.controlSize(.small)
            }
        }
    }
    private var local: some View {
        VStack(spacing:7) {
            HStack {
                Label(g.l("This Mac","המק הזה"),systemImage:"laptopcomputer").font(.headline)
                Spacer()
                Button(g.device.genieProfile?.name ?? g.l("Profile & sync","פרופיל וסנכרון")){g.panel = .account}
                    .lineLimit(1).buttonStyle(.borderless)
            }
            Divider()
            ForEach(g.macServices,id:\.id) {localRow($0)}
            codexRow
        }.padding(15).background(accent.opacity(0.08),in:tile).overlay(tile.stroke(accent.opacity(0.22)))
    }
    private var serviceIDs: [String] {
        let local=g.macServices.map(\.id) + ["codex"]
        let others=Set(g.linkedDevices.flatMap{($0.services ?? []).map(\.id)}).subtracting(local)
        return local+others.sorted()
    }
    private func serviceGroup(_ id: String, now: Date) -> some View {
        VStack(alignment:.leading,spacing:9) {
            Label(Sources.name(id),systemImage:Sources.icon(id)).font(.headline).foregroundStyle(accent)
            if let s=g.macServices.first(where:{$0.id==id}) {localRow(s,grouped:true)}
            else if id=="codex" {codexRow}
            else if id=="sms" {Text(g.l("SMS stays on the phone with the SIM.","הודעות SMS נשארות בטלפון עם כרטיס ה־SIM.")).font(.caption).foregroundStyle(.secondary)}
            else {Text(g.l("No local connector on this Mac","אין מחבר מקומי במק הזה")).font(.caption).foregroundStyle(.secondary)}
            ForEach(g.linkedDevices) {d in
                let entries=(d.services ?? []).filter{$0.id==id}
                ForEach(entries.indices,id:\.self) { i in
                    HStack {
                        Text(verbatim:deviceLabel(d)).lineLimit(1)
                        if let account=entries[i].account {Text(verbatim:account).lineLimit(1).foregroundStyle(.secondary)}
                        Spacer()
                        if d.fresh(at:now) {status(entries[i])}
                        else {lastSeen(d,now:now).font(.caption)}
                    }
                }
            }
        }.padding(15).background(.white.opacity(0.06),in:tile)
    }
    private var footer: some View {
        HStack {
            Button(g.hebrew ? "English":"עברית"){g.hebrew.toggle()}.buttonStyle(.plain).foregroundStyle(accent)
            Menu {
                Button(g.l("Profile & sync","פרופיל וסנכרון")){g.panel = .account}
                Toggle(g.l("Photo alerts over other apps","התראות תמונה מעל יישומים אחרים"),isOn:$g.showArrival)
            } label: {Image(systemName:"gearshape")}.fixedSize().menuStyle(.borderlessButton)
            .accessibilityLabel(g.l("Settings","הגדרות"))
            Spacer()
            if g.linkRestore != .idle {
                Label(g.l("Saved link","חיבור שמור"),systemImage:"lock.shield").font(.callout)
            } else if g.device.paired == true {
                if g.device.active != true {
                    Button(g.l("Reconnect","חיבור מחדש")) {Task{await g.checkPhone("retry")}}
                } else {
                    Text(g.device.internet==true ? g.l("Across networks","בין רשתות") : g.l("Local Wi-Fi","רשת מקומית")).font(.caption).foregroundStyle(.secondary)
                    Button(g.l("Add phone","הוספת טלפון")){Task{await g.checkPhone("addQuick")}}.buttonStyle(.borderedProminent)
                }
            } else {
                Button(g.l("Local Wi-Fi only","רשת מקומית בלבד")){Task{await g.checkPhone("startQuick")}}
                Button(g.l("Link phone","צימוד טלפון")){Task{await g.checkPhone("internetQuick")}}.buttonStyle(.borderedProminent)
            }
        }.controlSize(.large)
    }
    var body: some View {
        VStack(spacing:13) {
            Picker("",selection:$byService) {
                Text(g.l("Devices","מכשירים")).tag(false)
                Text(g.l("Services","שירותים")).tag(true)
            }.pickerStyle(.segmented).labelsHidden().accessibilityLabel(g.l("Group by","קיבוץ לפי"))
            ScrollView {
                TimelineView(.periodic(from:.now,by:10)) {clock in
                    VStack(spacing:10) {
                        if g.linked && (g.phase=="online" || g.selfCheck != .idle) {
                            MacWhatsAppCheck(g:g).padding(12).background(.white.opacity(0.06),in:tile)
                        }
                        RestartPairing(g:g)
                        if !g.restartingPair && g.device.resetPending != true {
                            ChatSyncCard(g:g,manage:true)
                            SyncJourney(g:g)
                            let plan=g.setup(at:clock.date)
                            if !plan.actions.isEmpty { IndependentConnections(g:g,plan:plan) }
                        }
                        if byService {
                            ForEach(serviceIDs,id:\.self){serviceGroup($0,now:clock.date)}
                        } else {
                            local
                            if g.device.paired == true && !g.directoryApproved {
                                VStack(alignment:.leading,spacing:6) {
                                    Text(g.l("Show device names, account labels and service status to linked devices. Passwords and messages stay private.","הצגת שמות מכשירים, תוויות חשבון ומצב שירותים במכשירים המקושרים. סיסמאות והודעות נשארות פרטיות."))
                                        .fixedSize(horizontal:false,vertical:true)
                                    Button(g.l("Share status","שיתוף מצב")){g.directoryApproved=true;Task{await g.checkPhone()}}
                                }.padding(12).background(.white.opacity(0.05),in:tile)
                            }
                            ForEach(g.linkedDevices){member($0,now:clock.date)}
                            if g.device.paired != true && g.linkRestore == .idle {
                                Text(g.l("Link a phone to see which services are available on each device. Sign-ins stay on each device.","קישור טלפון יציג את השירותים הזמינים בכל מכשיר. פרטי הכניסה נשמרים בכל מכשיר בנפרד."))
                                    .fixedSize(horizontal:false,vertical:true).foregroundStyle(.secondary).padding(10)
                            }
                        }
                    }.padding(1)
                }
            }.frame(height:292)
            Divider()
            footer.disabled(g.restartingPair || g.device.resetPending==true)
        }
        .alert(g.l("Unlink this device?","לנתק את המכשיר?"),isPresented:Binding(get:{revoke != nil},set:{if !$0 {revoke=nil}}),presenting:revoke){device in
            Button(g.l("Cancel","ביטול"),role:.cancel){}
            Button(g.l("Unlink","ניתוק"),role:.destructive){Task{await g.checkPhone("revoke",member:device.id)}}
        } message:{d in Text(verbatim:deviceLabel(d))}
        .alert(g.l("Unlink WhatsApp from this Mac?","לנתק את WhatsApp מהמק?"),isPresented:$unlinkWA){
            Button(g.l("Cancel","ביטול"),role:.cancel){}
            Button(g.l("Unlink and remove history","ניתוק ומחיקת ההיסטוריה"),role:.destructive){g.disconnect()}
        } message:{ Text(g.l("This removes the Mac session history and drafts. Manage copies from Android separately in Chats from Android.","ההיסטוריה והטיוטות של חשבון המק יימחקו. עותקים מאנדרואיד מנוהלים בנפרד תחת שיחות מאנדרואיד.")) }
    }
}
