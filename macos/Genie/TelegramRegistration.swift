import Foundation

// These two app registrations contain no user session. The optional developer
// entry is read-only and never falls back to another provider or phone key.
struct TelegramRegistration: Codable, Equatable, Sendable {
    let apiId:Int
    let apiHash:String
    init?(id:Int,hash:String) {
        guard (1...Int(Int32.max)).contains(id),hash.utf8.count==32,
              hash.utf8.allSatisfy({(48...57).contains($0)||(65...70).contains($0)||(97...102).contains($0)}) else {return nil}
        apiId=id;apiHash=hash.lowercased()
    }
    var input:[String:Any] {["apiId":apiId,"apiHash":apiHash]}
    static func registration(_ data:Data?) -> Self? {
        guard let data,data.count<=512,
              let object=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
              object.keys.count==2,
              let fields=try? JSONDecoder().decode(Self.self,from:data) else {return nil}
        return Self(id:fields.apiId,hash:fields.apiHash)
    }
    static func session(_ data:Data) throws -> Self {
        struct Session:Decodable {
            let apiId:Int,apiHash:String,account:Int64,session:String
        }
        guard data.count<=1<<20,let fields=try? JSONDecoder().decode(Session.self,from:data),
              fields.account>0,fields.account<=9007199254740991,!fields.session.isEmpty,
              let registration=Self(id:fields.apiId,hash:fields.apiHash) else {
            throw CocoaError(.fileReadCorruptFile)
        }
        return registration
    }
}

actor TelegramVault {
    static let shared=TelegramVault()
    static let local="telegram/app/v1",managed="telegram/app-shared/v1",session="telegram/v1"
    func savedSession() throws -> Data? {try Secrets.read(Self.session)}
    func configured() -> TelegramRegistration? {
        for key in [Self.local,Self.managed] {
            if let registration=TelegramRegistration.registration(try? Secrets.read(key)) {return registration}
        }
        return nil
    }
    // A successful sign-in or verified restoration is the only source of a
    // remembered app. A provisioning item and an unrelated Keychain entry
    // are never overwritten. App caching is independent of session storage.
    func authenticated(_ data:Data,restoring:Bool) throws -> Bool {
        let app=try TelegramRegistration.session(data)
        if !restoring {try Secrets.put(data,Self.session)}
        do {
            let previous=try Secrets.read(Self.local)
            if TelegramRegistration.registration(previous)==app {return true}
            let supplied=TelegramRegistration.registration(try Secrets.read(Self.managed))
            if previous != nil {try Secrets.delete(Self.local)}
            if app != supplied {try Secrets.put(try JSONEncoder().encode(app),Self.local)}
            return true
        }catch{return false}
    }
    @discardableResult func unlink(forgetRegistration:Bool) throws -> Bool {
        try Secrets.delete(Self.session)
        if forgetRegistration {
            do {try Secrets.delete(Self.local)}catch{return false}
        }
        return true
    }
}
