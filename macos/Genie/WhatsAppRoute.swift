import AppKit
import SwiftUI
import Security

// Choose one transport for one Send gesture. A down link can change the
// choice for the NEXT gesture. Never replay an in-flight or ambiguous send.
enum WhatsAppRoute:Equatable {
    case draft, phone, direct(CopyDestination)
}

extension Genie {
    func route(for row:Chat)->WhatsAppRoute {
        guard row.phoneRoom != nil, selected?.id==row.id, panel==nil,tab != .saved,
              let grant=inboxGrant,grant==device.snapshotGrant,device.hasPhone,history.epoch==device.archiveEpoch,
              !preparingLink,!restartingPair,!inboxFailure,!history.failed,!loading,
              device.resetPending != true,device.archiveError != true else{return .draft}
        guard selected?.isSelf==row.isSelf else{return .draft}
        if row.isSelf != nil {
            guard row.ownPhoneConversation,selected?.ownPhoneConversation==true,
                  localRoute(for:row)?.writable != false else{return .draft}
            return replyBox.permitted(device) ? .phone:.draft
        }
        if let target=destination(row),phase=="online" {return .direct(target)}
        // A local read-only conversation cannot be made writable by routing
        // through the phone. A stale Mac lookup also cannot pick a phone route.
        if let match=localRoute(for:row),match.writable==false || destination(row)==nil {return .draft}
        return replyBox.permitted(device) ? .phone:.draft
    }
    // Open the installed app only. No chat ID, message, clipboard access,
    // account probes or shared login data. Verify identity at time of use.
    func openWhatsAppApp() {
        guard let url=WhatsAppApp.url else {
            error=l("WhatsApp for Mac isn’t installed.","WhatsApp למק אינה מותקנת.")
            return
        }
        Task {
            let valid=await Task.detached(priority:.userInitiated) {WhatsAppApp.trusted(url)}.value
            guard valid else {
                error=l("Couldn’t verify WhatsApp for Mac.","לא ניתן לאמת את WhatsApp למק.")
                return
            }
            do {
                _=try await NSWorkspace.shared.openApplication(at:url,configuration:.init())
            } catch {
                self.error=l("Couldn’t open WhatsApp for Mac.","לא ניתן לפתוח את WhatsApp למק.")
            }
        }
    }
}

enum WhatsAppApp {
    @MainActor static var url:URL? {
        NSWorkspace.shared.urlForApplication(withBundleIdentifier:"net.whatsapp.WhatsApp")?.resolvingSymlinksInPath()
    }
    static func trusted(_ url:URL)->Bool {
        var code:SecStaticCode?
        var rule:SecRequirement?
        let requirement="anchor apple generic and identifier \"net.whatsapp.WhatsApp\" and certificate leaf[subject.OU] = \"57T9237FN3\""
        guard url.isFileURL,
              SecRequirementCreateWithString(requirement as CFString,[],&rule)==errSecSuccess,let rule,
              SecStaticCodeCreateWithPath(url as CFURL,[],&code)==errSecSuccess,let code else{return false}
        return SecStaticCodeCheckValidity(code,[.noNetworkAccess],rule)==errSecSuccess
    }
}

struct WhatsAppRouteOptions:View {
    @ObservedObject var g:Genie
    @State private var offering=false
    private func canAsk(_ row:Chat)->Bool {
        g.device.hasPhone && g.device.mainPhone?.kind=="android" && g.device.mainPhone?.browser != true &&
        row.phoneRoom != nil && g.route(for:row) == .draft && g.device.online==true &&
        g.device.archiveComplete==true && g.device.relayReady != true &&
        g.device.resetPending != true && g.device.archiveError != true &&
        !g.inboxFailure && !g.history.failed && !g.preparingLink && !g.restartingPair &&
        !g.loading && g.localRoute(for:row)==nil
    }
    var body:some View {
        if let row=g.selected, canAsk(row),
           let grant=g.inboxGrant, grant==g.device.snapshotGrant,
           let epoch=g.history.epoch, epoch==g.device.archiveEpoch {
            if let state=g.device.replySetup {
                Text(state=="phone" ? g.l("Check phone for approval","בדקו את האישור בטלפון") :
                     g.l("Open Genie on Android","פתחו את ג׳יני באנדרואיד"))
                    .font(.callout).foregroundStyle(.secondary)
            } else {
                Button(g.l("Enable replies","הפעלת שליחה")) {
                    guard !offering, g.selected?.id==row.id, canAsk(row), g.device.replySetup==nil,
                          grant==g.inboxGrant, grant==g.device.snapshotGrant,
                          epoch==g.history.epoch, epoch==g.device.archiveEpoch else{return}
                    offering=true
                    Task {
                        defer { offering=false }
                        let result=await g.phone.ask(Command("phone.requestReplies",phase:epoch,id:grant))
                        if result.error != nil && g.device.snapshotGrant==grant && g.device.archiveEpoch==epoch {
                            g.error=g.l("Open Genie on Android and try again.","פתחו את ג׳יני באנדרואיד ונסו שוב.")
                        }
                    }
                }
                .buttonStyle(.bordered).controlSize(.small)
                .disabled(offering || g.replyBox.busy || g.sending)
                .help(g.l("Ask your unlocked Android phone to allow replies through its WhatsApp connection.","בקשת אישור מהטלפון לשלוח דרך חיבור ה־WhatsApp הקיים."))
                .accessibilityIdentifier("genie.whatsapp.requestReplies")
            }
        }
        Menu {
            if WhatsAppApp.url != nil {
                Button(g.l("Open WhatsApp for Mac","פתיחת WhatsApp למק")) {g.openWhatsAppApp()}
                Divider()
            }
            Button(g.l("My connections","החיבורים שלי")){g.panel = .devices}
            if !g.linked {
                Section(g.l("Independent connection · Uses a device slot","חיבור עצמאי · תופס מקום במכשירים המקושרים")) {
                    Button(g.l("Link by phone number","קישור באמצעות מספר טלפון")) {
                        guard !g.linked else{return}
                        g.panel = .scanWA
                        g.selectPhoneNumber()
                    }
                    Button(g.l("Link by QR code","קישור באמצעות קוד QR")){g.linkWhatsApp()}
                }
            }
        } label:{Image(systemName:"ellipsis.circle").font(.title3)}
            .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
            .disabled(g.preparingLink || g.restartingPair || g.replyBox.busy || g.sending)
            .accessibilityLabel(g.l("WhatsApp connection options","אפשרויות חיבור WhatsApp"))
            .help(g.l("WhatsApp connection options","אפשרויות חיבור WhatsApp"))
    }
}
