import Cocoa
import WebKit
import Carbon

final class Composer: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandlerWithReply {
    let folded=NSSize(width:178,height:44),expanded=NSSize(width:456,height:346)
    let panel=FloatingPanel(.init(x:0,y:0,width:178,height:44))
    let pill=Pill(),voice=Voice()
    let file=Bundle.main.url(forResource:"index",withExtension:"html")!
    var target=Destination(nil)
    var status:NSStatusItem!
    var hotkey:EventHotKeyRef?
    var open=false,ready=false,pendingListen=false
    var web:WKWebView?
    var lastMouse:NSEvent?
    func applicationDidFinishLaunching(_ notification:Notification){
        NSApp.setActivationPolicy(.accessory)
        let screen=NSScreen.main!.visibleFrame
        let pos=NSPointFromString(UserDefaults.standard.string(forKey:"location") ?? "")
        let start=pos == .zero ? NSPoint(x:screen.midX-folded.width/2,y:screen.minY+30) : pos
        pill.open={ [weak self] listen in self?.show(listen) }
        pill.menuAction={ [weak self] in self?.status.button?.performClick(nil) }
        pill.toolTip="Open Genie Composer  ·  Mic to dictate  ·  Drag to move  ·  Right-click for menu"
        pill.setAccessibilityElement(true);pill.setAccessibilityLabel("Open Genie Composer");pill.setAccessibilityRole(.button)
        panel.contentView=pill;place(start,folded);panel.orderFrontRegardless()
        status=NSStatusBar.system.statusItem(withLength:NSStatusItem.squareLength)
        status.button?.image=NSImage(systemSymbolName:"waveform",accessibilityDescription:"Genie Composer")
        status.button?.toolTip="Genie Composer"
        let menu=NSMenu()
        func item(_ title:String,_ selector:Selector,_ key:String=""){
            let x=menu.addItem(withTitle:title,action:selector,keyEquivalent:key);x.target=self
        }
        item("Open Composer",#selector(edit))
        let key=EventHotKeyID(signature:0x47434D50,id:1)
        var kind=EventTypeSpec(eventClass:OSType(kEventClassKeyboard),eventKind:UInt32(kEventHotKeyPressed))
        InstallEventHandler(GetApplicationEventTarget(),{_,_,context in
            guard let context=context else{return noErr}
            Unmanaged<Composer>.fromOpaque(context).takeUnretainedValue().listen()
            return noErr
        },1,&kind,Unmanaged.passUnretained(self).toOpaque(),nil)
        let success=RegisterEventHotKey(UInt32(kVK_Space),UInt32(optionKey|shiftKey),key,GetApplicationEventTarget(),0,&hotkey)==noErr
        item(success ? "Start / stop listening    ⇧⌥Space" : "Start / stop listening (shortcut busy)",#selector(listen))
        item("Use current text field",#selector(rebind));item("Fold",#selector(fold));item("Hide / show widget",#selector(toggle))
        menu.addItem(.separator());item("Allow insertion…",#selector(access))
        item("Compose Replay",#selector(history));menu.addItem(.separator());item("Quit Genie Composer",#selector(quit),"q")
        status.menu=menu
        voice.emit={ [weak self] type,value,token in self?.emit(type,value,token) }
        let center=NSWorkspace.shared.notificationCenter
        for name in [NSWorkspace.willSleepNotification,NSWorkspace.sessionDidResignActiveNotification,NSWorkspace.screensDidSleepNotification] {
            center.addObserver(self,selector:#selector(fold),name:name,object:nil)
        }
        NSEvent.addLocalMonitorForEvents(matching:.leftMouseDown){[weak self] event in
            self?.lastMouse=event;return event
        }
        #if COMPOSER_TEST
        smoke(self)
        #endif
    }
    func applicationShouldHandleReopen(_ sender:NSApplication,hasVisibleWindows flag:Bool)->Bool{edit();return true}
    func place(_ origin:NSPoint,_ size:NSSize){
        let frame=NSScreen.screens.first{$0.frame.contains(origin)}?.visibleFrame ?? NSScreen.main!.visibleFrame
        let target=NSRect(x:min(max(origin.x,frame.minX),frame.maxX-size.width),y:min(max(origin.y,frame.minY),frame.maxY-size.height),width:size.width,height:size.height)
        panel.setFrame(target,display:true)
    }
    var foldOrigin:NSPoint{
        NSPoint(x:panel.frame.midX-folded.width/2,y:panel.frame.minY)
    }
    func applicationWillTerminate(_ notification:Notification){
        UserDefaults.standard.set(NSStringFromPoint(foldOrigin),forKey:"location")
        voice.stop()
        if let hotkey=hotkey {UnregisterEventHotKey(hotkey)}
    }
    @objc func quit(){NSApp.terminate(nil)}
    @objc func toggle(){
        if panel.isVisible {fold();panel.orderOut(nil)}
        else {place(panel.frame.origin,folded);panel.orderFrontRegardless()}
    }
    @objc func access(){
        let key=kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String
        if AXIsProcessTrustedWithOptions([key:true] as CFDictionary){emit("notice","Insertion enabled. Refocus the field and reopen Composer.")}
    }
    @objc func history(){replay("")}
    func replay(_ id:String){
        let suffix=UUID(uuidString:id)==nil ? "" : "#"+id
        NSWorkspace.shared.open(URL(string:service.absoluteString+"/compose"+suffix)!)
    }
    @objc func rebind(){
        guard open else {edit();return}
        #if !COMPOSER_TEST
        target=Destination(NSWorkspace.shared.frontmostApplication)
        emit("target",target.name)
        #endif
        panel.makeKeyAndOrderFront(nil)
    }
    @objc func edit(){show(false)}
    @objc func listen(){
        if open && !panel.isKeyWindow && voice.token.isEmpty {rebind()}
        show(true)
    }
    @objc func fold(){
        voice.stop();pendingListen=false
        if !open{return}
        emit("sleep","")
        let pos=foldOrigin;open=false;target=Destination(nil)
        panel.resignKey();panel.contentView=pill;place(pos,folded)
        UserDefaults.standard.set(NSStringFromPoint(panel.frame.origin),forKey:"location")
        // Release WebKit when there is no document to keep alive.
        web?.evaluateJavaScript("!draft.value && !active.compose && !call && !readJob"){[weak self] empty,_ in
            if let self=self,!self.open,empty as? Bool==true{self.web=nil;self.ready=false}
        }
    }
    func show(_ start:Bool){
        if !open {
            #if COMPOSER_TEST
            target=Destination(nil)
            #else
            target=Destination(NSWorkspace.shared.frontmostApplication)
            #endif
            open=true;pendingListen=start
            let origin=NSPoint(x:panel.frame.midX-expanded.width/2,y:panel.frame.minY)
            if web==nil{load()}
            panel.contentView=web;place(origin,expanded)
            panel.makeKeyAndOrderFront(nil);panel.makeFirstResponder(web)
            if ready{present()}
        } else {
            panel.makeKeyAndOrderFront(nil)
            if start {if ready{emit("toggle","")}else{pendingListen.toggle()}}
        }
    }
    func load(){
        let config=WKWebViewConfiguration()
        config.userContentController.addScriptMessageHandler(self,contentWorld:.page,name:"composer")
        config.mediaTypesRequiringUserActionForPlayback=[]
        let w=WKWebView(frame:.init(origin:.zero,size:expanded),configuration:config)
        w.navigationDelegate=self;w.uiDelegate=self;w.underPageBackgroundColor = .clear
        w.wantsLayer=true;w.layer?.cornerRadius=22;w.layer?.masksToBounds=true
        web=w;w.loadFileURL(file,allowingReadAccessTo:file)
    }
    func present(){
        emit("target",target.name)
        if pendingListen{pendingListen=false;emit("toggle","")}else{web?.evaluateJavaScript("draft.focus()")}
    }
    func webView(_ webView:WKWebView,decidePolicyFor action:WKNavigationAction,decisionHandler:@escaping(WKNavigationActionPolicy)->Void){
        decisionHandler(action.targetFrame?.isMainFrame==true && action.request.url?.standardizedFileURL==file.standardizedFileURL ? .allow : .cancel)
    }
    func webView(_ webView:WKWebView,didFinish navigation:WKNavigation!){
        guard webView===web else{return}
        ready=true;if open{present()}
    }
    func webViewWebContentProcessDidTerminate(_ webView:WKWebView){
        voice.stop();ready=false;web=nil;fold()
    }
    func webView(_ webView:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping(Bool)->Void){
        let alert=NSAlert();alert.messageText=message;alert.addButton(withTitle:"Replace");alert.addButton(withTitle:"Cancel")
        alert.beginSheetModal(for:panel){completionHandler($0 == .alertFirstButtonReturn)}
    }
    func emit(_ type:String,_ value:Any,_ token:String=""){
        guard ready else{return}
        web?.callAsyncJavaScript("window.fromHost(kind,value,key)",arguments:["kind":type,"value":value,"key":token],in:nil,in:.page,completionHandler:nil)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage,replyHandler:@escaping (Any?,String?)->Void) {
        guard message.webView===web,message.frameInfo.isMainFrame,web?.url?.standardizedFileURL==file.standardizedFileURL,
              let body=message.body as? [String:Any],let type=body["type"] as? String,let arg=body["value"] as? String,
              open || type=="trace" || type=="stop" else{replyHandler(nil,"Inactive Composer");return}
        do {
            switch type {
            case "drag":
                if let click=lastMouse,click.window===panel,ProcessInfo.processInfo.systemUptime-click.timestamp<0.8 {panel.performDrag(with:click)}
            case "fold":replyHandler(true,nil);fold();return
            case "selection":replyHandler(try target.selected(),nil);return
            case "insert":try target.insert(arg)
            case "copy":NSPasteboard.general.clearContents();NSPasteboard.general.setString(arg,forType:.string)
            case "access":access()
            case "history":replay(arg)
            case "trace":saveTrace(arg){replyHandler($0,nil)};return
            case "listen":guard UUID(uuidString:arg) != nil else{throw TargetError.unsupported};voice.open(arg)
            case "begin":voice.begin(arg)
            case "pause":if voice.token==arg{voice.pause()}
            case "stop":if voice.token==arg{voice.stop()}
            case "send":
                guard let event=try JSONSerialization.jsonObject(with:Data(arg.utf8)) as? [String:Any],
                      event["key"] as? String==voice.token,
                      let name=event["type"] as? String,["screen","edit","finish_writing","read_draft","cancel_read"].contains(name)
                else{replyHandler(nil,"Invalid session");return}
                voice.send(.string(arg))
            default:replyHandler(nil,"Unknown control");return
            }
            replyHandler(true,nil)
        }catch let error as TargetError {replyHandler(nil,error.rawValue)}
        catch{replyHandler(nil,"Could not apply that change.")}
    }
}
let app=NSApplication.shared,delegate=Composer()
app.delegate=delegate
app.run()
