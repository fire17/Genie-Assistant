import AppKit
import SwiftUI

extension Genie {
    func restoreMail() async {
        guard mailPhase=="idle" else{return}
        let stamp=UUID();mailEpoch=stamp;mailPhase="checking"
        do {
            let saved=try await Task.detached{try Secrets.read("gmail/v1")}.value
            guard stamp==mailEpoch else{return}
            guard let saved else{mailPhase="idle";return}
            mailStored=true
            let state=await mail.ask(Command("gmail.restore",bytes:saved))
            guard stamp==mailEpoch else{return}
            guard state.state=="ready" else{mailPhase="error";return}
            mailPhase="ready"
            await listMail()
        } catch {if stamp==mailEpoch {mailPhase="error"}}
    }
    func startMail(){
        guard !mailStored,mailPhase=="idle" else{return}
        let picker=NSOpenPanel()
        picker.allowedContentTypes=[.json]
        picker.allowsMultipleSelection=false
        picker.prompt=l("Connect Gmail","חיבור ל־Gmail")
        picker.begin{[weak self] outcome in
            guard let self,outcome == .OK,let url=picker.url,self.panel == .gmail else{return}
            let stamp=UUID();self.mailEpoch=stamp;self.mailPhase="checking"
            Task {
                let data=await Task.detached {
                    guard let n=try? url.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey]),n.isRegularFile==true,
                          let size=n.fileSize,size<=16384 else{return Data?.none}
                    return try? Data(contentsOf:url)
                }.value
                guard stamp==self.mailEpoch else{return}
                guard let data else{self.mailPhase="error";return}
                let answer=await self.mail.ask(Command("gmail.open",bytes:data))
                guard stamp==self.mailEpoch else{return}
                guard let url=answer.url.flatMap(URL.init(string:)),url.scheme=="https",url.host=="accounts.google.com",url.path=="/o/oauth2/v2/auth",NSWorkspace.shared.open(url) else{self.mailPhase="error";return}
                self.mailPhase="waiting"
            }
        }
    }
    func tickMail() async {
        guard !mailBusy else{return}
        if mailPhase=="ready",NSApp.isActive,Date().timeIntervalSince(lastMail)>180 {await listMail();return}
        guard mailPhase=="waiting" else{return}
        let stamp=mailEpoch
        mailBusy=true
        defer {mailBusy=false}
        let reply=await mail.ask(Command("gmail.poll"))
        guard stamp==mailEpoch,reply.state != "waiting" else{return}
        guard reply.state=="ready",let saved=reply.bytes else{mailPhase="error";return}
        mailPhase="saving"
        do {
            try await Task.detached {try Secrets.put(saved,"gmail/v1")}.value
            mailStored=true;mailPhase="ready"
            if panel == .gmail {proceed();source="gmail";setTab(.chats)}
            mailBusy=false
            await listMail()
        } catch {
            _=await mail.ask(Command("gmail.close"))
            mailPhase="error"
        }
    }
    func listMail(append:Bool=false) async {
        guard mailPhase=="ready",!mailBusy else{return}
        let stamp=mailEpoch
        mailBusy=true;lastMail=Date()
        defer {mailBusy=false}
        let result=await mail.ask(Command("gmail.list",phase:append ? "more":nil))
        guard mailEpoch==stamp else{return}
        guard let chats=result.chats else{lastMailSuccess = .distantPast;error=l("Gmail didn’t refresh. Try again from My connections.","רענון Gmail נכשל. נסו שוב מהחיבורים שלי.");return}
        lastMailSuccess = Date()
        var known=Set<String>()
        mailRows=((append ? mailRows:[])+chats).filter{$0.jid.hasPrefix("gmail.") && known.insert($0.id).inserted}
        moreMail=result.more==true
        if result.partial==true {error=l("Some email threads could not be loaded.","חלק משרשורי הדואר לא נטענו.")}
        if let row=selected,row.provider=="gmail"{
            if let updated=mailRows.first(where:{$0.id==row.id}) {selected=updated;if row.at != updated.at {await loadMail(updated)}}
            else if !append {setTab(.chats)}
        }
    }
    func loadMail(_ row:Chat) async {
        guard selected?.id==row.id,mailPhase=="ready" else{return}
        let stamp=UUID();messageJob=stamp
        let result=await mail.ask(Command("gmail.thread",row.id))
        guard messageJob==stamp,selected?.id==row.id else{return}
        loading=false
        guard let posts=result.messages else{error=l("Couldn’t read this email thread.","לא ניתן לקרוא את שרשור הדואר.");return}
        recent=posts;hasHistory=false
    }
    func stopMail(remove:Bool) async {
        guard mailPhase != "saving" else{return}
        mailEpoch=UUID();mailPhase="closing"
        if selected?.provider=="gmail" {setTab(.chats)}
        if source=="gmail" {source="main"}
        mailRows=[];moreMail=false
        _=await mail.ask(Command("gmail.close"))
        if remove {
            do{try await Task.detached{try Secrets.delete("gmail/v1")}.value;mailStored=false}
            catch{self.error=l("Couldn’t remove the saved session.","מחיקת החיבור השמור נכשלה.")}
        }
        mailPhase=mailStored ? "error":"idle"
    }
}
struct MailPane:View {
    @ObservedObject var g:Genie
    var body:some View {
        VStack(alignment:.leading,spacing:16){
            HStack{
                Image(systemName:"envelope.fill").foregroundStyle(Color.cyan)
                Text("Gmail").font(.title.bold())
                Spacer()
                Button {
                    g.panel = .devices
                    if ["checking","waiting"].contains(g.mailPhase) && !g.mailStored {Task{await g.stopMail(remove:false)}}
                }label:{Image(systemName:"xmark.circle.fill").font(.title2)}.buttonStyle(.plain).keyboardShortcut(.cancelAction)
            }
            Text(g.l("Read-only inbox. Gmail opens in your browser and the session stays in Keychain.","תיבת דואר לקריאה בלבד. ההתחברות בדפדפן ופרטי החיבור נשמרים בצרור המפתחות.")).fixedSize(horizontal:false,vertical:true)
            if g.mailStored && ["error","ready"].contains(g.mailPhase){
                if g.mailPhase=="ready" {
                    Button(g.l("Refresh inbox","רענון התיבה")){Task{await g.listMail()}}.disabled(g.mailBusy)
                } else {
                    Button(g.l("Reconnect","חיבור מחדש")){Task{g.mailPhase="idle";await g.restoreMail()}}
                }
                Button(g.l("Remove from this Mac","הסרה מהמק הזה"),role:.destructive){Task{await g.stopMail(remove:true)}}
                Link(g.l("Manage access in Google","ניהול הרשאות בגוגל"),destination:URL(string:"https://myaccount.google.com/connections")!)
            } else if g.mailPhase=="waiting" {
                Label(g.l("Finish signing in with Google","השלימו כניסה דרך Google"),systemImage:"safari")
            } else if g.mailPhase=="idle" || g.mailPhase=="error" {
                if g.mailPhase=="error" {Text(g.l("Sign-in failed. Check your client file and Gmail API access.","הכניסה נכשלה. בדקו את קובץ ההתחברות והגישה ל־Gmail API.")).foregroundStyle(.orange)}
                Text(g.l("For this preview, select a desktop OAuth client JSON from your Google Cloud project with the Gmail API enabled.","בגרסת הניסיון, בחרו קובץ JSON של לקוח OAuth למחשב בפרויקט Google Cloud עם Gmail API פעיל.")).fixedSize(horizontal:false,vertical:true).foregroundStyle(.secondary)
                Button(g.l("Choose JSON and connect","בחירת קובץ והתחברות")){g.mailPhase="idle";g.startMail()}.buttonStyle(.borderedProminent)
            } else {ProgressView().controlSize(.small)}
        }.padding(28).frame(width:426).controlSize(.large).background(Aurora()).clipShape(RoundedRectangle(cornerRadius:22))
    }
}
