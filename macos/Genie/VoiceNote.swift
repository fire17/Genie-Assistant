import Foundation

// WhatsApp voice notes carry Opus in Ogg. Core Audio reads the same packets
// from CAF. Remux in memory, retaining packet boundaries and encoder delay.
enum VoiceNote {
    static func caf(_ data:Data)->Data? {
        guard data.count>=47,data.count<=16<<20 else{return nil}
        let b=[UInt8](data)
        func le(_ i:Int,_ n:Int)->UInt64 {
            (0..<n).reduce(UInt64(0)){$0 | (UInt64(b[i+$1]) << (8*$1))}
        }
        var i=0,page=0,packet=[UInt8](),channels=0,skip=0,ordinal=0,frames=0
        var end:UInt64=0,serial:UInt64=0,body=Data(),sizes=Data()
        while i<b.count {
            guard i+27<=b.count,b[i..<i+5].elementsEqual([79,103,103,83,0]),
                  le(i+18,4)==UInt64(page),b[i+5]&1==(packet.isEmpty ? 0:1) else{return nil}
            if page==0 {serial=le(i+14,4)}
            guard le(i+14,4)==serial else{return nil}
            let flags=b[i+5],count=Int(b[i+26]),lacing=i+27
            end=le(i+6,8)
            i=lacing+count
            guard i<=b.count else{return nil}
            for n in b[lacing..<i] {
                let size=Int(n)
                guard i+size<=b.count, packet.count+size<=65536 else{return nil}
                packet.append(contentsOf:b[i..<i+size]);i+=size
                if size==255 {continue}
                if ordinal==0 {
                    guard packet.count==19,packet.starts(with:"OpusHead".utf8),
                          packet[8]==1,(1...2).contains(packet[9]),packet[18]==0 else{return nil}
                    channels=Int(packet[9]);skip=Int(packet[10])+256*Int(packet[11])
                } else if ordinal==1 {
                    guard packet.starts(with:"OpusTags".utf8) else{return nil}
                } else {
                    guard let head=packet.first,packet.count<=8191,ordinal<180002 else{return nil}
                    let cfg=Int(head>>3)
                    let duration=cfg>=16 ? 120<<(cfg&3) : cfg>=12 ? 480<<(cfg&1) : [480,960,1920,2880][cfg&3]
                    let packets:Int
                    switch head&3 {
                    case 0:packets=1
                    case 3:guard packet.count>=2 else{return nil};packets=Int(packet[1]&63)
                    default:packets=2
                    }
                    let step=duration*packets
                    guard step>0,step<=5760,frames==0 || frames==step else{return nil}
                    frames=step
                    if packet.count>=128 {sizes.append(UInt8(packet.count>>7)|0x80)}
                    sizes.append(UInt8(packet.count&127));body.append(contentsOf:packet)
                }
                ordinal+=1
                packet.removeAll(keepingCapacity:true)
            }
            if flags&4 != 0 && i != b.count {return nil}
            guard i<b.count || flags&4 != 0 else{return nil}
            page+=1
        }
        let total=frames*(ordinal-2)
        guard ordinal>2,packet.isEmpty,total>skip,end>skip,end<=UInt64(total),total-Int(end)<frames else{return nil}
        var out=Data([99,97,102,102,0,1,0,0])
        func write<T:FixedWidthInteger>(_ value:T){withUnsafeBytes(of:value.bigEndian){out.append(contentsOf:$0)}}
        func chunk(_ name:String,_ size:Int){out.append(contentsOf:name.utf8);write(UInt64(size))}
        chunk("desc",32);write(Double(48000).bitPattern);out.append(contentsOf:"opus".utf8)
        for v in [0,0,frames,channels,0]{write(UInt32(v))}
        chunk("pakt",24+sizes.count);write(UInt64(ordinal-2));write(end-UInt64(skip))
        write(UInt32(skip));write(UInt32(total-Int(end)));out.append(sizes)
        chunk("data",4+body.count);write(UInt32(0));out.append(body)
        return out
    }
}
