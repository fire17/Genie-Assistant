import SwiftUI
import AVKit
import UniformTypeIdentifiers
import ImageIO

extension Genie {
    func nativeMediaTarget(_ post:Post)->(String,String)? {
        guard linked,tab != .saved,let row=selected,post.thumbRev != nil else{return nil}
        if row.provider==nil {return (row.id,post.id)}
        guard let key=localReadTarget(row),key==macTail.target,let id=post.originalID,
              macTail.items.contains(where:{$0.id==post.id && $0.originalID==id &&
                 $0.kind==post.kind && $0.thumbRev==post.thumbRev}) else{return nil}
        return (key.jid,id)
    }
    func embeddedPhoto(_ post:Post) async ->Data? {
        guard !Task.isCancelled,let (jid,id)=nativeMediaTarget(post) else{return nil}
        let selectedAt=selectionID
        let response=await wa.ask(Command("preview",jid,id:id,before:post.thumbRev))
        guard !Task.isCancelled,selectedAt==selectionID,nativeMediaTarget(post)?.0==jid else{return nil}
        return response.bytes
    }
    func clip(_ post:Post) async ->(bytes:Data,mime:String)? {
        guard let (jid,id)=nativeMediaTarget(post),["audio","video"].contains(post.kind),
              (post.size ?? 0)<=16<<20 else{return nil}
        let selectedAt=selectionID
        func current()->Bool {
            !Task.isCancelled && selectionID==selectedAt && nativeMediaTarget(post)?.0==jid &&
            panel==nil && posts.contains{$0.id==post.id && $0.thumbRev==post.thumbRev && $0.kind==post.kind}
        }
        guard current() else{return nil}
        let open=Command(post.kind=="audio" ? "openAudio":"openVisual",jid,id:id,before:post.kind=="audio" ? nil:post.thumbRev)
        guard let token=await wa.ask(open).token else{return nil}
        defer {Task{_=await wa.ask(Command("closeAudio",id:token))}}
        for _ in 0..<140 {
            guard current() else{return nil}
            let result=await wa.ask(Command("pollAudio",id:token))
            if result.status=="ready" {
                let reply=await wa.ask(Command("readClip",id:token))
                guard current(),let data=reply.bytes,data.count<=16<<20,let mime=reply.mime else{return nil}
                return (data,mime)
            }
            guard result.status=="loading" else{break}
            do{try await Task.sleep(for:.milliseconds(200))}catch{return nil}
        }
        return nil
    }
}

// No file URL or local server. AVFoundation may read only this in-memory MP4.
final class MemoryMovie:NSObject,AVAssetResourceLoaderDelegate {
    private let data:Data
    let url=URL(string:"genie-clip://memory/preview.mp4")!
    init(_ data:Data){self.data=data}
    func player()->AVPlayer {
        let asset=AVURLAsset(url:url)
        asset.resourceLoader.setDelegate(self,queue:DispatchQueue(label:"genie.media.range"))
        return AVPlayer(playerItem:AVPlayerItem(asset:asset))
    }
    func resourceLoader(_ loader:AVAssetResourceLoader,shouldWaitForLoadingOfRequestedResource request:AVAssetResourceLoadingRequest)->Bool {
        guard request.request.url==url else{return false}
        if let info=request.contentInformationRequest {
            info.contentType=UTType.mpeg4Movie.identifier
            info.isByteRangeAccessSupported=true
            info.contentLength=Int64(data.count)
        }
        if let range=request.dataRequest {
            let start=max(range.currentOffset,range.requestedOffset)
            let (limit,overflow)=range.requestedOffset.addingReportingOverflow(Int64(range.requestedLength))
            guard start>=0,start<=data.count,!overflow,limit>=start else{return false}
            let stop=range.requestsAllDataToEndOfResource ? data.count:Int(min(limit,Int64(data.count)))
            range.respond(with:data.subdata(in:Int(start)..<stop))
        }
        request.finishLoading()
        return true
    }
}

struct InlineClip:View {
    @ObservedObject var g:Genie
    let post:Post
    let item:PhonePhoto?
    @ObservedObject var media:ConversationMedia
    @State private var loading=false
    @State private var failed=false
    @State private var sound:AVAudioPlayer?
    @State private var movie:MemoryMovie?
    @State private var player:AVPlayer?
    @State private var load:Task<Void,Never>?
    private var video:Bool {post.kind=="video"}
    private var limit:Int {item == nil ? PhotoSource.full:(media.source?.maxClip ?? PhotoSource.legacy)}
    private var oversize:Bool {(post.size ?? 0)>limit}
    private var transfer:Double? {
        guard let item,media.progress?.id==item.id else{return nil}
        return media.progress?.fraction
    }
    private var sizeLabel:String {
        ByteCountFormatter.string(fromByteCount:Int64(post.size ?? 0),countStyle:.binary)
    }
    private func stop(){
        load?.cancel();load=nil;loading=false
        sound?.stop();sound=nil;player?.pause();player=nil;movie=nil
    }
    private func play() {
        if loading {stop();return}
        if let sound {
            if sound.isPlaying {sound.pause()} else {
                if sound.currentTime>=sound.duration-0.02 {sound.currentTime=0}
                if !sound.play(){failed=true}
            }
            return
        }
        guard !oversize else{return}
        loading=true;failed=false
        load=Task {
            let result:(bytes:Data,mime:String)?
            if let item,let key=g.openMedia {
                result=await media.read(item,g,source:key)
            } else if item==nil {result=await g.clip(post)}
            else {result=nil}
            guard !Task.isCancelled else{return}
            defer {loading=false}
            guard let result else {failed=true;return}
            if video && result.mime=="video/mp4" {
                let source=MemoryMovie(result.bytes)
                let video=source.player()
                movie=source;player=video;video.play()
            } else if !video && result.mime.hasPrefix("audio/") {
                let raw=result.bytes
                let bytes=await Task.detached {raw.starts(with:"OggS".utf8) ? VoiceNote.caf(raw):raw}.value
                guard !Task.isCancelled,let bytes,let audio=try? AVAudioPlayer(data:bytes),audio.play() else{failed=true;return}
                sound=audio
            } else {failed=true}
        }
    }
    var body:some View {
        Group {
            if let player {
                VideoPlayer(player:player).frame(width:290,height:172).clipShape(RoundedRectangle(cornerRadius:12))
                    .onReceive(NotificationCenter.default.publisher(for:.AVPlayerItemFailedToPlayToEndTime)){note in
                        if let current=note.object as? AVPlayerItem,current===player.currentItem {stop();failed=true}
                    }
            } else {
                TimelineView(.periodic(from:.now,by:sound==nil ? 3600:0.25)) {_ in
                    Button(action:play) {
                        HStack(spacing:12) {
                            if loading {
                                ZStack {
                                    if let transfer {
                                        Circle().stroke(.secondary.opacity(0.25),lineWidth:2)
                                        Circle().trim(from:0,to:transfer).stroke(style:StrokeStyle(lineWidth:2,lineCap:.round))
                                            .rotationEffect(.degrees(-90))
                                    } else {ProgressView().controlSize(.small)}
                                    Image(systemName:"stop.fill").font(.system(size:9))
                                }.frame(width:26,height:26)
                            }
                            else {Image(systemName:oversize ? "exclamationmark.circle":failed ? "arrow.clockwise.circle.fill":sound?.isPlaying==true ? "pause.circle.fill":"play.circle.fill").font(.title)}
                            VStack(alignment:.leading,spacing:5) {
                                Text(video ? g.l("Video","וידאו"):post.kind=="voice" ? g.l("Voice message","הודעה קולית"):g.l("Audio","שמע")).font(.headline)
                                if oversize {
                                    Text(limit==PhotoSource.legacy && (post.size ?? 0)<=PhotoSource.full
                                         ? g.l("Update both devices and check media access","עדכנו את שני המכשירים ובדקו הרשאת מדיה")
                                         : g.l("Over 16 MiB · View in WhatsApp","מעל 16 MiB · צפייה ב־WhatsApp")).font(.caption)
                                } else if loading {
                                    Text(transfer.map {String(Int($0*100))+"%  ·  "+sizeLabel} ?? g.l("Loading…","בטעינה…"))
                                        .font(.caption.monospacedDigit())
                                }
                                else if failed {Text(g.l("Couldn’t play · Retry","הניגון נכשל · נסו שוב")).font(.caption)}
                                else if let sound {
                                    ProgressView(value:min(1,sound.currentTime/max(0.01,sound.duration))).frame(width:145)
                                }
                            }
                            if let duration=sound.map({Int($0.currentTime)}) ?? item?.seconds {
                                Text(String(format:"%d:%02d",duration/60,duration%60)).font(.caption.monospacedDigit())
                            }
                        }.padding(.vertical,5)
                    }.buttonStyle(.plain).disabled(oversize)
                        .help(loading ? g.l("Cancel download","ביטול הורדה"):g.l("Play or pause","ניגון או השהיה"))
                }
            }
        }.onDisappear{stop()}.onChange(of:g.panel != nil){_,open in if open {stop()}}
    }
}

struct PhotoCell:View {
    @ObservedObject var g:Genie
    let post:Post
    let item:PhonePhoto?
    @ObservedObject var media:ConversationMedia
    @State private var image:NSImage?
    @State private var full:Data?
    @State private var loading=true
    @State private var retry=0
    private struct Load:Equatable {
        let post:String, revision:String?, item:PhonePhoto?, source:PhotoSource?, retry:Int
    }
    @State private var loaded:Load?
    var body:some View {
        let identity=Load(post:post.id,revision:post.thumbRev,item:item,source:item==nil ? nil:g.openMedia,retry:retry)
        let ready=identity==loaded && (item==nil || (identity.source != nil && identity.source==media.source))
        return Button {
            if let full,item != nil,ready {media.expanded=full}
            else if item != nil {retry+=1}
            else {Task{await g.photo(post)}}
        } label:{
            if let image,ready {
                Image(nsImage:image).resizable().scaledToFit().frame(maxWidth:292,maxHeight:220)
                    .clipShape(RoundedRectangle(cornerRadius:12))
            } else if loading || g.opening==post.id {
                ProgressView().controlSize(.small).frame(width:206,height:122)
            } else {
                Label(item==nil ? g.l("View photo","הצגת תמונה"):g.l("Retry photo","טעינת תמונה מחדש"),systemImage:"photo").padding(10)
            }
        }.buttonStyle(.plain)
            .accessibilityLabel(ready && image != nil ? g.l("View photo","הצגת תמונה") :
                loading ? g.l("Loading photo","טוענים תמונה") : g.l("Retry photo","טעינת תמונה מחדש"))
            .accessibilityIdentifier(ready && image != nil ? "genie.photo.loaded" : "genie.photo.pending")
            .task(id:identity) {
                loading=true;image=nil;full=nil;loaded=nil
                defer {if !Task.isCancelled {loading=false}}
                let raw:Data?
                if let item,let key=identity.source {
                    raw=await media.photo(item,g,source:key)
                } else if item != nil {raw=nil}
                else if let local=post.localPhoto {raw=local}
                else if g.tab == .saved {raw=LocalJournal.photo(post.id)}
                else {raw=await g.embeddedPhoto(post)}
                guard !Task.isCancelled else{return}
                let thumb=await Task.detached(priority:.utility) {()->CGImage? in
                    guard let raw,let src=CGImageSourceCreateWithData(raw as CFData,nil) else{return nil}
                    let settings=[kCGImageSourceCreateThumbnailFromImageAlways:true,
                                  kCGImageSourceCreateThumbnailWithTransform:true,
                                  kCGImageSourceThumbnailMaxPixelSize:640] as CFDictionary
                    return CGImageSourceCreateThumbnailAtIndex(src,0,settings)
                }.value
                guard !Task.isCancelled,item==nil || (identity.source != nil && media.source==identity.source && media.source==g.openMedia) else{return}
                loaded=identity
                image=thumb.map{NSImage(cgImage:$0,size:.zero)}
                if item != nil,thumb != nil {full=raw}
            }.onDisappear {image=nil;full=nil;loaded=nil}
    }
}

struct MediaHint:View {
    @ObservedObject var g:Genie
    @ObservedObject var media:ConversationMedia
    let row:Chat
    var statusOnly=false
    var body:some View {
        HStack(spacing:10) {
            if media.reading {ProgressView().controlSize(.small)}
            else {Image(systemName:row.kind=="photo" ? "photo":"paperclip")}
            if g.posts.isEmpty,g.macTail.hasOlder(for:g.localReadTarget(row)) {
                Button(g.l("Earlier messages","הודעות קודמות")){Task{await g.loadChat(row.id,older:true)}}
                    .disabled(g.history.threadBusy)
            } else if media.failed,let key=g.openMedia,key==media.source {
                Button(g.l("Retry media","טעינת מדיה מחדש")){Task{await media.refresh(g,source:key)}}
                    .disabled(media.reading)
            } else if media.reading {Text(g.l("Loading media…","טוענים מדיה…"))}
            else if row.archived {Text(g.l("Media stays on Android for archived chats.","מדיה משיחות בארכיון נשארת באנדרואיד."))}
            else if g.device.online != true,g.openMedia==nil {Text(g.l("Android media offline · Open Genie on your phone","מדיה מאנדרואיד לא זמינה · פתחו את ג׳יני בטלפון"))}
            else if g.device.archiveComplete != true,g.device.archiveAppend != true {Text(g.l("Media follows text sync","המדיה תיטען אחרי סנכרון הטקסט"))}
            else if g.openMedia?.clips != true {
                Text(g.openMedia != nil
                     ? g.l("Photos only. For voice and video, allow WhatsApp media previews on Android in My connections → Link or manage a Mac.",
                           "תמונות בלבד. לקול ולווידאו, אפשרו תצוגת מדיה מ־WhatsApp באנדרואיד דרך החיבורים שלי ← צימוד וניהול מק.")
                     : g.l("Open Genie on Android. If media stays unavailable, check WhatsApp media previews in My connections → Link or manage a Mac.",
                           "פתחו את ג׳יני באנדרואיד. אם המדיה עדיין חסרה, בדקו את תצוגת המדיה מ־WhatsApp בחיבורים שלי ← צימוד וניהול מק."))
                    .fixedSize(horizontal:false,vertical:true)
            } else {Text(g.l("No preview for this attachment","אין תצוגה מקדימה לקובץ הזה"))}
            if !statusOnly {InboxDate(at:row.at,hebrew:g.hebrew)}
        }.font(.caption).foregroundStyle(.secondary).padding(.vertical,8)
            .accessibilityIdentifier("genie.media.status")
    }
}
