#if COMPOSER_TEST
import AppKit
import WebKit
// Only a special build can run this. It never opens the mic or targets a real
// app. Supply a synthetic mono 24k PCM16 WAV and an isolated local server.
func feedFixture(_ session:Voice,_ key:String){
    guard let path=ProcessInfo.processInfo.environment["COMPOSER_FIXTURE"],
          let wav=try? Data(contentsOf:URL(fileURLWithPath:path)),wav.count>44 else{exit(4)}
    func next(_ i:Int) {
        if session.token != key || i>=wav.count{return}
        session.send(.data(wav.subdata(in:i..<min(wav.count,i+960))))
        session.emit("level",0.3,key)
        DispatchQueue.main.asyncAfter(deadline:.now()+0.02){next(i+960)}
    }
    next(44)
}
func smoke(_ app:Composer){
    let root=URL(fileURLWithPath:FileManager.default.currentDirectoryPath)
    func png(_ img:NSImage?,_ name:String){
        if let bytes=img?.tiffRepresentation,let rep=NSBitmapImageRep(data:bytes) {
            try? rep.representation(using:.png,properties:[:])?.write(to:root.appendingPathComponent(name))
        }
    }
    if let bitmap=app.pill.bitmapImageRepForCachingDisplay(in:app.pill.bounds){
        app.pill.cacheDisplay(in:app.pill.bounds,to:bitmap)
        try? bitmap.representation(using:.png,properties:[:])?.write(to:root.appendingPathComponent("folded.png"))
    }
    let live=ProcessInfo.processInfo.environment["COMPOSER_FIXTURE"] != nil
    DispatchQueue.main.asyncAfter(deadline:.now()+0.4){ app.edit() }
    func eval(_ code:String,_ block:@escaping(Any?)->Void){
        app.web?.evaluateJavaScript(code){v,e in if let e=e{print(e);exit(2)};block(v)}
    }
    func watch(_ tick:Int){
        if tick>85{print("Timed out");exit(3)}
        let next={DispatchQueue.main.asyncAfter(deadline:.now()+0.32){watch(tick+1)}}
        if !app.ready{next();return}
        if tick==0 || !started {
            started=true
            eval("draft.value='Meet me on Monday.'; draft.dispatchEvent(new Event('input'));by('language').value='en';by('language').onchange(); by('state').textContent"){v in
                print(v ?? "no state")
                if live{app.listen()}else{eval("by('insert').click()"){_ in}}
                next()
            };return
        }
        eval("[draft.value,by('state').textContent,by('notice').textContent,active.compose?.n||0,editor.caption]"){v in
            guard let state=v as? [Any] else {exit(5)}
            print(state)
            if live && (state[3] as? Int ?? 0)<3{next();return}
            if !live && ((state[2] as? String ?? "").isEmpty || (state[0] as? String ?? "").isEmpty){next();return}
            if live && !(state[0] as? String ?? "").contains("Friday"){exit(7)}
            app.web?.takeSnapshot(with:nil){image,error in
                png(image,"panel.png")
                if live{app.listen()}
                DispatchQueue.main.asyncAfter(deadline:.now()+2.3){app.fold();print("PASS");exit(0)}
            }
        }
    }
    var started=false
    DispatchQueue.main.asyncAfter(deadline:.now()+0.7){watch(0)}
}
#endif
