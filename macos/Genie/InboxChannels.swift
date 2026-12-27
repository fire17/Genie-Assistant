import SwiftUI

private let sea=Color(red:0.53,green:0.97,blue:0.91)
private let night=Color(red:0.06,green:0.14,blue:0.19)

extension Filter {
    func includes(_ row:Chat)->Bool {
        switch self {
        case .all:return true
        case .favorites:return row.fav
        case .unread:return row.unread>0
        case .groups:return row.group==true || (row.provider==nil && row.jid.hasSuffix("@g.us"))
        }
    }
    @MainActor func title(_ g:Genie)->String {
        switch self {
        case .all:return g.l("All","הכול")
        case .favorites:return g.l("Favorites","מועדפים")
        case .unread:return g.l("Unread","לא נקראו")
        case .groups:return g.l("Groups","קבוצות")
        }
    }
}

struct InboxHeader:View {
    @ObservedObject var g:Genie
    var body:some View {
        HStack(spacing:9) {
            Mark(size:26)
            Text("Genie").font(.system(size:23,weight:.bold,design:.rounded))
            JerryButton(g:g)
            Spacer(minLength:0)
            Button {g.panel = .devices} label:{
                Image(systemName:"laptopcomputer.and.iphone").frame(width:28,height:30)
                    .foregroundStyle(g.device.online==true ? sea:.white)
            }.help(g.l("My connections","החיבורים שלי")).keyboardShortcut(",",modifiers:.command)
            Button {g.panel = .account} label:{
                Image(systemName:"gearshape").frame(width:25,height:30)
            }.help(g.l("Profile & sync","פרופיל וסנכרון"))
            Menu {
                Button(g.l("My connections","החיבורים שלי")){g.panel = .devices}
                Button(g.l("Profile & sync","פרופיל וסנכרון")){g.panel = .account}
                if g.hasPhoneInbox {Button(g.l("From phone","מהטלפון")){g.openPhoneInbox()}}
                Divider()
                Button(g.hebrew ? "English":"עברית"){g.hebrew.toggle()}
            } label:{Image(systemName:"ellipsis").frame(width:22,height:30)}
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help(g.l("More","עוד"))
        }.font(.system(size:17)).padding(.horizontal,16)
    }
}

struct ChannelIcon:View {
    let id:String
    var size:CGFloat=24
    private static let art:[String:NSImage] = {
        var images=[String:NSImage]()
        for name in ["whatsapp","telegram","messenger","instagram"] {
            guard let path=Bundle.main.url(forResource:name,withExtension:"svg"),
                  let image=NSImage(contentsOf:path),image.isValid else {continue}
            images[name]=image
        }
        return images
    }()
    var body:some View {
        Group {
            if let logo=Self.art[id] {
                Image(nsImage:logo).resizable().renderingMode(.original).scaledToFit()
            } else {
                Image(systemName:Sources.icon(id)).font(.system(size:19)).foregroundStyle(id=="whatsapp" ? sea:.white)
            }
        }.frame(width:size,height:size)
    }
}

struct ChannelStrip:View {
    @ObservedObject var g:Genie
    @Environment(\.accessibilityReduceMotion) private var reduce
    private func name(_ id:String)->String {
        if id=="main" {return g.l("Main","ראשי")}
        if g.hasInbox(id) {
            return id=="whatsapp" && !g.linked ? g.l("WhatsApp · From phone","WhatsApp · מהטלפון"):Sources.name(id)
        }
        let action=g.macServices.contains(where:{$0.id==id}) ? g.l("Set up","הגדרה"):g.l("My connections","החיבורים שלי")
        return Sources.name(id)+" · "+action
    }
    private func channel(_ id:String)->some View {
        let active=g.currentChannel==id
        return Button {g.selectChannel(id)} label:{
            HStack(spacing:5) {
                if id=="main" {
                    Image(systemName:"house")
                    Text(g.l("Main","ראשי")).lineLimit(1)
                } else {ChannelIcon(id:id).opacity(g.hasInbox(id) ? 1:0.8)}
            }.font(.system(size:14,weight:.semibold)).foregroundStyle(active ? sea:.white)
             .padding(.horizontal,id=="main" ? 11:7).frame(height:36)
             .background(active ? sea.opacity(0.13):.clear,in:Capsule())
             .overlay(Capsule().strokeBorder(active ? sea.opacity(0.55):.clear))
             .overlay(alignment:.topTrailing) {
                 if g.showDot(id) {Circle().fill(sea).frame(width:6,height:6).padding(2)}
             }.contentShape(Capsule())
        }.accessibilityLabel(name(id)).accessibilityAddTraits(active ? .isSelected:[])
         .help(name(id)).id(id)
    }
    var body:some View {
        HStack(spacing:5) {
            channel("main")
            ScrollViewReader { proxy in
                ScrollView(.horizontal,showsIndicators:false) {
                    HStack(spacing:2){ForEach(g.channelStrip,id:\.self){channel($0)}}.padding(.horizontal,2)
                }.onChange(of:g.currentChannel){_,id in
                    if id != "main" {withAnimation(reduce ? nil:.easeOut(duration:0.16)){proxy.scrollTo(id,anchor:.center)}}
                }
            }
            Menu {
                ForEach(g.channelStrip,id:\.self){ id in
                    Button(name(id)){g.selectChannel(id)}
                }
                Divider()
                Button(g.l("Manage connections","ניהול חיבורים")){g.panel = .devices}
            } label:{Image(systemName:"square.grid.2x2").font(.system(size:17)).frame(width:27,height:32)}
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize().help(g.l("All channels","כל הערוצים"))
        }.frame(height:38).padding(.horizontal,14)
    }
}

struct InboxFilters:View {
    @ObservedObject var g:Genie
    var body:some View {
        HStack(spacing:6) {
            ForEach(Filter.allCases,id:\.self){item in
                let chosen=g.filter==item
                Button {g.filter=item} label:{
                    Text(item.title(g)).font(.system(size:12,weight:.semibold)).lineLimit(1).minimumScaleFactor(0.85)
                        .padding(.horizontal,10).frame(height:28)
                        .foregroundStyle(chosen ? night:.white.opacity(0.86))
                        .background(chosen ? sea:.white.opacity(0.05),in:Capsule())
                        .overlay(Capsule().strokeBorder(.white.opacity(chosen ? 0:0.15)))
                }.accessibilityAddTraits(chosen ? .isSelected:[])
            }
            Spacer(minLength:0)
        }.padding(.horizontal,14)
    }
}

struct InboxDate:View {
    let at:Double,hebrew:Bool
    var body:some View {
        let date=Date(timeIntervalSince1970:at/1000)
        if Calendar.current.isDateInToday(date) {Text(date,style:.time)}
        else if Calendar.current.isDateInYesterday(date) {Text(hebrew ? "אתמול":"Yesterday")}
        else if Calendar.current.isDate(date,equalTo:Date(),toGranularity:.year) {Text(date,format:.dateTime.day().month(.abbreviated))}
        else {Text(date,format:.dateTime.day().month(.abbreviated).year(.twoDigits))}
    }
}

struct CopyStatus:View {
    @ObservedObject var g:Genie
    var body:some View {
        Button {g.panel = .devices} label:{
            HStack(spacing:6) {
                let connected=g.device.online==true
                let failed=g.history.failed || g.device.archiveError==true
                Image(systemName:failed ? "exclamationmark.triangle":connected ? "iphone":"iphone.slash")
                    .foregroundStyle(failed ? .orange:connected ? sea:.secondary)
                Text(failed ? g.l("Refresh failed","הרענון נכשל"):connected ? g.l("Phone online","הטלפון מחובר"):g.l("Phone offline","הטלפון לא מחובר"))
                Spacer(minLength:0)
                if let timestamp=g.device.archiveAt, timestamp>0 {
                    Text(g.l("Saved","נשמר")).foregroundStyle(.secondary)
                    InboxDate(at:timestamp,hebrew:g.hebrew)
                }
                Image(systemName:"chevron.forward").font(.caption2)
            }.lineLimit(1).font(.caption).contentShape(Rectangle())
        }.padding(.horizontal,18).help(g.l("Last change saved from the phone","השינוי האחרון שנשמר מהטלפון"))
    }
}
