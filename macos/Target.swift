import Cocoa
import ApplicationServices
import Carbon

// Do not observe the keyboard or fetch the surrounding document. Keep a
// short-lived reference to the field and its selection range, never its value.
private func attribute(_ element:AXUIElement,_ name:String)->CFTypeRef? {
    var out:CFTypeRef?
    return AXUIElementCopyAttributeValue(element,name as CFString,&out) == .success ? out : nil
}
private func focused(_ pid:pid_t)->AXUIElement? {
    let app=AXUIElementCreateApplication(pid)
    AXUIElementSetMessagingTimeout(app,0.32)
    guard let value=attribute(app,kAXFocusedUIElementAttribute),CFGetTypeID(value)==AXUIElementGetTypeID() else{return nil}
    let field=value as! AXUIElement
    AXUIElementSetMessagingTimeout(field,0.32)
    return field
}
private func selectionRange(_ field:AXUIElement)->CFRange? {
    guard let ref=attribute(field,kAXSelectedTextRangeAttribute),CFGetTypeID(ref)==AXValueGetTypeID() else{return nil}
    var range=CFRange()
    return AXValueGetValue(ref as! AXValue,.cfRange,&range) ? range : nil
}
enum TargetError:String,Error {
    case permission="Choose Preferences → Allow insertion, then enable Genie Composer in Accessibility. Copy works without permission."
    case changed="The field or selection changed. Fold Composer, focus the field and reopen, or use Copy."
    case unsupported="This field doesn’t support direct insertion. Copy the draft and paste it yourself."
    case secure="Composer won’t read or insert into a protected field."
}
struct Destination {
    let pid:pid_t
    let name:String
    private let field:AXUIElement?
    private let range:CFRange?
    init(_ app:NSRunningApplication?) {
        pid=app?.processIdentifier ?? 0;name=app?.localizedName ?? "Selection"
        field = pid>0 && pid != getpid() && AXIsProcessTrusted() ? focused(pid) : nil
        range=field.flatMap(selectionRange)
    }
    private func verified() throws -> AXUIElement {
        guard AXIsProcessTrusted() else{throw TargetError.permission}
        guard let original=field else{throw TargetError.unsupported}
        guard NSWorkspace.shared.frontmostApplication?.processIdentifier==pid,
              let current=focused(pid),CFEqual(original,current) else{throw TargetError.changed}
        let sub=attribute(current,kAXSubroleAttribute) as? String
        if sub==kAXSecureTextFieldSubrole || IsSecureEventInputEnabled(){throw TargetError.secure}
        guard let old=range,let now=selectionRange(current) else{throw TargetError.unsupported}
        guard old.location==now.location,old.length==now.length else{throw TargetError.changed}
        return current
    }
    func selected() throws ->String {
        let target=try verified()
        guard let size=range?.length,size>0 else{return ""}
        guard size<=6000,let text=attribute(target,kAXSelectedTextAttribute) as? String,
              text.utf16.count<=6000 else{throw TargetError.unsupported}
        return text
    }
    func insert(_ value:String) throws {
        let target=try verified()
        guard !value.isEmpty,value.utf16.count<=6000 else{throw TargetError.unsupported}
        var canWrite:DarwinBoolean=false
        guard AXUIElementIsAttributeSettable(target,kAXSelectedTextAttribute as CFString,&canWrite) == .success,canWrite.boolValue,
              AXUIElementSetAttributeValue(target,kAXSelectedTextAttribute as CFString,value as CFString) == .success else {
            throw TargetError.unsupported
        }
    }
}
