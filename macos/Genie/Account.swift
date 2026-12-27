import SwiftUI
import Security
import CryptoKit

// The local account key is independent of the provider credentials. A missing
// or inaccessible item for an existing account must never generate a new key.
enum Secrets {
    private static func query(_ label:String) -> [String:Any] {
        [kSecClass as String:kSecClassGenericPassword,
         kSecAttrService as String:"io.akeyo.genie.mac",
         kSecAttrAccount as String:label,
         kSecAttrSynchronizable as String:false]
    }
    static func read(_ label:String) throws -> Data? {
        var q = query(label)
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var value:CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary,&value)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess,let data = value as? Data else { throw CocoaError(.fileReadNoPermission) }
        return data
    }
    static func put(_ data:Data,_ label:String) throws {
        var q = query(label)
        q[kSecValueData as String] = data
        q[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(q as CFDictionary,nil) == errSecSuccess else { throw CocoaError(.fileWriteNoPermission) }
    }
    static func delete(_ label:String) throws {
        let status = SecItemDelete(query(label) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw CocoaError(.fileWriteNoPermission) }
    }
    static func accountKey(create:Bool,label:String="account/v1") throws -> Data {
        if let data = try read(label),data.count == 32 { return data }
        guard create else { throw CocoaError(.fileReadNoPermission) }
        let key = SymmetricKey(size:.bits256).withUnsafeBytes {Data($0)}
        try put(key,label)
        return key
    }
}
struct Profile: Codable {
    let id:String
    let revision:Int
    var fields:[String:String]
    var name:String { fields["name"] ?? "" }
    var order:[String] { fields["order"]?.components(separatedBy:",") ?? Sources.ids }
    func flag(_ key:String) -> Bool {
        if let value = fields[key] { return value == "1" }
        return key == "unified" || (key.hasPrefix("main.") && key != "main.sms" && key != "main.telegram")
    }
}
struct ProfileEdit:Encodable {
    let id:String,base:Int,set:[String:String]
}
enum Sources {
    static let ids = ["whatsapp","sms","telegram","github","instagram","messenger","gmail","genie","agents"]
    static func name(_ id:String) -> String {
        ["chatgpt":"ChatGPT","codex":"Codex","whatsapp":"WhatsApp","sms":"SMS","telegram":"Telegram","github":"GitHub","instagram":"Instagram","messenger":"Messenger","gmail":"Gmail","genie":"Genie Direct","agents":"Agents"][id] ?? id
    }
    static func icon(_ id:String) -> String {
        ["chatgpt":"sparkles","codex":"terminal","whatsapp":"phone.bubble","sms":"message","telegram":"paperplane","github":"chevron.left.forwardslash.chevron.right","instagram":"camera","messenger":"bolt.horizontal.circle","gmail":"envelope","genie":"sparkle","agents":"sparkles"][id] ?? "tray"
    }
}

extension Genie {
    var canEnrollProfile: Bool {
        panel == .scanPhone && device.personalReady == true && device.genieProfile == nil &&
            !profileLocked && !accountBusy && device.paired != true && device.approved != true
    }
    func restoreProfile() async {
        let present = FileManager.default.fileExists(atPath:LocalJournal.folder.appendingPathComponent("account.v1").path)
        guard present else {return}
        profileLocked = true
        await accountAction("unlock")
    }
    func accountAction(_ action:String,from profile:Profile? = nil,set:[String:String] = [:],backup:Data?=nil,ticket:String?=nil) async {
        guard !accountBusy else { return }
        accountBusy = true
        defer {accountBusy = false}
        do {
            var body:Data?
            if action == "unlock" || action == "create" || action == "recover" || action == "adopt" {
                let key = try await Task.detached { try Secrets.accountKey(create:action != "unlock") }.value
                let result = await phone.ask(Command("phone.unlock",bytes:key))
                guard result.error == nil else { throw CocoaError(.fileReadCorruptFile) }
                profileLocked = false
                if action == "unlock" {
                    guard result.genieProfile != nil else {throw CocoaError(.fileReadCorruptFile)}
                    device = result
                    return
                }
                body = backup ?? Data((set["name"] ?? "").utf8)
            } else if action == "edit",let profile {
                body = try JSONEncoder().encode(ProfileEdit(id:profile.id,base:profile.revision,set:set))
            }
            phoneChange = UUID()
            let stamp = phoneChange
            let result = await phone.ask(Command("phone."+action,id:ticket ?? profile?.id,bytes:body))
            guard stamp == phoneChange else {return}
            guard result.error == nil, result.genieProfile != nil else {throw CocoaError(.fileWriteUnknown)}
            device = result
            if inboxChecked {
                await refreshInbox(result,stamp:stamp)
                guard stamp==phoneChange else {return}
            }
            if let conflicts = result.conflicts,!conflicts.isEmpty {
                error = l("This setting changed on your other device. Review it and try again.","ההגדרה השתנתה במכשיר השני. בדקו את הערך ונסו שוב.")
            }
            if action == "create" || action == "recover" || action == "adopt" {UserDefaults.standard.set(true,forKey:"started")}
            if source == "main",let current = selected,!onMain(current) {setTab(.chats)}
        } catch {
            if action == "adopt" {self.error=l("The offer expired or this Mac already has a profile.","פג תוקף הבקשה או שכבר יש פרופיל במק.");return}
            if action == "unlock" {profileLocked = true}
            self.error = l("Couldn’t open or save your profile. Check Keychain access and free space.","הפרופיל לא נפתח או לא נשמר. בדקו גישה לצרור המפתחות ומקום פנוי.")
        }
    }
}
struct LinkProgress:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(spacing:12) {
            ProgressView().controlSize(.small)
            Text(g.l("Preparing your device link…","מכינים את החיבור למכשיר…")).font(.headline)
        }.padding(26).background(.regularMaterial,in:RoundedRectangle(cornerRadius:18)).frame(maxWidth:.infinity,maxHeight:.infinity).background(.black.opacity(0.46),in:RoundedRectangle(cornerRadius:16))
    }
}
struct AccountPane:View {
    @ObservedObject var g:Genie
    @State private var name = ""
    @State private var base:Profile?
    @State private var editing = false
    @State private var section = 0
    private let accent = Color(red:0.53,green:0.97,blue:0.91)
    var body:some View {
        VStack(alignment:.leading,spacing:16){
            HStack(spacing:12) {
                Mark(size:36)
                VStack(alignment:.leading,spacing:3){
                    Text(g.l("Genie account","חשבון Genie")).font(.title2.bold())
                    if let a = g.device.genieProfile {Text("Genie · "+a.id.prefix(8)).font(.caption.monospaced()).foregroundStyle(.secondary)}
                }
                Spacer()
                Button {g.cancel()} label:{Image(systemName:"xmark.circle.fill").font(.title2)}.buttonStyle(.plain).keyboardShortcut(.cancelAction)
            }
            if g.profileLocked {
                Text(g.l("Your profile is locked.","הפרופיל נעול."))
                Button(g.l("Unlock with Keychain","פתיחה באמצעות צרור המפתחות")){Task{await g.restoreProfile()}}
            } else if let p = g.device.genieProfile {
                Picker("",selection:$section){
                    Text(g.l("Profile","פרופיל")).tag(0)
                    Text(g.l("Channels","ערוצים")).tag(1)
                }.pickerStyle(.segmented).labelsHidden()
                if section == 0 {
                    VStack(alignment:.leading,spacing:12){
                        HStack {
                            Image(systemName:"person.crop.circle.fill").font(.system(size:42)).foregroundStyle(accent)
                            if editing {nameField}
                            else {
                                Text(p.name).font(.title2.bold()).lineLimit(1)
                                Spacer()
                                Button(g.l("Edit","עריכה")){name=p.name;base=p;editing=true}
                            }
                        }
                        Divider()
                        Label(g.l("Device sync","סנכרון מכשירים"),systemImage:"arrow.triangle.2.circlepath").font(.headline)
                        Text(g.l("Sync your name, channel order, Main, unread dots and unified view over the paired connection. Existing Mac settings take priority on first link. No messages or sign-ins are transferred.","סנכרון השם, סדר הערוצים, הראשי, חיוויי קריאה והתצוגה המאוחדת דרך הקישור המאושר. בקישור הראשון יש קדימות להגדרות קיימות במק. הודעות ופרטי כניסה נשארים במכשיר.")).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true).lineSpacing(3)
                        if g.device.hasPhone {
                            let on = g.device.sharing == true
                            Toggle(g.l("Sync with primary phone","סנכרון עם הטלפון הראשי"),isOn:Binding(get:{on},set:{value in Task{await g.accountAction(value ? "share":"pause",from:p)}})).toggleStyle(.switch)
                            if on {
                                Toggle(g.l("Archive and Main per chat","ארכיון וראשי לכל שיחה"),isOn:Binding(get:{g.device.organize==true},set:{value in Task{await g.accountAction(value ? "organize":"basic",from:p)}})).toggleStyle(.switch)
                                Text(g.l("Includes chat IDs for WhatsApp and Telegram. Enable on both devices. Choices stay local when disabled.","כולל מזהי שיחות של WhatsApp וטלגרם. נדרש אישור בשני המכשירים. בכיבוי, הבחירות נשמרות בכל מכשיר.")).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                                if let t=g.device.lastSync,t>0 {
                                    HStack {Text(g.l("Last sync","סנכרון אחרון"));Text(Date(timeIntervalSince1970:t),style:.time)}.font(.callout).foregroundStyle(accent)
                                } else {
                                    Text(g.l("Waiting for settings from Android. If sync is paused, check the Mac link on the phone.","ממתינים להגדרות מאנדרואיד. אם הסנכרון מושהה, בדקו את החיבור למק בטלפון.")).foregroundStyle(accent).fixedSize(horizontal:false,vertical:true)
                                }
                            }
                        } else if g.device.paired == true {
                            Button(g.l("Choose a primary phone","בחירת טלפון ראשי")){g.panel = .devices}
                        } else {
                            Button(g.l("Link across networks","צימוד בין רשתות")){Task{await g.checkPhone("internetQuick")}}.controlSize(.large)
                            Text(g.l("Both devices must be online. Encrypted traffic can use a relay that sees network addresses.","שני המכשירים צריכים להיות מחוברים. התעבורה המוצפנת עשויה לעבור דרך שרת ממסר שרואה כתובות רשת.")).font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                            Button(g.l("Local Wi-Fi only","רשת מקומית בלבד")){Task{await g.checkPhone("start")}}
                        }
                        Button(g.l("Back up profile","גיבוי פרופיל")){g.panel = .recovery}.buttonStyle(.plain).foregroundStyle(accent)
                    }.padding(18).background(.white.opacity(0.06),in:RoundedRectangle(cornerRadius:18))
                } else {channels(p)}
            } else {
                if let proposal=g.device.offer,g.device.hasPhone {
                    Label(g.l("From your phone","מהטלפון שלך"),systemImage:"iphone").font(.headline).foregroundStyle(accent)
                    Text(proposal.name).font(.title2.bold()).lineLimit(1)
                    Text("Genie · "+proposal.id.prefix(8)).font(.body.monospaced())
                    Text(g.l("Check this ID on your phone. This imports only the name and ID. You choose what to sync next.","בדקו שהמזהה זהה בטלפון. רק השם והמזהה יועברו. בהמשך תוכלו לבחור מה לסנכרן.")).fixedSize(horizontal:false,vertical:true)
                    Button(g.l("Use this profile","שימוש בפרופיל הזה")){Task{await g.accountAction("adopt",ticket:proposal.ticket)}}.buttonStyle(.borderedProminent).controlSize(.large)
                } else {
                if g.device.paired == true && !g.device.hasPhone {
                    Button(g.l("Choose a primary phone","בחירת טלפון ראשי")){g.panel = .devices}
                } else if g.device.hasPhone {
                    Text(g.l("In Genie on Android, open Channels and connections → Genie · Mac and choose Use on an empty Mac.","בג׳יני באנדרואיד, פתחו ערוצים וחיבורים ← Genie · Mac ובחרו העברה למק ללא פרופיל.")).foregroundStyle(accent).fixedSize(horizontal:false,vertical:true)
                } else {
                    Button(g.l("Bring my profile from Android","העברת הפרופיל מאנדרואיד")){Task{await g.checkPhone("internetQuick")}}.controlSize(.large).buttonStyle(.borderedProminent)
                    Text(g.l("Both devices must be online. A relay may see network addresses.","שני המכשירים צריכים להיות מחוברים לאינטרנט. שרת ממסר עשוי לראות כתובות רשת.")).font(.caption).foregroundStyle(.secondary)
                }
                Divider()
                Text(g.l("Start a local profile","יצירת פרופיל מקומי")).font(.title.bold())
                Text(g.l("Your Mac creates a private ID and keeps the profile key in Keychain. You can pair a phone later. This preview has no cloud backup or password recovery.","המק יוצר מזהה אישי ושומר את המפתח בצרור המפתחות. אפשר לצמד טלפון אחר כך. בגרסה זו אין גיבוי בענן או שחזור סיסמה.")).foregroundStyle(.secondary).lineSpacing(4).fixedSize(horizontal:false,vertical:true)
                nameField
                if g.device.paired != true {
                    Button(g.l("Restore an encrypted profile","שחזור פרופיל מוצפן")){g.panel = .recovery}.buttonStyle(.plain).foregroundStyle(accent)
                }
            }
            }
        }.disabled(g.accountBusy || g.preparingLink).overlay {if g.preparingLink {LinkProgress(g:g)}}.padding(26).frame(width:478).background(Aurora()).clipShape(RoundedRectangle(cornerRadius:25)).overlay(RoundedRectangle(cornerRadius:25).stroke(.white.opacity(0.14))).shadow(radius:30)
        .onAppear { name=g.device.genieProfile?.name ?? g.device.profile ?? "" }
    }
    private var nameField:some View {
        HStack {
            TextField(g.l("Display name","שם לתצוגה"),text:$name).textFieldStyle(.roundedBorder)
            let value=name.trimmingCharacters(in:.whitespacesAndNewlines)
            Button(g.device.genieProfile == nil ? g.l("Create","יצירה"):g.l("Save","שמירה")){
                let snapshot=base
                Task{await g.accountAction(snapshot == nil ? "create":"edit",from:snapshot,set:["name":value]); editing=false}
            }.keyboardShortcut(.defaultAction).buttonStyle(.borderedProminent).disabled(value.isEmpty || value.unicodeScalars.count>48)
        }.controlSize(.large)
    }
    private func switchFor(_ p:Profile,_ key:String,_ label:String)->some View {
        Toggle(label,isOn:Binding(get:{p.flag(key)},set:{new in Task{await g.accountAction("edit",from:p,set:[key:new ? "1":"0"])}})).toggleStyle(.switch).controlSize(.small)
    }
    private func channels(_ p:Profile)->some View {
        VStack(alignment:.leading,spacing:10){
            Text(g.l("Choose what appears on Main. These preferences also apply on linked Android. Connecting each service is separate.","בחרו מה יוצג בראשי. ההעדפות חלות גם באנדרואיד המקושר. החיבור לכל שירות נפרד.")).fixedSize(horizontal:false,vertical:true).foregroundStyle(.secondary)
            HStack {switchFor(p,"unified",g.l("Unified chats","שיחות מאוחדות"));Spacer();switchFor(p,"dot.main",g.l("Main dot","חיווי בראשי"))}
            Divider()
            ScrollView{
                ForEach(p.order,id:\.self){item in
                    HStack(spacing:10){
                        Image(systemName:Sources.icon(item)).foregroundStyle(accent).frame(width:22)
                        Text(Sources.name(item)).fontWeight(.medium)
                        Spacer()
                        switchFor(p,"main."+item,g.l("Main","ראשי"))
                        switchFor(p,"dot."+item,g.l("Dot","חיווי"))
                        move(p,item,-1);move(p,item,1)
                    }.padding(.vertical,5)
                }
            }.frame(height:250)
        }
    }
    private func move(_ p:Profile,_ item:String,_ step:Int)->some View {
        let i = p.order.firstIndex(of:item) ?? 0
        return Button {
            var order=p.order
            guard order.indices.contains(i+step) else{return}
            order.swapAt(i,i+step)
            Task{await g.accountAction("edit",from:p,set:["order":order.joined(separator:",")])}
        } label:{Image(systemName:step<0 ? "chevron.up":"chevron.down")}.buttonStyle(.plain).disabled(!p.order.indices.contains(i+step)).accessibilityLabel(step<0 ? g.l("Move up","למעלה"):g.l("Move down","למטה"))
    }
}
