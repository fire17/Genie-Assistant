import SwiftUI

// These are display-only records. A device ID is never an authentication key.
// Keep the outbound type separate from Reply so it cannot carry a grant, local
// account handle, chat content, machine name, or a provider session by mistake.
struct DirectoryService: Codable, Equatable {
    let id: String
    let state: String
    var account: String?
}
struct DirectoryHost: Encodable, Equatable {
    let id: String
    let kind = "mac"
    let name = "Mac"
    let services: [DirectoryService]

    static func localID(_ storage: UserDefaults = .standard) -> String {
        let key = "directory-device-v1"
        if let id = storage.string(forKey:key), id.count == 32,
           id.utf8.allSatisfy({(48...57).contains($0) || (97...102).contains($0)}) {return id}
        let generated = UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
        storage.set(generated,forKey:key)
        return generated
    }
}
struct DirectoryDevice: Decodable, Identifiable {
    let id: String
    let kind: String
    let name: String
    let lastSeen: Int64
    let primary: Bool?
    var browser: Bool?, directoryOnly:Bool?
    let services: [DirectoryService]?
    var seen: Date? {
        lastSeen > 0 ? Date(timeIntervalSince1970:Double(lastSeen)/1000) : nil
    }
    func fresh(at date: Date) -> Bool {
        guard let seen else {return false}
        return (0..<45).contains(date.timeIntervalSince(seen))
    }
}

extension Reply {
    var hasPhone: Bool {paired == true && hasPrimary != false}
    var mainPhone: DirectoryDevice? {devices?.first(where:{$0.primary == true})}
}
extension Genie {
    var linkedDevices: [DirectoryDevice] {
        (device.devices ?? []).filter { $0.id != directoryID }
    }
    var macServices: [DirectoryService] {
        let wa = linked ? (phase == "online" ? "active" : phase == "connecting" ? "syncing" : "offline") :
            (["pairing","qr","connecting"].contains(phase) ? "syncing" : "action")
        let tg = telegramPhase == "ready" ? (telegramListing ? "syncing" : "active") :
            ["connecting","closing","qr","password"].contains(telegramPhase) ? "syncing" : "action"
        let gmail = mailPhase == "ready" ? (mailBusy ? "syncing" : Date().timeIntervalSince(lastMailSuccess)<240 ? "active" : "offline") :
            ["checking","saving","waiting","closing"].contains(mailPhase) ? "syncing" : "action"
        return [DirectoryService(id:"whatsapp",state:wa),DirectoryService(id:"telegram",state:tg),
                DirectoryService(id:"gmail",state:gmail)]
    }
    func directoryCommand() -> Command {
        let record = DirectoryHost(id:directoryID,services:macServices)
        return Command("phone.directory",bytes:try? JSONEncoder().encode(record))
    }
}
