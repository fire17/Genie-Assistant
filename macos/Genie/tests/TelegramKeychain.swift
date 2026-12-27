// Compile only with TelegramRegistration.swift. This target has no Security
// import or provider network and uses only process-local synthetic records.
import Foundation

enum Secrets {
    static var storage=[String:Data]()
    static var blocked=false
    static func read(_ key:String)throws -> Data? {storage[key]}
    static func put(_ data:Data,_ key:String)throws {
        guard !blocked,storage[key]==nil else{throw CocoaError(.fileWriteNoPermission)}
        storage[key]=data
    }
    static func delete(_ key:String)throws {storage[key]=nil}
}

@main struct TelegramKeychainCheck {
    static func main() async throws {
        let vault=TelegramVault.shared
        let own=TelegramRegistration(id:7,hash:String(repeating:"a",count:32))!
        let shared=TelegramRegistration(id:9,hash:String(repeating:"b",count:32))!
        func session(_ app:TelegramRegistration)throws -> Data {
            var data=app.input
            data["session"]="unit"
            data["account"]=42
            return try JSONSerialization.data(withJSONObject:data)
        }
        func check(_ condition:Bool) {precondition(condition)}
        check(await vault.configured()==nil)
        check(TelegramRegistration(id:0,hash:own.apiHash)==nil)
        check(TelegramRegistration(id:7,hash:own.apiHash+"\n")==nil)
        check(TelegramRegistration.registration(try session(own))==nil)
        Secrets.storage[TelegramVault.managed]=try JSONEncoder().encode(shared)
        check(await vault.configured()==shared)
        check(try await vault.authenticated(session(shared),restoring:false))
        check(Secrets.storage[TelegramVault.local]==nil)
        try await vault.unlink(forgetRegistration:true)
        check(await vault.configured()==shared)
        check(try await vault.authenticated(session(own),restoring:false))
        check(await vault.configured()==own)
        let app=try JSONSerialization.jsonObject(with:Secrets.storage[TelegramVault.local]!) as! [String:Any]
        check(Set(app.keys)==Set(["apiId","apiHash"]))
        try await vault.unlink(forgetRegistration:false)
        check(try await vault.savedSession()==nil)
        check(await vault.configured()==own)
        try await vault.unlink(forgetRegistration:true)
        check(await vault.configured()==shared)
        Secrets.storage.removeAll()
        Secrets.blocked=true
        do {
            _=try await vault.authenticated(session(own),restoring:false)
            preconditionFailure()
        }catch{}
        check(await vault.configured()==nil)
        Secrets.blocked=false
        let legacy=try session(own)
        Secrets.storage[TelegramVault.session]=legacy
        check(await vault.configured()==nil)
        check(try await vault.authenticated(legacy,restoring:true))
        check(await vault.configured()==own)
        check(try await vault.savedSession()==legacy)
        print("Telegram app registration, provisioning, isolated reuse, old session restoration and storage denial passed")
    }
}
