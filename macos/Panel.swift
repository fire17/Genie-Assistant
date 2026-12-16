import AppKit
import WebKit

final class FloatingPanel:NSPanel {
    override var canBecomeKey:Bool{true}
    override var canBecomeMain:Bool{false}
    override func performKeyEquivalent(with event:NSEvent)->Bool{
        if event.modifierFlags.intersection(.deviceIndependentFlagsMask)==[.command],
           let key=event.charactersIgnoringModifiers,
           let action=["a":"selectAll:","x":"cut:","c":"copy:","v":"paste:","z":"undo:"][key],
           NSApp.sendAction(Selector(action),to:nil,from:self){return true}
        return super.performKeyEquivalent(with:event)
    }
    init(_ frame:NSRect){
        super.init(contentRect:frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
        level = .floating;isOpaque=false;backgroundColor = .clear;hasShadow=true
        collectionBehavior=[.canJoinAllSpaces,.fullScreenAuxiliary,.ignoresCycle]
        hidesOnDeactivate=false;isReleasedWhenClosed=false;title="Genie Composer"
        isMovableByWindowBackground=false;becomesKeyOnlyIfNeeded=false
    }
}

// Native, static when folded. No hidden recorder, web animation or polling.
final class Pill:NSView {
    var open:((Bool)->Void)?
    var menuAction:(()->Void)?
    private var anchor:NSPoint?
    private var start:NSPoint?
    private var dragged=false
    override var acceptsFirstResponder:Bool{false}
    override func acceptsFirstMouse(for event:NSEvent?)->Bool{true}
    override func draw(_ dirtyRect:NSRect) {
        let shell=NSBezierPath(roundedRect:bounds.insetBy(dx:1,dy:1),xRadius:21,yRadius:21)
        let colors=[NSColor(srgbRed:0.47,green:1,blue:0.91,alpha:1),NSColor(srgbRed:0.67,green:0.8,blue:1,alpha:1),NSColor(srgbRed:0.92,green:0.74,blue:1,alpha:1),NSColor(srgbRed:1,green:0.83,blue:0.68,alpha:1)]
        let gradient=NSGradient(colors:colors)!
        NSGradient(colors:[NSColor(srgbRed:0.09,green:0.21,blue:0.27,alpha:0.98),NSColor(srgbRed:0.10,green:0.12,blue:0.21,alpha:0.98),NSColor(srgbRed:0.18,green:0.14,blue:0.26,alpha:0.98)])?.draw(in:shell,angle:-10)
        NSColor.white.withAlphaComponent(0.22).setStroke();shell.lineWidth=0.8;shell.stroke()
        for i in 0...2 {
            let p=NSBezierPath()
            for j in 0...112 {
                let t=CGFloat(j)/112
                let y=22+sin(.pi*t)*sin(t*3.8 * .pi+CGFloat(i)*1.8)*(i==0 ? 9 : 5.7)
                let pt=NSPoint(x:16+CGFloat(j),y:y)
                if j==0 {p.move(to:pt)}else{p.line(to:pt)}
            }
            p.lineWidth=i==0 ? 2 : 1;p.lineCapStyle = .round
            NSGraphicsContext.saveGraphicsState()
            let cg=NSGraphicsContext.current!.cgContext
            cg.setAlpha(i==0 ? 1 : 0.65);cg.addPath(p.cgPath);cg.setLineWidth(p.lineWidth);cg.replacePathWithStrokedPath();cg.clip()
            gradient.draw(from:NSPoint(x:16,y:22),to:NSPoint(x:128,y:22),options:[])
            NSGraphicsContext.restoreGraphicsState()
        }
        let circle=NSBezierPath(ovalIn:NSRect(x:139,y:6,width:32,height:32))
        gradient.draw(in:circle,angle:-22)
        let c=NSColor(srgbRed:0.09,green:0.13,blue:0.23,alpha:1)
        c.setFill();c.setStroke()
        NSBezierPath(roundedRect:NSRect(x:152,y:20,width:6,height:10),xRadius:3,yRadius:3).fill()
        let m=NSBezierPath();m.appendArc(withCenter:NSPoint(x:155,y:22),radius:5.5,startAngle:180,endAngle:360)
        m.move(to:NSPoint(x:155,y:16.5));m.line(to:NSPoint(x:155,y:14));m.lineWidth=1.5;m.lineCapStyle = .round;m.stroke()
    }
    override func mouseDown(with event:NSEvent){anchor=NSEvent.mouseLocation;start=window?.frame.origin;dragged=false}
    override func mouseDragged(with event:NSEvent){
        guard let a=anchor,let pos=start else{return}
        let m=NSEvent.mouseLocation
        if abs(m.x-a.x)+abs(m.y-a.y)>3 {dragged=true}
        if dragged{window?.setFrameOrigin(NSPoint(x:pos.x+m.x-a.x,y:pos.y+m.y-a.y))}
    }
    override func mouseUp(with event:NSEvent){
        if !dragged {open?(event.locationInWindow.x>134)}
        anchor=nil
    }
    override func rightMouseDown(with event:NSEvent){menuAction?()}
}
