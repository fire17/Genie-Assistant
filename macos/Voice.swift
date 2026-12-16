import Foundation
import AVFoundation

// The panel talks only to the same local service as the phone. Credentials
// never enter WebKit or the app bundle. Refuse cross-origin redirects.
#if COMPOSER_TEST
let service = URL(string:"http://127.0.0.1:43738")!
#else
let service = URL(string:"http://127.0.0.1:43721")!
#endif
final class Loopback: NSObject, URLSessionTaskDelegate {
    static let shared = URLSession(configuration:.ephemeral, delegate:Loopback(), delegateQueue:nil)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
func saveTrace(_ body: String, completion: @escaping (Int)->Void) {
    guard body.utf8.count <= 200000 else { completion(413); return }
    var request = URLRequest(url:service.appendingPathComponent("compose/event"))
    request.httpMethod = "POST"
    request.setValue("application/json", forHTTPHeaderField:"Content-Type")
    request.setValue("same-origin", forHTTPHeaderField:"Sec-Fetch-Site")
    request.setValue("1", forHTTPHeaderField:"X-Compose")
    request.setValue(service.absoluteString, forHTTPHeaderField:"Origin")
    request.httpBody = Data(body.utf8)
    Loopback.shared.dataTask(with:request) { _, r, _ in
        DispatchQueue.main.async { completion((r as? HTTPURLResponse)?.statusCode ?? 503) }
    }.resume()
}

final class Mic {
    private let engine = AVAudioEngine()
    private var installed = false
    func start(_ packet:@escaping (Data,Float)->Void) throws {
        let input = engine.inputNode
        let format = input.outputFormat(forBus:0)
        guard format.channelCount > 0, format.sampleRate >= 8000, format.commonFormat == .pcmFormatFloat32 else {
            throw NSError(domain:"Microphone", code:1)
        }
        // Preserve fractional positions between tap buffers, including 44.1 kHz.
        let width = format.sampleRate / 24000
        var space = width, sum = 0.0, frame = [Int16](repeating:0,count:480), pos = 0, peak:Float = 0
        input.installTap(onBus:0,bufferSize:960,format:format) { buffer,_ in
            guard let x = buffer.floatChannelData?[0] else {return}
            for i in 0..<Int(buffer.frameLength) {
                let value = x[i*buffer.stride]
                peak = max(peak,abs(value))
                var left = 1.0
                while left > 1e-7 {
                    let part = min(space,left)
                    sum += Double(value)*part; left -= part; space -= part
                    if space < 1e-7 {
                        frame[pos] = Int16((min(1,max(-1,sum/width))*32767).rounded()).littleEndian
                        pos += 1; space = width; sum = 0
                        if pos == 480 {
                            frame.withUnsafeBytes { packet(Data($0),peak) }
                            pos = 0; peak = 0
                        }
                    }
                }
            }
        }
        installed = true
        engine.prepare()
        try engine.start()
    }
    func stop(){
        if installed { engine.inputNode.removeTap(onBus:0);installed = false }
        engine.stop()
    }
}

final class Voice {
    private var socket: URLSessionWebSocketTask?
    private var microphone: Mic?
    private var worker: Process?
    private var pending = 0
    private var tick = 0
    var token = ""
    var emit: (String,Any,String)->Void = {_,_,_ in}
    private func failure(_ message:String, _ key:String){
        guard token==key else {return}
        stop()
        emit("closed",message,key)
    }
    private func check(_ key:String, retries:Int) {
        guard key==token else {return}
        var request = URLRequest(url:service.appendingPathComponent("health"))
        request.timeoutInterval = 1
        Loopback.shared.dataTask(with:request) { [weak self] bytes,response,error in
            DispatchQueue.main.async {
                guard let self=self, self.token==key else {return}
                if let data=bytes,let info=try? JSONSerialization.jsonObject(with:data) as? [String:Any],
                   info["app"] as? String=="nima-duplex",info["writer"] as? Bool==true {
                    self.connect(key);return
                }
                if error != nil && retries>0 {
                    if retries==12 { self.launchService() }
                    DispatchQueue.main.asyncAfter(deadline:.now()+0.28){self.check(key,retries:retries-1)}
                } else {self.failure("The local Genie service is unavailable. Your draft is safe.",key)}
            }
        }.resume()
    }
    private func launchService() {
        guard worker?.isRunning != true,
              let config=Bundle.main.url(forResource:"Local",withExtension:"plist"),
              let settings=NSDictionary(contentsOf:config),
              let bun=settings["Bun"] as? String,let path=settings["Service"] as? String,
              FileManager.default.fileExists(atPath:path+"/server.ts") else {return}
        let p=Process();p.executableURL=URL(fileURLWithPath:bun)
        p.arguments=["server.ts"];p.currentDirectoryURL=URL(fileURLWithPath:path)
        var env=ProcessInfo.processInfo.environment
        env["NIMA_PORT"]="43721";env["PATH"]=(bun as NSString).deletingLastPathComponent+":/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
        p.environment=env;p.standardOutput=FileHandle.nullDevice;p.standardError=FileHandle.nullDevice
        do {try p.run();worker=p} catch {}
    }
    func open(_ key:String) {
        stop();token=key
        #if COMPOSER_TEST
        check(key,retries:0)
        #else
        AVCaptureDevice.requestAccess(for:.audio){ [weak self] granted in
            DispatchQueue.main.async {
                guard let self=self,self.token==key else {return}
                if granted {self.check(key,retries:12)}
                else {self.failure("Allow microphone access for Genie Composer in System Settings.",key)}
            }
        }
        #endif
    }
    private func connect(_ key:String) {
        var request = URLRequest(url:URL(string:"ws://"+service.host!+":"+String(service.port!)+"/session")!)
        request.setValue(service.absoluteString,forHTTPHeaderField:"Origin")
        let task = Loopback.shared.webSocketTask(with:request)
        socket=task;task.resume();receive(task,key)
    }
    private func receive(_ task:URLSessionWebSocketTask,_ key:String) {
        task.receive { [weak self] reply in
            DispatchQueue.main.async {
                guard let self=self,self.token==key,task===self.socket else{return}
                switch reply {
                case .success(let msg):
                    if case .string(let text)=msg {self.emit("event",text,key)}
                    self.receive(task,key)
                case .failure: self.failure("Voice disconnected. Your draft is safe.",key)
                }
            }
        }
    }
    func send(_ message:URLSessionWebSocketTask.Message) {
        guard let task=socket else{return}
        let key=token
        guard pending<125 else{failure("Connection too slow to keep audio aligned.",key);return}
        pending += 1
        task.send(message){[weak self] error in
            DispatchQueue.main.async{
                guard let self=self,task===self.socket else{return}
                self.pending -= 1
                if error != nil {self.failure("Connection interrupted.",key)}
            }
        }
    }
    func begin(_ key:String) {
        guard token==key,microphone==nil,socket != nil else{return}
        #if COMPOSER_TEST
        feedFixture(self,key)
        #else
        let mic=Mic();microphone=mic
        do {
            try mic.start { [weak self,weak mic] bytes,peak in
                DispatchQueue.main.async {
                    guard let self=self,let mic=mic,self.token==key,self.microphone===mic else{return}
                    self.send(.data(bytes));self.tick += 1
                    if self.tick%4==0 {self.emit("level",min(1,peak*4),key)}
                }
            }
        }catch{failure("No microphone input is available.",key)}
        #endif
    }
    func pause(){microphone?.stop();microphone=nil}
    func stop(){token="";pause();socket?.cancel(with:.normalClosure,reason:nil);socket=nil;pending=0}
}
