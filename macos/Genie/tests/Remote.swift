import Foundation
import IrohLib

// Run only next to a disposable copy of GenieEngine in an empty home.
@main struct Driver {
    static func main() async throws {
        guard let home=ProcessInfo.processInfo.environment["HOME"],home==ProcessInfo.processInfo.environment["TMPDIR"],!FileManager.default.fileExists(atPath:home+"/Library/Application Support/Genie for Mac") else{fatalError("require clean home")}
        let worker=Worker(phone:true)
        let network=AccountNetwork(worker)
        let online=CommandLine.arguments.contains("--internet")
        let key=SecretKey.generate().toBytes()
        let own=try await network.listen(key:key,localTest:!online)
        let unlock=await worker.ask(Command("phone.unlock",bytes:SecretKey.generate().toBytes()))
        let guardLink=await worker.ask(Command("phone.guard",bytes:SecretKey.generate().toBytes()))
        precondition(unlock.error==nil && guardLink.error==nil)
        let identity=UUID().uuidString.replacingOccurrences(of:"-",with:"").lowercased()
        let issued=await worker.ask(Command("phone.internet",id:own,bytes:key))
        precondition(issued.qr != nil)
        var direct="-"
        if !online {
            for _ in 0..<50{
                if let a=await network.testAddress(){direct=a;break}
                try await Task.sleep(nanoseconds:40_000_000)
            }
            precondition(direct != "-")
        }
        print(own,direct,identity)
        fflush(stdout)
        while let line=readLine() {
            let parts=line.split(separator:" ").map(String.init)
            guard let action=parts.first,action != "quit" else {break}
            let current=await worker.ask(Command("phone.status"))
            if action=="register" {
                let host=DirectoryHost(id:String(repeating:"a",count:32),services:[])
                let result=await worker.ask(Command("phone.directory",bytes:try JSONEncoder().encode(host)))
                print(result.error==nil ? "ok":"denied")
                fflush(stdout)
                continue
            }
            if action=="reset" {
                guard let target=current.resetTarget else { print("unavailable");fflush(stdout);continue }
                let reply=await worker.ask(Command("phone.resetLink",id:target.id,bytes:Data(target.lease.utf8)))
                precondition(reply.resetPending==true && reply.resetTarget==nil)
                precondition(reply.snapshotGrant==nil && reply.archiveRev==nil && reply.sharing==false)
                print("pending")
                fflush(stdout)
                continue
            }
            var id=action=="share" ? identity : action=="adopt" ? current.offer?.ticket : parts.last
            if ["archiveList","archiveThread","snapshotRead"].contains(action) {id=current.snapshotGrant}
            let v=await worker.ask(Command("phone."+action,action=="archiveThread" ? "thread":nil,id:id))
            if v.error != nil { print("denied") }
            else if action=="approvePersonal" {
                precondition(current.personalReady==true && v.personalPending==true)
                print("ok")
            }
            else if action=="snapshotRead" {
                let copy=try PhoneInbox.decode(v.bytes!,grant:current.snapshotGrant!,at:Date())
                let row=copy.rows.first!
                precondition(row.writable==false && row.provider=="phone" && row.unread==1 && row.pinned)
                precondition(copy.posts[row.id]?.first?.text=="שלום" && v.snapshotRev==current.snapshotRev)
                print("inbox-ok")
            }
            else if action=="archiveList" || action=="archiveThread" {
                precondition(current.archiveCount==1 && current.archiveMessages==1 && current.archiveComplete==true)
                let copy=try ChatHistory.page(reply:v,grant:current.snapshotGrant!,epoch:current.archiveEpoch!,at:Date())
                precondition(copy.rows.count==1 && copy.posts["phone.whatsapp.thread"]?.first?.text=="שלום")
                print("archive-ok")
            }
            else if action=="status" { print(v.genieProfile!.revision,v.genieProfile!.fields["main.telegram"] ?? "-",v.paired == true) }
            else { print("ok") }
            fflush(stdout)
        }
        await network.stop()
    }
}
