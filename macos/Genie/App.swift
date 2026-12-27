import SwiftUI

@main struct GenieForMac: App {
    @StateObject private var g = Genie()
    var body: some Scene {
        Window("Genie", id:"main") {
            DesktopView(g:g)
                .task { await g.boot() }
                .task {
                    // A locked phone link must not stall provider connections.
                    await g.poll()
                    while !Task.isCancelled {
                        do { try await Task.sleep(for:.milliseconds((g.panel == .scanWA || g.quickLink) ? 850 : NSApp.isActive ? 2500 : 12000)) } catch {return}
                        if g.pollWhatsApp { await g.poll() }
                    }
                }
                .task {
                    while !Task.isCancelled {
                        do { try await Task.sleep(for:.milliseconds(g.syncInterval(foreground:NSApp.isActive))) } catch {return}
                        await g.pollPhone()
                    }
                }
                .task {
                    await g.startTelegram()
                    while !Task.isCancelled {
                        do {try await Task.sleep(for:.milliseconds(g.panel == .telegram ? 800:NSApp.isActive ? 2500:12000))} catch {return}
                        await g.tickTelegram()
                    }
                }
                .task {
                    await g.restoreMail()
                    while !Task.isCancelled {
                        do {try await Task.sleep(for:.seconds(g.mailPhase=="waiting" || g.panel == .gmail ? 1:8))} catch{return}
                        await g.tickMail()
                    }
                }
                .task {await watchWhatsAppPath(g)}
                .onChange(of:g.panel) {_,panel in if panel != nil && g.quickLink {g.stopQuickLink()} }
                .onChange(of:g.selected?.id) {_,id in if id != nil && g.quickLink {g.stopQuickLink()} }
                .onChange(of:g.tab) {_,tab in if tab != .chats && g.quickLink {g.stopQuickLink()} }
                .task {await g.refreshCodex()}
                .task(id:g.earlierKey) {await g.loadEarlierTexts()}
                .onReceive(NSWorkspace.shared.notificationCenter.publisher(for:NSWorkspace.didWakeNotification)) { _ in
                    Task {await g.transportChanged("wake")}
                    g.resumeSavedServices();Task {await g.pollPhone()}
                }
                .task(id:g.query) {
                    do {try await Task.sleep(for:.milliseconds(180))} catch {return}
                    await g.refreshHistory()
                }
                .task(id:g.query) {
                    guard g.linked else { return }
                    do { try await Task.sleep(for:.milliseconds(230)) } catch { return }
                    await g.list()
                }
                .onReceive(NotificationCenter.default.publisher(for:NSApplication.willResignActiveNotification)) { _ in g.saveDraft() }
                .onReceive(NotificationCenter.default.publisher(for:NSApplication.willTerminateNotification)) { _ in g.saveDraft() }
        }.windowStyle(.hiddenTitleBar).defaultSize(width:1080,height:712)
        .commands {
            CommandGroup(replacing:.newItem) {
                Button(g.l("Saved on this Mac","שמורים במק")){g.proceed();g.setTab(.saved)}.keyboardShortcut("n",modifiers:.command).disabled(g.preview != nil || (g.panel != nil && g.panel != .start))
            }
        }
    }
}
