import SwiftUI
import WebKit

private final class TelegramSDKView:WKWebView {
    override func hitTest(_ point:NSPoint) -> NSView? {nil}
    override var acceptsFirstResponder:Bool {false}
}

// Only the SDK runs inside a nonpersistent JS world. There is no browser UI,
// exposed message handler or navigation to a provider login page.
@MainActor final class TelegramRuntime {
    private var web:WKWebView?
    private var initialising = false
    private var epoch = UUID()
    // The shared Telegram adapter requires a visible document for a send.
    // Give WebKit a real host behind the native window, so minimizing the
    // app still suspends sends. Never override document visibility in JS.
    private func attach(_ view:WKWebView) {
        guard let window=NSApp.mainWindow ?? NSApp.keyWindow,window.isVisible,
              !window.isMiniaturized,let parent=window.contentView,view.superview !== parent else{return}
        view.removeFromSuperview()
        view.frame=NSRect(x:0,y:0,width:1,height:1)
        parent.addSubview(view,positioned:.below,relativeTo:nil)
    }
    private func call(_ view:WKWebView,_ script:String,arguments:[String:Any]) async throws -> Any? {
        try await withCheckedThrowingContinuation{ reply in
            view.callAsyncJavaScript(script,arguments:arguments,in:nil,in:.defaultClient){result in
                reply.resume(with:result)
            }
        }
    }
    func start(sdk:URL? = nil) async throws {
        guard web == nil,!initialising else {throw CocoaError(.fileReadUnknown)}
        initialising = true
        defer {initialising = false}
        let turn = epoch
        let url = sdk ?? Bundle.main.url(forResource:"Telegram",withExtension:"js")
        guard let url else {throw CocoaError(.fileNoSuchFile)}
        let source = try await Task.detached {try String(contentsOf:url,encoding:.utf8)}.value
        guard epoch == turn else {throw CancellationError()}
        let c = WKWebViewConfiguration()
        c.websiteDataStore = .nonPersistent()
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        let script = WKUserScript(source:source,injectionTime:.atDocumentEnd,forMainFrameOnly:true,in:.defaultClient)
        c.userContentController.addUserScript(script)
        let view = TelegramSDKView(frame:.zero,configuration:c)
        view.setAccessibilityElement(false)
        if sdk==nil {attach(view)}
        web = view
        view.loadHTMLString("""
        <!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src wss://*.web.telegram.org; script-src 'wasm-unsafe-eval'; base-uri 'none'; form-action 'none'">
        """,baseURL:nil)
        for _ in 0..<120 {
            try await Task.sleep(for:.milliseconds(40))
            guard turn == epoch else {throw CancellationError()}
            if !view.isLoading,let test = try? await call(view,"return typeof globalThis.genieTelegram==='function'",arguments:[:]) as? Bool,test {return}
        }
        view.removeFromSuperview();web=nil
        throw CocoaError(.fileReadUnknown)
    }
    func ask(_ op:String,_ parameters:[String:Any] = [:]) async -> Reply {
        guard let view=web else {return Reply(error:"unavailable")}
        let stamp = epoch
        if op=="send" {
            guard NSApp.isActive,parameters["confirmed"] as? Bool==true else {return Reply(error:"inactive")}
            attach(view)
            guard let window=view.window,window.isVisible,!window.isMiniaturized,
                  window.isKeyWindow || window.isMainWindow else {return Reply(error:"inactive")}
        } else if op=="status" && view.window==nil {attach(view)}
        do {
            let js = """
            let t;
            try { return await Promise.race([globalThis.genieTelegram(op,q),new Promise((_,fail)=>{t=setTimeout(fail,20000)})]) }
            finally { clearTimeout(t) }
            """
            guard let value=try await call(view,js,arguments:["op":op,"q":parameters]) as? String,epoch==stamp,value.utf8.count < 8<<20 else {throw CancellationError()}
            return try JSONDecoder().decode(Reply.self,from:Data(value.utf8))
        } catch {return Reply(error:"unavailable")}
    }
    func close(revoke:Bool = false) async -> Bool {
        epoch = UUID()
        let old=web
        let answer = await ask(revoke ? "logout":"close")
        if web === old {web?.stopLoading();web?.removeFromSuperview();web=nil}
        return answer.state == "idle"
    }
}

extension Genie {
    func startTelegram(_ input:[String:Any]? = nil) async {
        guard telegramPhase == "idle" else{return}
        let stamp=UUID();telegramEpoch=stamp;telegramPhase="connecting"
        do {
            var settings = input
            if settings == nil {
                let saved = try await TelegramVault.shared.savedSession()
                guard stamp == telegramEpoch else {return}
                guard let saved else {telegramPhase="idle";return}
                telegramStored = true
                _=try TelegramRegistration.session(saved)
                settings = try JSONSerialization.jsonObject(with:saved) as? [String:Any]
            }
            guard let settings else {throw CocoaError(.fileReadCorruptFile)}
            try await telegram.start()
            guard stamp==telegramEpoch else{return}
            let answer=await telegram.ask("open",settings)
            if stamp==telegramEpoch && answer.error != nil {telegramPhase="error"}
        } catch {if stamp==telegramEpoch{telegramPhase="error"}}
    }
    func telegramPassword(_ password:String) async {
        guard telegramPhase=="password",!password.isEmpty else{return}
        let stamp=telegramEpoch
        telegramPhase="connecting"
        let reply=await telegram.ask("password",["password":password])
        guard stamp==telegramEpoch else{return}
        if reply.state=="ready" {
            // Do not skip persistence, opening Chats or the first inbox load.
            await tickTelegram()
        } else {telegramPhase=reply.state ?? "error"}
    }
    func tickTelegram() async {
        guard !telegramBusy,telegramPhase != "idle",telegramPhase != "error",telegramPhase != "closing" else{return}
        let stamp=telegramEpoch
        telegramBusy=true
        defer {telegramBusy=false}
        let state=await telegram.ask("status")
        guard stamp==telegramEpoch else{return}
        if state.state == "idle" {return}
        guard let status=state.state else {if telegramPhase != "connecting" {clearTelegram();telegramPhase="error"};return}
        telegramQR=state.qr
        if status=="error" {
            clearTelegram()
            telegramPhase="error"
            return
        }
        guard status=="ready" else{telegramPhase=status;return}
        if let saved=state.session {
            do {
                let remembered=try await TelegramVault.shared.authenticated(Data(saved.utf8),restoring:telegramStored)
                guard stamp==telegramEpoch else{return}
                telegramStored=true
                if !remembered {error=l("Connected. Couldn’t remember app details for next time.","מחובר. שמירת פרטי היישום לשימוש חוזר נכשלה.")}
                _ = await telegram.ask("stored")
            } catch {
                guard stamp==telegramEpoch else{return}
                _ = await telegram.close(revoke:!telegramStored)
                guard stamp==telegramEpoch else{return}
                telegramPhase="error"
                self.error=l("Could not save the Telegram session in Keychain.","שמירת החיבור לטלגרם בצרור המפתחות נכשלה.")
                return
            }
        }
        guard stamp==telegramEpoch else{return}
        let entering=telegramPhase != "ready"
        let update=entering || telegramRevision != state.change
        telegramPhase="ready"
        if entering && panel == .telegram {proceed();source="telegram";setTab(.chats)}
        if update && !telegramListing {
            if await listTelegram() {
                telegramRevision=state.change
                if let row=selected,row.provider=="telegram" {await loadTelegram(row)}
            }
        }
    }
    func listTelegram(append:Bool=false) async -> Bool {
        guard !telegramListing,telegramPhase=="ready" else{return false}
        telegramListing=true
        defer {telegramListing=false}
        let stamp=telegramEpoch
        let result=await telegram.ask("list",["more":append,"keep":selected?.jid ?? ""])
        guard stamp==telegramEpoch,let data=result.chats else{return false}
        var seen=Set<String>()
        telegramRows=((append ? telegramRows:[])+data).filter{$0.jid.hasPrefix("tg.") && seen.insert($0.jid).inserted}
        moreTelegram=result.more==true
        if let old=selected,old.provider=="telegram" {
            if let replacement=telegramRows.first(where:{$0.id==old.id}) {selected=replacement}
            else if !append {setTab(.chats)}
        }
        return true
    }
    func loadTelegram(_ row:Chat,first:Bool=false,older:Bool=false) async {
        guard selected?.id==row.id,telegramPhase=="ready",!loading || first else{return}
        let job=UUID();messageJob=job
        let answer=await telegram.ask("thread",["jid":row.jid,"before":older ? recent.first?.id ?? "":""])
        guard messageJob==job,selected?.id==row.id else{return}
        loading=false
        guard let items=answer.messages else{error=l("Couldn’t load this Telegram conversation.","לא ניתן לטעון את השיחה בטלגרם.");return}
        let ids=Set(items.map(\.id))
        if older {
            recent=items+recent.filter{!ids.contains($0.id)}
        } else if !first,answer.more==true,let head=items.first,let start=recent.firstIndex(where:{$0.id==head.id}) {
            recent=recent[..<start].filter{!ids.contains($0.id)}+items
        } else {recent=items}
        if first || older || answer.more != true {hasHistory=answer.more==true}
        if first {draft=telegramDrafts[row.id] ?? "";lastDraftText=draft}
    }
    func sendTelegram(_ row:Chat,_ message:String,_ pending:Post) {
        guard row.writable==true,telegramPhase=="ready",selected?.id==row.id,!sending,!message.isEmpty,message.utf16.count<=4096,picked==nil else{return}
        let stamp=telegramEpoch
        var out=pending;out.pending=true
        sending=true;queued[row.id]=out;draft="";lastDraftText="";telegramDrafts[row.id]=nil;lastSent+=1
        Task {
            guard stamp==telegramEpoch else {sending=false;queued[row.id]=nil;return}
            let result=await telegram.ask("send",["jid":row.jid,"text":message,"confirmed":true])
            sending=false;queued[row.id]=nil
            guard stamp==telegramEpoch else{return}
            if result.id==nil {
                if selected?.id==row.id && draft.isEmpty {draft=message}else{unsent[row.id]=pending}
                error=l("Delivery unconfirmed. Check before resending.","אין אישור שליחה. בדקו לפני שליחה חוזרת.")
            } else {
                if selected?.id==row.id {await loadTelegram(row)}
                telegramRevision=nil
            }
        }
    }
    func clearTelegram() {
        if selected?.provider=="telegram" { draft="";lastDraftText="";setTab(.chats) }
        if source=="telegram" {source="main"}
        telegramDrafts=[:];telegramRows=[];telegramQR=nil;moreTelegram=false;telegramRevision=nil
        queued=queued.filter{!$0.key.hasPrefix("tg.")}
        unsent=unsent.filter{!$0.key.hasPrefix("tg.")}
    }
    func stopTelegram(revoke:Bool,forgetRegistration:Bool=false) async {
        guard telegramPhase != "closing" else{return}
        telegramEpoch=UUID();telegramPhase="closing";clearTelegram()
        let closed=await telegram.close(revoke:revoke)
        if revoke {
            do {
                let cleared=try await TelegramVault.shared.unlink(forgetRegistration:forgetRegistration)
                telegramStored=false
                if !closed {error=l("Removed locally. Check Devices in Telegram to end this session.","החיבור הוסר מהמק. בדקו את ההפעלות במכשירים בטלגרם.")}
                else if !cleared {error=l("Signed out. Couldn’t forget the saved app details.","התנתקת, אך מחיקת פרטי היישום נכשלה.")}
            }catch{
                self.error=l("Couldn’t remove the saved session.","מחיקת החיבור השמור נכשלה.")
                telegramPhase="error"
                return
            }
        }
        telegramPhase="idle"
    }
}
struct TelegramPane:View {
    @ObservedObject var g:Genie
    @State private var apiID=""
    @State private var apiHash=""
    @State private var password=""
    @State private var checking=true
    @State private var manual=false
    @State private var forget=false
    private var entered:TelegramRegistration? {
        guard let id=Int(apiID.trimmingCharacters(in:.whitespacesAndNewlines)) else{return nil}
        return TelegramRegistration(id:id,hash:apiHash.trimmingCharacters(in:.whitespacesAndNewlines))
    }
    private func enroll() async {
        guard g.panel == .telegram,g.telegramPhase=="idle",!g.telegramStored else{return}
        let stamp=g.telegramEpoch
        checking=true
        let app=await TelegramVault.shared.configured()
        guard !Task.isCancelled,stamp==g.telegramEpoch,g.panel == .telegram,g.telegramPhase=="idle" else{return}
        checking=false
        guard let app else{manual=true;return}
        manual=false
        // Changing phase cancels the discovery task, not the approved QR process.
        Task {
            guard stamp==g.telegramEpoch,g.panel == .telegram else{return}
            await g.startTelegram(app.input)
        }
    }
    private func changeRegistration() {
        checking=false;manual=true
        apiID="";apiHash="";password=""
        Task{await g.stopTelegram(revoke:false)}
    }
    @ViewBuilder private var credentials: some View {
        Text(g.l("This Mac needs a Telegram application ID to create your QR code. Once you sign in, Genie remembers the app details in Keychain.","המק זקוק לפרטי יישום Telegram כדי ליצור קוד QR. לאחר כניסה מוצלחת ג׳יני תשמור את פרטי היישום בצרור המפתחות.")).fixedSize(horizontal:false,vertical:true)
        Link(g.l("Get app credentials","קבלת פרטי יישום"),destination:URL(string:"https://my.telegram.org/apps")!)
        TextField("API ID",text:$apiID).environment(\.layoutDirection,.leftToRight)
        SecureField("API Hash",text:$apiHash).environment(\.layoutDirection,.leftToRight)
        Button(g.l("Show QR code","הצגת קוד QR")){
            guard let app=entered else{return}
            apiID="";apiHash=""
            Task{await g.startTelegram(app.input)}
        }.disabled(entered==nil).buttonStyle(.borderedProminent)
    }
    var body:some View {
        VStack(alignment:.leading,spacing:16){
            HStack{
                Image(systemName:"paperplane.fill").foregroundStyle(Color.cyan)
                Text("Telegram").font(.title.bold())
                Spacer()
                Button {
                    g.panel = .devices
                    if g.telegramPhase != "ready" && !g.telegramStored {Task{await g.stopTelegram(revoke:false)}}
                }label:{Image(systemName:"xmark.circle.fill").font(.title2)}.buttonStyle(.plain).keyboardShortcut(.cancelAction)
            }
            switch g.telegramPhase {
            case "ready":
                Text(g.l("Linked on this Mac","מחובר במק הזה"))
                Text(g.l("This Mac connects directly, even when your phone is offline.","המק מתחבר ישירות גם כשהטלפון אינו מחובר."))
                    .font(.callout).foregroundStyle(.secondary)
                Toggle(g.l("Also forget my saved app details","למחוק גם את פרטי היישום ששמרתי"),isOn:$forget)
                    .font(.callout)
                Button(g.l("Unlink Telegram","ניתוק Telegram"),role:.destructive){
                    checking=false
                    let clear=forget
                    Task{await g.stopTelegram(revoke:true,forgetRegistration:clear);forget=false}
                }
            case "qr":
                Text(g.l("In Telegram, open Settings → Devices → Link Desktop Device.","בטלגרם, פתחו הגדרות ← מכשירים ← קישור מחשב."))
                if let data=g.telegramQR,let image=NSImage(data:data){
                    Image(nsImage:image).resizable().interpolation(.none).frame(width:246,height:246)
                        .clipShape(RoundedRectangle(cornerRadius:12)).frame(maxWidth:.infinity)
                        .accessibilityLabel(g.l("Telegram sign-in QR code","קוד QR לכניסה לטלגרם"))
                }
                Text(g.l("The QR code refreshes automatically. Your session stays in this Mac’s Keychain.","הקוד מתחדש אוטומטית. החיבור נשמר בצרור המפתחות של המק הזה."))
                    .font(.callout).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
                Button(g.l("Use different app details","שימוש בפרטי יישום אחרים"),action:changeRegistration).buttonStyle(.link)
            case "password":
                SecureField(g.l("Telegram two-step password","סיסמת אימות דו־שלבי"),text:$password)
                Button(g.l("Continue","המשך")){
                    let value=password;password=""
                    Task{await g.telegramPassword(value)}
                }.disabled(password.isEmpty)
            case "error":
                Text(g.l("Telegram is unavailable. Check the saved session, credentials and network.","החיבור לטלגרם נכשל. בדקו את פרטי היישום, ההפעלה והרשת."))
                Button(g.l("Try again","ניסיון נוסף")){
                    Task{
                        await g.stopTelegram(revoke:false)
                        if g.telegramStored {await g.startTelegram()}
                        else {await enroll()}
                    }
                }
                if g.telegramStored {
                    Button(g.l("Remove saved session","הסרת החיבור השמור"),role:.destructive){
                        checking=false
                        Task{await g.stopTelegram(revoke:true)}
                    }
                } else {Button(g.l("Use different app details","שימוש בפרטי יישום אחרים"),action:changeRegistration)}
            case "idle":
                if checking {ProgressView().controlSize(.small)}
                else if manual {credentials}
                else {
                    Button(g.l("Sign in with Telegram","כניסה עם Telegram")){
                        Task{await enroll()}
                    }.buttonStyle(.borderedProminent)
                }
            default: ProgressView().controlSize(.small)
            }
        }.task(id:g.telegramPhase){
            if checking && g.telegramPhase=="idle" {await enroll()}
        }.padding(28).frame(width:426).controlSize(.large).background(Aurora()).clipShape(RoundedRectangle(cornerRadius:22))
    }
}
