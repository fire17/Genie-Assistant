import SwiftUI

struct PhonePhoto:Decodable,Identifiable {
    let id:String, at:Int64, mine:Bool
    static func read(_ bytes:Data)->[PhonePhoto]? {
        guard bytes.count<=8192,let items=try? JSONDecoder().decode([PhonePhoto].self,from:bytes),
              items.count<=30,Set(items.map(\.id)).count==items.count,
              items.allSatisfy({ item in
                  (0...253402300799999).contains(item.at) && item.id.utf8.count==64 &&
                  item.id.utf8.allSatisfy{(48...57).contains($0) || (97...102).contains($0)}
              }) else {return nil}
        return items.sorted{$0.at>$1.at}
    }
}

struct PhotoSource:Equatable {
    let room:String, grant:String, epoch:String
    init?(_ row:Chat,device:Reply) {
        guard let room=row.phoneRoom,!row.archived,device.hasPhone,
              device.resetPending != true,device.archiveError != true,device.archiveComplete==true,
              device.photoReady==true,let grant=device.snapshotGrant,let epoch=device.archiveEpoch else{return nil}
        self.room=room;self.grant=grant;self.epoch=epoch
    }
    func command(_ op:String,_ token:String,photo:String?=nil)->Command {
        var request=Command("phone.photo"+op,phase:grant,id:room,before:photo)
        request.transfer=token
        return request
    }
    func bytes(_ response:Reply,_ token:String)->Data? {
        guard response.error==nil,response.photoRequest==token,response.snapshotGrant==grant,
              response.photoChat==room,let bytes=response.bytes,bytes.count<=2<<20 else{return nil}
        return bytes
    }
}

// Only a deliberate click inside the current thread requests an index. The
// image and the list live in this popover and never enter Photos or Saved.
struct PhonePhotos:View {
    @ObservedObject var g:Genie
    let source:PhotoSource
    @State private var opened=false
    @State private var token:String?
    @State private var photo:String?
    @State private var items=[PhonePhoto]()
    @State private var image:NSImage?
    @State private var reading=false
    @State private var loading=false
    @State private var failed=false
    private var current:Bool {
        guard opened,g.panel==nil,!g.restartingPair,let row=g.selected,
              g.inboxGrant==source.grant else{return false}
        return PhotoSource(row,device:g.device)==source
    }
    private func close() {
        if let old=token { Task { _=await g.phone.ask(source.command("Cancel",old)) } }
        token=nil;reading=false;loading=false;failed=false;items=[];photo=nil;image=nil
    }
    private func load(_ id:String?) {
        guard current,!loading,id==nil || items.contains(where:{$0.id==id}) else{return}
        let request=UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
        photo=id;reading=false;loading=true;image=nil;failed=false;token=request
        Task {
            guard current,token==request else{return}
            let answer=await g.phone.ask(source.command("Query",request,photo:id))
            guard current,token==request else{_=await g.phone.ask(source.command("Cancel",request));return}
            if answer.photoRequest != request || answer.photoChat != source.room {loading=false;failed=true}
        }
    }
    private func receive(_ report:Reply) {
        guard current,loading,let request=token,report.photoRequest==request,report.photoChat==source.room else{return}
        if report.photoState=="failed" {loading=false;failed=true;return}
        guard report.photoState=="ready", !reading else{return}
        reading=true
        let pick=photo
        Task {
            let data=await g.phone.ask(source.command("Read",request,photo:pick))
            guard current,token==request else{return}
            loading=false
            guard let bytes=source.bytes(data,request) else{failed=true;return}
            if pick==nil,let list=PhonePhoto.read(bytes){items=list}
            else if pick != nil,let picture=NSImage(data:bytes) {image=picture}
            else {failed=true}
        }
    }
    var body:some View {
        Button {opened=true} label:{Image(systemName:"photo.on.rectangle").font(.title3)}
            .buttonStyle(.plain).accessibilityLabel(g.l("Photos from Android","תמונות מאנדרואיד"))
            .popover(isPresented:$opened) {
                VStack(spacing:12) {
                    HStack {
                        if image != nil {Button {image=nil;photo=nil} label:{Image(systemName:"chevron.backward")}}
                        Text(g.l("Photos from this chat","תמונות מהשיחה")).font(.headline)
                        Spacer()
                        Button {opened=false} label:{Image(systemName:"xmark.circle.fill")}
                            .buttonStyle(.plain).accessibilityLabel(g.l("Close","סגירה"))
                    }
                    if loading {
                        ProgressView().controlSize(.small).padding()
                    } else if failed {
                        Text(g.l("Couldn’t load from Android.","לא ניתן לטעון מאנדרואיד."))
                        Button(g.l("Refresh photos","רענון התמונות")){load(nil)}
                    } else if let image {
                        Image(nsImage:image).resizable().scaledToFit().frame(maxHeight:320)
                    } else if items.isEmpty {
                        Text(g.l("No photos available","אין תמונות זמינות")).foregroundStyle(.secondary)
                    } else {
                        Text(g.l("Select a photo to load it from Android.","בחרו תמונה כדי לטעון אותה מאנדרואיד."))
                            .foregroundStyle(.secondary).font(.callout)
                        ScrollView {
                            ForEach(items){ item in
                                Button {load(item.id)} label:{
                                    HStack {
                                        Image(systemName:item.mine ? "arrow.up.right":"arrow.down.left").foregroundStyle(.mint)
                                        Text(Date(timeIntervalSince1970:Double(item.at)/1000),format:.dateTime.day().month().year().hour().minute().second())
                                        Spacer()
                                        Image(systemName:"photo")
                                    }.contentShape(Rectangle()).padding(8)
                                }.buttonStyle(.plain)
                            }
                        }.frame(height:min(290,CGFloat(items.count)*45))
                    }
                }.padding(16).frame(width:340).onAppear {load(nil)}
            }
            .onChange(of:g.device.photoState){_,_ in receive(g.device)}
            .onChange(of:g.device.photoRequest){_,_ in receive(g.device)}
            .onChange(of:opened){_,on in if !on {close()}}
            .onChange(of:current){_,on in if !on {opened=false;close()}}
            .task(id:token) {
                guard let token else{return}
                do {try await Task.sleep(for:.seconds(32))} catch {return}
                if loading && self.token==token {loading=false;failed=true}
            }
            .onDisappear {opened=false;close()}
    }
}
