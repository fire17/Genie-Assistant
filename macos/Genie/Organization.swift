import SwiftUI

extension Genie {
    // A search or page boundary can remove the corresponding local row.
    // Match existing overrides only within the authenticated account.
    func indexPhoneDecisions() {
        phoneDecisions.removeAll(keepingCapacity:true)
        guard let profile=device.genieProfile,let owner=whatsappOwner,owner.utf8.count==64 else{return}
        for key in profile.fields.keys {
            let parts=key.split(separator:":",maxSplits:4)
            guard parts.count==5,parts[0]=="row",parts[1]=="main" || parts[1]=="archive",
                  parts[2]=="wa",parts[3]==owner else {continue}
            let jid=String(parts[4])
            guard jid.utf8.count<=64,jid.hasSuffix("@s.whatsapp.net") || jid.hasSuffix("@lid") || jid.hasSuffix("@g.us") else {continue}
            phoneDecisions[Self.phoneRoute(owner:owner,jid:jid)]="wa:"+owner+":"+jid
        }
    }
    // Provider archive flags remain untouched. Only the exact account and
    // conversation can inherit an override, even for a merged contact.
    func organizationID(_ chat:Chat) -> String? {
        guard device.genieProfile != nil else {return nil}
        if chat.provider=="phone" {
            if let local=localThreads[chat.id],local.provider==nil {return organizationID(local)}
            return linked ? phoneDecisions[chat.id]:nil
        }
        if chat.provider == nil,let owner=whatsappOwner,
           owner.utf8.count==64, chat.jid.utf8.count<=64,
           chat.jid.hasSuffix("@s.whatsapp.net") || chat.jid.hasSuffix("@lid") || chat.jid.hasSuffix("@g.us") {
            return "wa:"+owner+":"+chat.jid
        }
        if chat.provider=="telegram" {
            let parts=chat.jid.split(separator:".")
            guard parts.count==3,parts[0]=="tg",let owner=Int64(parts[1]),owner>0,Int64(parts[2]) != nil else{return nil}
            return "telegram:"+String(owner)+":"+chat.jid
        }
        return nil
    }
    func decision(_ kind:String,_ row:Chat)->Bool? {
        guard let id=organizationID(row),let value=device.genieProfile?.fields["row:"+kind+":"+id],value != "-" else{return nil}
        return value=="1"
    }
    func onMain(_ row:Chat)->Bool {
        decision("main",row) ?? allowedOnMain(row.channel == "phone" ? "whatsapp" : row.channel)
    }
    func organized(_ rows:[Chat])->[Chat] {
        guard device.genieProfile != nil else{return rows}
        return rows.map{ original in
            var row=original
            if let value=decision("archive",original) {row.archived=value}
            return row
        }
    }
    func decide(_ kind:String,_ chat:Chat,_ choice:Bool?) {
        guard let profile=device.genieProfile,let id=organizationID(chat),!accountBusy else{return}
        var fields=["row:"+kind+":"+id:choice.map{$0 ? "1":"0"} ?? "-"]
        if chat.combined==true,let peer=aggregation.peers[chat.id],let other=organizationID(peer){
            fields["row:"+kind+":"+other]=fields["row:"+kind+":"+id]
        }
        Task{await accountAction("edit",from:profile,set:fields)}
    }
}
struct ChatDecisions:View {
    @ObservedObject var g:Genie
    let row:Chat
    var body:some View {
        if g.organizationID(row) != nil {
            Button { g.decide("archive",row,!row.archived) } label:{
                Label(row.archived ? g.l("Unarchive in Genie","הוצאה מהארכיון בג׳יני"):g.l("Archive in Genie","העברה לארכיון בג׳יני"),systemImage:"archivebox")
            }
            Button { g.decide("main",row,!g.onMain(row)) } label:{
                Label(g.onMain(row) ? g.l("Hide from Main","הסתרה מהראשי"):g.l("Show on Main","הצגה בראשי"),systemImage:g.onMain(row) ? "eye.slash":"eye")
            }
            if g.decision("archive",row) != nil {Button(g.l("Use source archive status","לפי הארכיון במקור")){g.decide("archive",row,nil)}}
            if g.decision("main",row) != nil {Button(g.l("Use channel default","ברירת המחדל של הערוץ")){g.decide("main",row,nil)}}
        }
    }
}
