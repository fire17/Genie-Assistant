package io.akeyo.genie.qa

import computer.iroh.Connection
import computer.iroh.RecvStream
import java.nio.ByteBuffer
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel

/** Only a foreground lease can open another stream on the authenticated owner
 * connection. Heartbeats, diagnostics and development use separate flow control. */
internal object DeviceDevStream {
    private val operations=setOf("inspect","frame","audio","audio.voice","audio.mic","audio.media","jerry.open","jerry.close",
        "releases.open","releases.close","menu.open","menu.close","list.up","list.down","list.top","list.bottom","filter.all","filter.unread","filter.favorites","filter.groups",
        "stop","page.status","page.restore")
    private val lab=Regex("emoji[.][0-9a-f]{16}[.][0-9a-f]{4,5}")
    private val upload=Regex("page[.]begin ([1-9][0-9]{0,9}) ([1-9][0-9]{0,7}) ([0-9a-f]{64})")
    private val talk=Regex("talk[.]begin ([0-9a-f]{16}) ([1-9][0-9]{3,5}) ([0-9a-f]{64})")
    private val play=Regex("talk[.]play[.][0-9a-f]{16}")
    private var active: Channel<Unit>?=null

    /** Signal only. Never block a UI callback or queue actions across leases. */
    @JvmStatic @Synchronized fun changed(){ active?.trySend(Unit) }

    suspend fun listen(connection: Connection)=supervisorScope {
        val wake=Channel<Unit>(Channel.CONFLATED)
        synchronized(this@DeviceDevStream) {
            active?.close()
            active=wake
            wake.trySend(Unit)
        }
        var job: Job?=null
        var last=0L
        try {
            for(edge in wake){
                val lease=DeviceDev.lease()
                if(lease==last)continue
                job?.cancelAndJoin()
                last=lease
                if(lease==0L || DeviceDev.lease()!=lease)continue
                job=launch(Dispatchers.IO){
                    try { session(connection,lease) }
                    catch(_:Exception){ currentCoroutineContext().ensureActive() }
                    finally { runCatching { DeviceDev.connected(lease,false) } }
                }
            }
        } finally {
            synchronized(this@DeviceDevStream) {
                if(active===wake)active=null
            }
            wake.cancel()
            job?.cancel()
        }
    }

    private suspend fun session(connection:Connection, lease:Long){
        withTimeout(3500){connection.openBi()}.use { wire ->
            wire.send().use { send ->
                wire.recv().use { recv ->
                    suspend fun write(value:String){
                        val b=value.encodeToByteArray()
                        require(b.size in 1..196608)
                        withTimeout(4000){
                            send.writeAll(ByteBuffer.allocate(4+b.size).putInt(b.size).put(b).array())
                        }
                    }
                    suspend fun read():String {
                        val n=ByteBuffer.wrap(recv.readExact(4u)).int
                        require(n in 1..1340)
                        return withTimeout(3000){recv.readExact(n.toUInt()).decodeToString(throwOnInvalidSequence=true)}
                    }
                    require(DeviceDev.lease()==lease)
                    write("genie/device-dev/1")
                    require(withTimeout(4000){read()}=="ready" && DeviceDev.lease()==lease)
                    DeviceDev.connected(lease,true)
                    var seq=0L
                    while(DeviceDev.lease()==lease){
                        val request=read()
                        val prefix="${++seq} "
                        require(request.startsWith(prefix) && DeviceDev.lease()==lease)
                        val op=request.substring(prefix.length)
                        val result=if(op.startsWith("page.begin ")){
                            val fields=upload.matchEntire(op)?.groupValues ?: throw IllegalArgumentException()
                            receive(recv,lease,fields){write(prefix+"ready")}
                        }else if(op.startsWith("talk.begin ")){
                            val fields=talk.matchEntire(op)?.groupValues ?: throw IllegalArgumentException()
                            receiveTalk(recv,lease,fields){write(prefix+"ready")}
                        }else{
                            require(op in operations || op=="talk.stop" || play.matches(op) ||
                                op=="magic.poll" || op.startsWith("magic.ack.") || op.startsWith("magic.tune.") ||
                                op=="lab.poll" || op=="handoff.poll" || op=="handoff.extended" || op=="caption.poll" || op=="caption.live" ||
                                op.startsWith("caption.live.ack.") || op.startsWith("caption.ack.") ||
                                op.startsWith("respond.") || op.startsWith("readout.") || lab.matches(op) || op.startsWith("bulletin."))
                            if(op=="page.status" || op=="page.restore")DeviceDevPage.command(lease,op)
                            else DeviceDev.handle(lease,op)
                        }
                        if(op=="stop"){
                            require(DeviceDev.lease()!=lease)
                            // A stop can race the lease cancellation. Never return data after revocation.
                            withContext(NonCancellable){
                                withTimeoutOrNull(900){
                                    write(prefix+"{\"ok\":true}")
                                    send.finish()
                                }
                            }
                            return
                        }
                        require(result.length<=184320 && DeviceDev.lease()==lease)
                        write(prefix+result)
                    }
                }
            }
        }
    }

    private suspend fun receive(recv:RecvStream,lease:Long,fields:List<String>,ready:suspend ()->Unit):String {
        val version=fields[1].toInt()
        val size=fields[2].toInt()
        require(size in 1..16777216)
        val transfer=DeviceDevPage.begin(lease,version,size,fields[3]) ?: return "{\"error\":\"denied\"}"
        return transfer.use {
            ready()
            body(recv,lease,size,45000,transfer::write)
            transfer.finish()
        }
    }

    private suspend fun receiveTalk(recv:RecvStream,lease:Long,fields:List<String>,ready:suspend ()->Unit):String {
        val size=fields[2].toInt()
        val transfer=DevLabTalk.begin(lease,fields[1],size,fields[3]) ?: return "{\"error\":\"denied\"}"
        return transfer.use {
            ready()
            body(recv,lease,size,12000,transfer::write)
            if(transfer.finish())"{\"ok\":true}" else "{\"error\":\"invalid\"}"
        }
    }

    private suspend fun body(recv:RecvStream,lease:Long,size:Int,timeout:Long,write:(ByteArray)->Unit) {
        withTimeout(timeout){
            var remaining=size
            while(remaining>0){
                val next=minOf(131072,remaining)
                val block=withTimeout(6000){recv.readExact(next.toUInt())}
                require(DeviceDev.lease()==lease)
                write(block)
                remaining-=next
            }
        }
        require(DeviceDev.lease()==lease)
    }
}
