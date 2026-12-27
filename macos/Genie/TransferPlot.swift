import SwiftUI

// Samples come from existing worker replies. No timer, content, contact IDs
// or persisted telemetry. Keep the first point for a session-wide average.
struct TransferTrace {
    struct Point {
        let time: TimeInterval
        let count: Int
    }
    private(set) var points:[Point]=[]
    private(set) var finished=false

    mutating func observe(previous:Reply, current:Reply, pairedAt:TimeInterval?=nil, at now:TimeInterval=ProcessInfo.processInfo.systemUptime) {
        guard current.hasPhone, current.snapshotGrant != nil, current.resetPending != true,
              current.archiveError != true else {self=Self();return}
        if previous.snapshotGrant != current.snapshotGrant ||
            (previous.archiveEpoch != nil && previous.archiveEpoch != current.archiveEpoch) {
            self=Self()
        }
        guard let count=current.archiveMessages, count>=0 else {return}
        let done=current.archiveComplete==true
        if points.isEmpty,let start=pairedAt,start<now,count>0 {
            points=[Point(time:start,count:0)]
        }
        if done && (points.isEmpty || finished) {return}
        if finished || count < (points.last?.count ?? 0) {self=Self()}
        if let last=points.last {
            guard now>last.time else {return}
            // Keep both ends of a pause so that a reconnect doesn't look
            // like a steady stream of arrivals while offline.
            if points.count>=2 && last.count==count && points[points.count-2].count==count {
                points.removeLast()
            }
        }
        if points.count>=96 {
            points=points.enumerated().compactMap { $0.offset.isMultiple(of:2) || $0.offset==95 ? $0.element:nil }
        }
        points.append(Point(time:now,count:count))
        finished=done
    }
    var span:TimeInterval {(points.last?.time ?? 0)-(points.first?.time ?? 0)}
    var added:Int {(points.last?.count ?? 0)-(points.first?.count ?? 0)}
}

struct TransferPlot:View {
    let trace:TransferTrace
    let hebrew:Bool
    var body:some View {
        if let first=trace.points.first,trace.span>0,trace.added>0 {
            let duration=String(format:"%.1f",trace.span)
            let rate=(Double(trace.added)/trace.span).formatted(.number.precision(.fractionLength(0...1)))
            let count=trace.added.formatted()
            VStack(alignment:.leading,spacing:7) {
                HStack {
                    Text(hebrew ? "קצב שמירה במק":"Saved on this Mac").fontWeight(.medium)
                    Spacer()
                    Text(hebrew ? "ממוצע של \(rate) בשנייה":"Avg. \(rate) texts/s")
                        .foregroundStyle(.mint).monospacedDigit()
                }.font(.callout)
                Canvas {context,size in
                    let w=max(0,size.width-8),h=max(0,size.height-8)
                    var line=Path()
                    for (index,item) in trace.points.enumerated() {
                        let x=4+w*(item.time-first.time)/trace.span
                        let y=4+h*(1-Double(item.count-first.count)/Double(trace.added))
                        if index==0 {line.move(to:CGPoint(x:x,y:y))}
                        else {line.addLine(to:CGPoint(x:x,y:y))}
                    }
                    var area=line
                    area.addLine(to:CGPoint(x:4+w,y:4+h))
                    area.closeSubpath()
                    context.fill(area,with:.linearGradient(Gradient(colors:[.mint.opacity(0.26),.mint.opacity(0.02)]),startPoint:.zero,endPoint:CGPoint(x:0,y:4+h)))
                    context.stroke(line,with:.color(.mint),lineWidth:2)
                    context.fill(Path(ellipseIn:CGRect(x:w,y:0,width:8,height:8)),with:.color(.mint))
                }.environment(\.layoutDirection,.leftToRight).frame(height:48).accessibilityHidden(true)
                Text(hebrew ? "נוספו \(count) הודעות ב־\(duration) שניות מתחילת המדידה, כולל הפסקות." :
                    "\(count) texts added in \(duration) s since the first sample, including pauses.")
                    .font(.caption).foregroundStyle(.secondary).fixedSize(horizontal:false,vertical:true)
            }.padding(12).background(.black.opacity(0.14),in:RoundedRectangle(cornerRadius:12))
                .accessibilityElement(children:.combine)
        }
    }
}
