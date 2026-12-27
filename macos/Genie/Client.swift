import AppKit
import SwiftUI
import UniformTypeIdentifiers
import ImageIO

// One private pipe per capability. Neither a slow upload nor a slow LAN peer
// can hold up the other service or the main queue.
struct Command: Encodable {
    let op: String
    var jid: String?, text: String?, phase: String?, id: String?, before: String?, offset: Int?
    var transfer: String?, bytes: Data?, phone: String?
    init(_ op: String, _ jid: String? = nil, text: String? = nil, phase: String? = nil,
         id: String? = nil, before: String? = nil, offset: Int? = nil, bytes: Data? = nil) {
        self.op = op
        self.jid = jid
        self.text = text
        self.phase = phase
        self.id = id
        self.before = before
        self.offset = offset
        self.bytes = bytes
        if op == "photo" { transfer = UUID().uuidString }
    }
}
struct Picture: Codable { var bytes: Data? }
struct Chat: Codable, Identifiable {
    let jid: String, name: String
    var at: Double = 0, unread: Int = 0, text: String = "", kind: String = ""
    var fav: Bool = false, pinned: Bool = false, archived: Bool = false
    var draftPreview: String?, avatar: Picture?, pinRank:Int64?
    var provider:String?, writable:Bool?, group:Bool?, identityPhone:String?, combined:Bool?
    var isSelf:Bool?
    var id: String { jid }
}
struct Post: Codable, Identifiable {
    let id: String, mine: Bool, text: String, kind: String, at: Double
    var originalID:String?
    var sender: String?, caption: String?, thumbRev: String?, localPhoto: Data?, pending: Bool?, size: Int?
}
struct ProposedIdentity:Decodable {let id:String,name:String,ticket:String}
struct Reply: Decodable {
    var quickActive:Bool?, pairElapsedMs:Int?, quickRemainingMs:Int?
    var portraitsReady:Bool?,portraitState:String?,portraitID:String?,portraits:[PhonePortrait]?
    var mediaReady:Bool?, mime:String?
    var mediaMaxBytes:Int?, photoReceived:Int?
    var photoReady:Bool?, photoRequest:String?, photoState:String?, photoChat:String?
    var replySetup:String?
    var relayReady:Bool?, relayNonce:String?, relayID:String?, relayChat:String?, relayState:String?
    var personalReady: Bool?, personalPending: Bool?
    var snapshotGrant: String?, snapshotRev: String?, snapshotBlocked: Bool?
    var resetSupported:Bool?, resetPending:Bool?, resetLease:String?
    var archiveTotal:Int?, archiveAppend:Bool?
    var archiveListRev:String?
    var archiveRev: String?, archiveEpoch: String?, archiveError: Bool?, archiveComplete: Bool?, archiveCount: Int?, archiveMessages: Int?, archiveAt: Double?
    var devices: [DirectoryDevice]?
    var adding: Bool?, hasPrimary: Bool?
    var offer:ProposedIdentity?
    var error: String?, phase: String?, linked: Bool?, rev: Int?, contactRev: Int?, avatarRev: Int?
    var code: String?, qr: Data?, chats: [Chat]?, messages: [Post]?, more: Bool?, draft: String?
    var bytes: Data?, id: String?, cached: Bool?, upgrade: String?
    var token: String?, status: String?, size: Int?
    var url:String?,partial:Bool?
    var state:String?, session:String?, change:Int?
    var at:Double?
    var account:String?, genieProfile:Profile?, conflicts:[String]?, sharing:Bool?, lastSync:Double?
    var organize:Bool?, internet: Bool?, paired: Bool?, active: Bool?, online: Bool?, profile: String?, approved: Bool?, incoming: String?, queued: Bool?
}
actor Worker {
    let phone: Bool, mail:Bool
    private var process: Process?
    private var input: FileHandle?
    private var output: FileHandle?
    init(phone: Bool = false,mail:Bool=false) {self.phone=phone;self.mail=mail}
    func ask(_ command: Command) -> Reply {
        do {
            if process == nil {
                let child = Process(), requests = Pipe(), replies = Pipe()
                child.executableURL = Bundle.main.executableURL!.deletingLastPathComponent().appendingPathComponent("GenieEngine")
                child.arguments = phone ? ["--phone"] : mail ? ["--gmail"]:[]
                child.standardInput = requests
                child.standardOutput = replies
                child.standardError = FileHandle.nullDevice
                try child.run()
                process = child
                input = requests.fileHandleForWriting
                output = replies.fileHandleForReading
            }
            guard let child = process, child.isRunning, let input, let output else { throw CocoaError(.fileReadUnknown) }
            var request = try JSONEncoder().encode(command)
            request.append(10)
            try input.write(contentsOf: request)
            var line = Data()
            while line.last != 10 {
                let chunk = output.availableData
                guard !chunk.isEmpty, line.count + chunk.count <= 32 * 1024 * 1024 else { throw CocoaError(.fileReadTooLarge) }
                line.append(chunk)
            }
            return try JSONDecoder().decode(Reply.self, from: line)
        } catch {
            try? input?.close()
            try? output?.close()
            process = nil
            input = nil
            output = nil
            // Resends after a failed read can duplicate a real message.
            return Reply(error: command.op == "sendCopy" ? "unknown" : "unavailable")
        }
    }
}

enum Pictures {
    // Render a fresh bitmap. EXIF, GPS, paths and original filenames never
    // accompany the displayed pixels across the link.
    static func jpeg(_ data: Data) -> Data? {
        guard data.count <= 32 << 20, let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
              kCGImageSourceCreateThumbnailFromImageAlways: true,
              kCGImageSourceCreateThumbnailWithTransform: true,
              kCGImageSourceThumbnailMaxPixelSize: 2048] as CFDictionary) else { return nil }
        let result = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: 0.86] as CFDictionary)
        guard CGImageDestinationFinalize(target), result.length <= 4 << 20 else { return nil }
        return result as Data
    }
}
struct LocalJournal: Codable {
    var posts: [Post] = []
    var draft = ""
    enum CodingKeys:String,CodingKey { case posts, draft }
    static func image(_ id:String) -> URL? {
        guard UUID(uuidString:id) != nil else { return nil }
        return folder.appendingPathComponent(id+".jpg")
    }
    static func photo(_ id:String) -> Data? {
        guard let path = image(id) else { return nil }
        return try? Data(contentsOf:path,options:.mappedIfSafe)
    }
    static let folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Genie for Mac",isDirectory:true)
    static let file = folder.appendingPathComponent("journal.json")
    static func load() throws -> Self {
        if !FileManager.default.fileExists(atPath: file.path) { return .init() }
        return try JSONDecoder().decode(Self.self, from: Data(contentsOf: file))
    }
    func save() throws {
        try FileManager.default.createDirectory(at: Self.folder, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        var metadata = self
        for i in metadata.posts.indices where metadata.posts[i].localPhoto != nil {
            guard let dest = Self.image(metadata.posts[i].id) else { throw CocoaError(.fileWriteInvalidFileName) }
            if !FileManager.default.fileExists(atPath:dest.path) {
                try metadata.posts[i].localPhoto?.write(to:dest,options:.atomic)
            }
            metadata.posts[i].localPhoto = nil
        }
        try JSONEncoder().encode(metadata).write(to: Self.file, options: .atomic)
    }
}
