import Foundation
import CoreImage
import IrohLib

// Synthetic client, real directory transport, isolated loopback only.
@main struct BrowserSmoke {
    static func main() async throws {
        guard let home=ProcessInfo.processInfo.environment["HOME"],
              home==ProcessInfo.processInfo.environment["TMPDIR"],
              !FileManager.default.fileExists(atPath:home+"/Library/Application Support/Genie for Mac")
        else {fatalError("require clean home")}
        for path in ["offer","push","pull","sync","ack","options","inbox","directory extra","/request","request\nextra"] {
            precondition(BrowserWire.parse(Data((path+"\n").utf8))==nil)
        }
        precondition(BrowserWire.parse(Data("directory\n".utf8)+Data(repeating:65,count:16385))==nil)
        let worker=Worker(phone:true)
        let network=AccountNetwork(worker)
        let key=SecretKey.generate().toBytes()
        let own=try await network.listen(key:key,localTest:true)
        let code=await network.publicLink()
        precondition(code=="genie-mac://connect/v2/"+own)
        let guardLink=await worker.ask(Command("phone.guard",bytes:SecretKey.generate().toBytes()))
        let issued=await worker.ask(Command("phone.internetBrowserQuick",id:own,bytes:key))
        precondition(guardLink.error==nil && issued.qr != nil)
        let detector=CIDetector(ofType:CIDetectorTypeQRCode,context:nil,options:[CIDetectorAccuracy:CIDetectorAccuracyHigh])
        let symbol=detector?.features(in:CIImage(data:issued.qr!)!).first as? CIQRCodeFeature
        guard let fields=symbol?.messageString?.split(separator:" "),fields.count==3,
              fields[0]=="GENIE-MAC-V3",fields[1]==own,fields[2].count==64 else {fatalError("private QR")}
        let host=DirectoryHost(id:String(repeating:"a",count:32),services:[DirectoryService(id:"gmail",state:"active")])
        let record=try JSONEncoder().encode(host)
        let status=await worker.ask(Command("phone.directory",bytes:record))
        precondition(status.devices?.count==1)
        var direct:String?
        for _ in 0..<50 {
            direct=await network.testAddress()
            if direct != nil {break}
            try await Task.sleep(nanoseconds:40_000_000)
        }
        let client=try await Endpoint.bind(options:EndpointOptions(preset:presetMinimal(),bindAddr:"127.0.0.1:0",relayMode:.disabled()))
        let address=EndpointAddr(id:try EndpointId.fromString(s:own),relayUrl:nil,addresses:[direct!])
        let conn=try await client.connect(addr:address,alpn:Data("genie/directory/1".utf8))
        let stream=try await conn.openBi()
        let tx=stream.send(),rx=stream.recv()
        func ask(_ path:String,_ body:String="") async throws -> Data {
            let packet=BrowserWire.packet(Data((path+"\n"+body).utf8))
            // Split both the length prefix and the operation over writes.
            try await tx.writeAll(buf:packet.prefix(2))
            try await tx.writeAll(buf:packet.dropFirst(2).prefix(5))
            try await tx.writeAll(buf:packet.dropFirst(7))
            return try await BrowserWire.read(rx,limit:BrowserWire.maxReply)
        }
        let challenge=try await ask("request")
        precondition(challenge.count==10 && challenge.starts(with:Data("200\n".utf8)))
        let digits=String(decoding:challenge.dropFirst(4),as:UTF8.self)
        let pending=await worker.ask(Command("phone.status"))
        precondition(pending.quickActive==true && pending.code==digits && pending.approved != true)
        precondition((pending.quickRemainingMs ?? 0)>0 && pending.quickRemainingMs!<=issued.quickRemainingMs!)
        let accepted=try await ask("confirm-v3","\(fields[2])\n\(digits)\n0\nTest phone")
        precondition(accepted==Data("200\nlinked".utf8))
        let info=#"{"id":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","name":"Test iPhone","kind":"iphone","services":[]}"#
        let list=try await ask("directory",info)
        precondition(list.starts(with:Data("200\n".utf8)))
        let rows=try JSONDecoder().decode(Reply.self,from:list.dropFirst(4))
        precondition(rows.devices?.count==2 && rows.devices?.last?.browser==true)
        let state=await worker.ask(Command("phone.status"))
        precondition(state.paired==true && !state.hasPhone && state.quickRemainingMs==nil)
        let unlinked=try await ask("unlink")
        precondition(unlinked.starts(with:Data("204\n".utf8)))
        let clean=await worker.ask(Command("phone.status"))
        precondition(clean.paired==false)
        try? await client.close()
        await network.stop()
        print("Directory-only stream and selective unlink passed")
    }
}
