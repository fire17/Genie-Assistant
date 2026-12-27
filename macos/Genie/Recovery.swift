import SwiftUI
import CryptoKit
import UniformTypeIdentifiers

enum Recovery {
    // The user stores the code separately. No original key, pairing, provider
    // session or message is serialized in the portable profile.
    private static let header = Data("GENIE-PROFILE/1\n".utf8)
    static func seal(_ profile:Profile) throws -> (Data,String) {
        let key = SymmetricKey(size:.bits256)
        let code=key.withUnsafeBytes{Data($0)}.base64EncodedString()
        let sealed=try AES.GCM.seal(JSONEncoder().encode(profile),using:key,authenticating:header)
        guard let combined=sealed.combined else {throw CocoaError(.fileWriteUnknown)}
        return (header+combined,code)
    }
    static func open(_ data:Data,with code:String) throws -> Data {
        guard data.count<=524288,data.starts(with:header),let key=Data(base64Encoded:code.trimmingCharacters(in:.whitespacesAndNewlines)),key.count==32 else{throw CocoaError(.fileReadCorruptFile)}
        let box=try AES.GCM.SealedBox(combined:data.dropFirst(header.count))
        let plain=try AES.GCM.open(box,using:SymmetricKey(data:key),authenticating:header)
        let profile=try JSONDecoder().decode(Profile.self,from:plain)
        return try JSONEncoder().encode(profile)
    }
}

struct RecoveryPanel:View {
    @ObservedObject var g:Genie
    @State private var code=""
    @State private var selected:URL?
    @State private var waiting=false
    @State private var failed=false
    var body:some View {
        VStack(alignment:.leading,spacing:14) {
            HStack {
                Label(g.device.genieProfile == nil ? g.l("Restore profile","שחזור פרופיל"):g.l("Back up profile","גיבוי פרופיל"),systemImage:"lock.doc").font(.title2.bold())
                Spacer()
                Button {code="";g.panel = .account} label:{Image(systemName:"xmark.circle.fill").font(.title2)}.buttonStyle(.plain).keyboardShortcut(.cancelAction)
            }
            Text(g.l("Includes your Genie ID, name, channel preferences and local chat choices with IDs. Pair devices and sign in to each service again. Messages and photos stay on the source device.","כולל את מזהה Genie, השם, העדפות הערוצים ובחירות מקומיות עם מזהי השיחות. נדרשים צימוד מחדש וכניסה לכל שירות בנפרד. הודעות ותמונות נשארות במכשיר המקור.")).fixedSize(horizontal:false,vertical:true).foregroundStyle(.secondary)
            if let profile=g.device.genieProfile {
                if code.isEmpty {
                    Button(g.l("Save encrypted file","שמירת קובץ מוצפן")){
                        let save=NSSavePanel()
                        save.nameFieldStringValue="Genie.genieprofile"
                        save.begin{answer in
                            guard answer == .OK,let url=save.url else{return}
                            do {
                                let (contents,secret)=try Recovery.seal(profile)
                                try contents.write(to:url,options:.atomic)
                                code=secret;failed=false
                            }catch{failed=true}
                        }
                    }.buttonStyle(.borderedProminent)
                }else{
                    Text(g.l("Store this code separately before closing. You need both the file and code to restore. The code is shown only now.","שמרו את הקוד בנפרד לפני הסגירה. לשחזור יידרשו גם הקובץ וגם הקוד. הקוד מוצג רק עכשיו.")).fixedSize(horizontal:false,vertical:true)
                    Text(verbatim:code).font(.system(size:14,design:.monospaced)).textSelection(.enabled).environment(\.layoutDirection,.leftToRight).padding(12).background(.black.opacity(0.3),in:RoundedRectangle(cornerRadius:12))
                }
            } else {
                Button(selected?.lastPathComponent ?? g.l("Choose a backup","בחירת גיבוי")){
                    let picker=NSOpenPanel()
                    picker.allowsMultipleSelection=false
                    picker.begin{answer in if answer == .OK {selected=picker.url}}
                }
                SecureField(g.l("Recovery code","קוד שחזור"),text:$code)
                Button(g.l("Restore on this Mac","שחזור במק הזה")){
                    guard let url=selected else{return}
                    waiting=true
                    let secret=code
                    Task {
                        defer {waiting=false}
                        do {
                            let profile=try await Task.detached{
                                let meta=try url.resourceValues(forKeys:[.isRegularFileKey,.fileSizeKey])
                                guard meta.isRegularFile==true,let size=meta.fileSize,size<=524288 else{throw CocoaError(.fileReadCorruptFile)}
                                return try Recovery.open(Data(contentsOf:url),with:secret)
                            }.value
                            await g.accountAction("recover",backup:profile)
                            code=""
                            if g.device.genieProfile != nil {g.panel = .account}else{failed=true}
                        }catch{failed=true}
                    }
                }.buttonStyle(.borderedProminent).disabled(selected==nil || code.isEmpty)
            }
            if failed {Text(g.l("Check the file, the code and access to this folder.","בדקו את הקובץ, את הקוד ואת הגישה לתיקייה.")).foregroundStyle(.orange)}
        }.disabled(waiting).padding(28).frame(width:478).controlSize(.large).background(Aurora()).clipShape(RoundedRectangle(cornerRadius:22))
    }
}
