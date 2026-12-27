// On internet links, native account traffic and web directory traffic have
// distinct ALPNs, framing, operations and server-side device grants.
import Foundation
import IrohLib

actor AccountNetwork {
    static let protocolID = Data("genie/account/1".utf8)
    static let directoryID = Data("genie/directory/1".utf8)
    private var endpoint:Endpoint?
    func publicLink() -> String? {
        guard let endpoint,!endpoint.isClosed() else {return nil}
        return "genie-mac://connect/v2/" + endpoint.id().description
    }
    private var listener:Task<Void,Never>?
    private var epoch = UUID()
    private var sessions = 0
    private let worker:Worker
    init(_ worker:Worker) { self.worker = worker }

    func stop() async {
        epoch = UUID()
        listener?.cancel()
        listener = nil
        let old = endpoint
        endpoint = nil
        try? await old?.close()
    }

    func listen(key:Data,localTest:Bool=false,restoring:Bool=false) async throws -> String {
        let secret = try SecretKey.fromBytes(bytes:key)
        let id = secret.public().description
        if let ep=endpoint,ep.id().description==id,!ep.isClosed() {return id}
        await stop()
        let token = epoch
        let config = EndpointOptions(preset:localTest ? presetMinimal() : presetN0(),
            bindAddr:localTest ? "127.0.0.1:0" : nil,secretKey:key,alpns:[Self.protocolID,Self.directoryID],relayMode:localTest ? .disabled() : nil)
        let ep = try await Endpoint.bind(options:config)
        guard token==epoch,ep.id().description==id else {
            try? await ep.close()
            throw CancellationError()
        }
        endpoint=ep
        listener=Task { [weak self] in
            while !Task.isCancelled,let offer=await ep.acceptNext(){
                guard let self else{break}
                await self.admit(offer,token,id)
            }
        }
        // For an approved link the endpoint already has an identity. Keep it
        // bound through an offline launch so Iroh can follow network changes.
        // Only issuing a new invitation needs a reachable relay immediately.
        if !localTest && !restoring {
            for _ in 0..<120 {
                if token != epoch { throw CancellationError() }
                if ep.addr().relayUrl() != nil { return id }
                try await Task.sleep(nanoseconds:125_000_000)
            }
            await stop()
            throw URLError(.cannotConnectToHost)
        }
        return id
    }
    #if TEST_NETWORK
    func testAddress() -> String? { endpoint?.addr().directAddresses().first(where:{$0.hasPrefix("127.0.0.1:")}) }
    #endif
    func isActive()->Bool { endpoint?.isClosed()==false }
    // One long-lived stream on web. Validate the frame before allocating the
    // payload. The peer ID always comes from the authenticated QUIC connection.
    private func directory(_ connection:Connection,_ token:UUID,_ id:String,_ peer:String) async throws {
        let initial=timeout(connection,15)
        defer {initial.cancel()}
        let stream=try await connection.acceptBi()
        initial.cancel()
        let read=stream.recv(), send=stream.send()
        var idle: UInt64=15
        while token==epoch {
            let timer=timeout(connection,idle)
            defer {timer.cancel()}
            let data=try await BrowserWire.read(read,limit:BrowserWire.maxRequest)
            guard token==epoch,let (path,body)=BrowserWire.parse(data) else{return}
            let result=await worker.ask(Command("phone.browserFrame",peer,text:path,id:id,bytes:body))
            guard token==epoch,let reply=result.bytes,reply.count<=BrowserWire.maxReply else{return}
            try await send.writeAll(buf:BrowserWire.packet(reply))
            if reply.starts(with:Data("403\n".utf8)) || path=="unlink" {
                try await send.finish()
                _=try await send.stopped()
                return
            }
            idle = path=="request" ? 125 : 45
        }
    }

    private func timeout(_ connection:Connection,_ seconds:UInt64) -> Task<Void,Never> {
        Task {
            do {try await Task.sleep(nanoseconds:seconds*1_000_000_000)}
            catch {return}
            try? connection.close(errorCode:1,reason:Data())
        }
    }

    private func admit(_ offer:Incoming,_ token:UUID,_ id:String) async {
        guard epoch==token,sessions<18 else {try? await offer.refuse();return}
        sessions+=1
        Task {
            defer {sessions-=1}
            do {
                let connection = try await offer.accept().connect()
                defer { try? connection.close(errorCode:0, reason:Data()) }
                let peer=connection.remoteId().description
                if connection.alpn()==Self.directoryID {
                    try await directory(connection,token,id,peer)
                    return
                }
                guard connection.alpn()==Self.protocolID else{return}
                var challenging=false
                var rechecks=0
                while token==epoch {
                    // One in-flight stream per peer. Also bound idle and slow readers.
                    let deadline=timeout(connection,35)
                    defer {deadline.cancel()}
                    let stream=try await connection.acceptBi()
                    let data=try await stream.recv().readToEnd(sizeLimit:4*1024*1024+48)
                    guard token==epoch,let end=data.prefix(42).firstIndex(of:10),
                          let header=String(data:data[..<end],encoding:.ascii) else{return}
                    if header=="confirm-v3" && data.count-end-1>240 {return}
                    let result=await worker.ask(Command("phone.frame",peer,text:header,id:id,bytes:Data(data.dropFirst(end+1))))
                    guard epoch==token,let bytes=result.bytes else{return}
                    let send=stream.send()
                    try await send.writeAll(buf:bytes)
                    try await send.finish()
                    _ = try await send.stopped()
                    // A phone-first confirmation can be pending. Some Android
                    // versions recheck the same challenge on this very stream
                    // connection. The worker still authorizes every request.
                    if bytes.starts(with:Data("403\n".utf8)) {
                        guard header=="confirm", challenging, rechecks<50 else {return}
                        rechecks+=1
                    }
                    challenging = header=="request" && bytes.starts(with:Data("200\n".utf8))
                }
            } catch { return }
        }
    }
}

enum BrowserWire {
    static let maxRequest=16*1024+10
    static let maxReply=512*1024

    static func read(_ stream:RecvStream,limit:Int) async throws -> Data {
        let prefix=try await stream.readExact(size:4)
        let length=prefix.reduce(UInt32(0)) {($0 << 8) | UInt32($1)}
        guard length>0,length<=limit else {throw URLError(.cannotParseResponse)}
        return try await stream.readExact(size:length)
    }
    static func packet(_ payload:Data) -> Data {
        withUnsafeBytes(of:UInt32(payload.count).bigEndian){ Data($0) } + payload
    }
    static func parse(_ data:Data) -> (String,Data)? {
        guard data.count<=maxRequest,let end=data.prefix(11).firstIndex(of:10),
              let path=String(data:data[..<end],encoding:.ascii) else{return nil}
        let body=Data(data[data.index(after:end)...])
        switch path {
        case "request", "unlink":guard body.isEmpty else{return nil}
        case "confirm-v3":guard (75...240).contains(body.count) else{return nil}
        case "confirm":guard !body.isEmpty,body.count<=160 else{return nil}
        case "directory":guard !body.isEmpty,body.count<=16384 else{return nil}
        default:return nil
        }
        return (path,body)
    }
}

extension Genie {
    func internetPair(browser:Bool,profile:Bool) async ->Reply {
        let secret=SecretKey.generate()
        do {
            let key=secret.toBytes()
            let id=try await remote.listen(key:key)
            let result=await phone.ask(Command(browser ? "phone.internetBrowserQuick":"phone.internetQuick",
                                               text:!browser && profile ? "personal":nil,id:id,bytes:key))
            if result.error != nil {await remote.stop()}
            return result
        }catch{return Reply(error:"unavailable")}
    }
}
