import SwiftUI

// Group presentation only. Routing always uses one original provider record,
// never the merged row, a display name or a guessed normalized number.
extension Chat {
    var channel:String {provider ?? "whatsapp"}
    var phoneIdentity:String? {
        guard group != true else{return nil}
        var candidate:String?
        if provider==nil && jid.hasSuffix("@s.whatsapp.net") {
            candidate="+"+jid.dropLast("@s.whatsapp.net".count)
        } else if provider==nil && jid.hasSuffix("@lid") || provider=="telegram" && jid.hasPrefix("tg.") {
            candidate=identityPhone
        }
        guard let number=candidate,number.first=="+",number.utf8.count>=8,number.utf8.count<=16,
              number.dropFirst().first != "0",number.utf8.dropFirst().allSatisfy({$0>=48 && $0<=57}) else{return nil}
        return number
    }
}
struct Aggregation {
    var peers=[String:Chat]()
    init(rows:[Chat],enabled:Bool) {
        guard enabled else{return}
        let candidates=Dictionary(grouping:rows.filter{$0.phoneIdentity != nil},by:{$0.phoneIdentity!})
        for set in candidates.values where set.count==2 {
            let a=set[0],b=set[1]
            guard a.channel != b.channel,a.archived==b.archived else{continue}
            peers[a.id]=b;peers[b.id]=a
        }
    }
    func combine(_ chats:[Chat])->[Chat] {
        guard !peers.isEmpty else{return chats}
        var result=[Chat](),visited=Set<String>()
        for item in chats where visited.insert(item.id).inserted {
            guard let peer=peers[item.id] else{result.append(item);continue}
            visited.insert(peer.id)
            var row=item.at>=peer.at ? item:peer
            row.unread=item.unread+peer.unread
            row.fav=item.fav || peer.fav
            row.pinned=item.pinned || peer.pinned
            row.combined=true
            result.append(row)
        }
        return result
    }
}
struct DisplayPost: Identifiable {
    let post:Post
    let channel:String
    let secondary:Bool
    var attachment:PhonePhoto?
    var id:String {channel+"/"+post.id}
}
extension Genie {
    var aggregation:Aggregation {aggregation(for:preferredInbox(for:source))}
    func aggregation(for preferred:[Chat])->Aggregation {
        let ready=source=="main" && query.isEmpty && !hasRows && !moreTelegram && linked &&
          telegramPhase=="ready" &&
          device.genieProfile?.flag("unified")==true
        guard ready else{return Aggregation(rows:[],enabled:false)}
        let all=preferred.filter{$0.provider==nil || $0.provider=="telegram"}
        var merged=Aggregation(rows:all,enabled:true)
        for c in all where !onMain(c) {
            if let peer=merged.peers.removeValue(forKey:c.id){merged.peers.removeValue(forKey:peer.id)}
        }
        return merged
    }
    var otherRoute:Chat? {
        guard let row=selected else{return nil}
        return aggregation.peers[row.id]
    }
    var timeline:[DisplayPost] {
        let channel=selected?.channel ?? "saved"
        let copied = earlierKey != nil && earlier.key == earlierKey ? earlier.items : []
        let primary=copied.map{DisplayPost(post:$0,channel:"phone",secondary:false)} +
            posts.map{DisplayPost(post:$0,channel:channel,secondary:false)}
        guard together,let other=otherRoute,other.id==otherLoaded else{return primary}
        return (primary + otherPosts.map{DisplayPost(post:$0,channel:other.channel,secondary:true)}).sorted{
            $0.post.at != $1.post.at ? $0.post.at<$1.post.at : $0.id<$1.id
        }
    }
    func clearOther(){
        otherJob=UUID();otherPosts=[];otherLoaded=nil;otherFailed=false
    }
    func fetchOther() async {
        clearOther()
        guard together,let row=otherRoute,let primary=selected else{return}
        let stamp=otherJob
        let reply:Reply
        if row.provider=="telegram"{reply=await telegram.ask("thread",["jid":row.id])}
        else{reply=await wa.ask(Command("thread",row.id,phase:"recent"))}
        guard stamp==otherJob,together,selected?.id==primary.id,otherRoute?.id==row.id else{return}
        guard let messages=reply.messages else {otherFailed=true;return}
        otherPosts=row.provider=="telegram" ? messages:Array(messages.reversed())
        otherLoaded=row.id
    }
}
struct RouteBar:View {
    @ObservedObject var g:Genie
    let row:Chat,other:Chat
    var body:some View {
        HStack(spacing:9){
            Button {g.together=true} label:{Text(g.l("All","הכול"))}.foregroundStyle(g.together ? Color.mint:Color.secondary)
            ForEach([row,other].sorted(by:{$0.channel>$1.channel})){ item in
                Button {
                    g.together=false
                    if item.id != row.id {g.show(item)}
                } label:{Text(Sources.name(item.channel))}
                  .foregroundStyle(!g.together && row.id==item.id ? Color.mint:Color.secondary)
            }
            Spacer()
            if g.together && g.otherLoaded==nil {
                if g.otherFailed {Button(g.l("Retry","ניסיון נוסף")){Task{await g.fetchOther()}}}
                else {ProgressView().controlSize(.small)}
            }
            Label(Sources.name(row.channel),systemImage:"arrow.up.circle").foregroundStyle(.mint)
                .help(g.l("Sends through this channel","השליחה תתבצע בערוץ הזה"))
        }.font(.callout).buttonStyle(.plain).padding(.horizontal,16).padding(.bottom,10)
    }
}
