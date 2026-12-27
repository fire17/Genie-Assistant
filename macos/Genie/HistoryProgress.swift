import SwiftUI

// Saved messages are committed rows. Only the sender knows which texts
// qualify for this grant. Never extrapolate from the number of chats or pages.
struct HistoryMeter {
    let saved:Int
    let total:Int?
    let done:Bool
    let moving:Bool
    var remaining:Int? {total.map{$0-saved}}
    var fraction:Double? {
        if done {return 1}
        guard let total,total>0 else {return nil}
        return Double(saved)/Double(total)
    }
    init(_ status:Reply, now:Date=Date()) {
        saved=max(0,status.archiveMessages ?? 0)
        done=status.archiveComplete==true && status.archiveError != true
        moving=status.receivingHistory(at:now)
        if done {total=saved}
        else if let exact=status.archiveTotal,exact>=saved,status.archiveRev != nil {total=exact}
        else {total=nil}
    }
}
struct HistoryProgress:View {
    @ObservedObject var g:Genie
    var compact=false
    @Environment(\.accessibilityReduceMotion) private var reduced
    private let cyan=Color(red:0.48,green:0.91,blue:0.94)
    var body:some View {
        let status=g.device
        let meter=HistoryMeter(status)
        let error=status.archiveError==true || g.inboxFailure || g.history.failed
        let active=meter.moving && !error
        let accent:Color=error ? .orange : active || meter.done ? cyan:.secondary
        let title=error ? g.l("Check sync","בדיקת הסנכרון") : meter.done ? g.l("Texts saved","ההודעות נשמרו") :
            !active ? (status.archiveRev==nil ? g.l("Waiting for messages","בהמתנה להודעות") : g.l("Sync paused","הסנכרון מושהה")) :
            meter.remaining==0 ? g.l("Finishing sync","השלמת הסנכרון") : g.l("Syncing messages","סנכרון הודעות")
        VStack(alignment:.leading,spacing:6) {
            HStack(spacing:5) {
                Image(systemName:error ? "exclamationmark.circle":meter.done ? "checkmark.circle.fill":active ? "arrow.down.circle":"pause.circle").foregroundStyle(accent)
                Text(title).fontWeight(.medium).lineLimit(1)
                Spacer(minLength:4)
                if let fraction=meter.fraction {
                    Text(meter.done ? "100%" : String(min(99,Int(fraction*100)))+"%").foregroundStyle(accent)
                } else if meter.saved>0 {Text(meter.saved.formatted()).foregroundStyle(accent)}
            }.font(.callout)
            if let fraction=meter.fraction {
                ProgressView(value:fraction).progressViewStyle(.linear).tint(accent)
                    .animation(reduced ? nil:.easeOut(duration:0.24),value:fraction)
            } else if active && !reduced {
                ProgressView().progressViewStyle(.linear).tint(accent)
            }
            if let total=meter.total,let remaining=meter.remaining {
                HStack {
                    Text(g.l("\(meter.saved.formatted()) of \(total.formatted())","\(meter.saved.formatted()) מתוך \(total.formatted())"))
                    Spacer(minLength:4)
                    if !meter.done {Text(g.l("\(remaining.formatted()) left","נותרו \(remaining.formatted())"))}
                }.font(.caption).foregroundStyle(.secondary)
            } else if !error {
                Text(active ? g.l("Recent first · Waiting for total","אחרונות תחילה · בהמתנה לספירה") :
                       g.l("Open Genie on Android","פתחו את ג׳יני באנדרואיד"))
                    .font(.caption).foregroundStyle(.secondary)
            }
        }.monospacedDigit().accessibilityElement(children:.combine)
         .padding(compact ? 10:0)
         .background(compact ? accent.opacity(0.065):Color.clear,in:RoundedRectangle(cornerRadius:12))
    }
}
