import SwiftUI
import AppKit

// A non-activating arrival indicator. No photo pixels or names appear over
// another app. Only an explicit click focuses the full viewer.
@MainActor final class PhotoPanel {
    private var panel: NSPanel?
    func dismiss() {
        panel?.orderOut(nil)
        panel?.contentView = nil
        panel = nil
    }
    func show(title:String, open:@escaping ()->Void, dismissLabel:String) {
        dismiss()
        guard let area = NSScreen.main?.visibleFrame else {return}
        let frame = NSRect(x:area.maxX - 276,y:area.maxY - 78,width:256,height:58)
        let window = NSPanel(contentRect:frame, styleMask:[.nonactivatingPanel,.borderless],backing:.buffered,defer:false)
        window.level = .floating
        window.isFloatingPanel = true
        window.hidesOnDeactivate = false
        window.collectionBehavior = [.moveToActiveSpace,.fullScreenAuxiliary,.transient]
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = true
        window.sharingType = .none
        window.contentView = NSHostingView(rootView:
            HStack(spacing:8) {
                Button(action:open) {
                    HStack(spacing:10) {
                        Mark(size:32)
                        Text(title).font(.system(size:14,weight:.semibold)).foregroundStyle(.white).lineLimit(1)
                    }.frame(maxWidth:.infinity,alignment:.leading).contentShape(Rectangle())
                }.buttonStyle(.plain)
                Button { [weak self] in self?.dismiss() } label: {
                    Image(systemName:"xmark.circle.fill").font(.system(size:18)).foregroundStyle(.white.opacity(0.65))
                }.buttonStyle(.plain).accessibilityLabel(dismissLabel)
            }.padding(.horizontal,14).frame(width:256,height:58).background(Aurora()).clipShape(Capsule()).overlay(Capsule().stroke(.white.opacity(0.18)))
        )
        panel = window
        window.orderFrontRegardless()
    }
}
