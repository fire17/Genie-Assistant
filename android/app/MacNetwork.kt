package io.akeyo.genie.qa

import computer.iroh.Endpoint
import computer.iroh.EndpointOptions
import computer.iroh.Connection
import computer.iroh.EndpointId
import computer.iroh.EndpointAddr
import computer.iroh.presetN0
import computer.iroh.presetMinimal
import computer.iroh.RelayMode
import kotlinx.coroutines.*
import java.io.IOException
import java.util.concurrent.TimeUnit

/** Runs on the phone's serialized Mac queue. Use a different key from
 * every chat endpoint. Never retry a write whose acknowledgement was lost. */
class MacNetwork(private val target:String, secret:String, private val loopback:String? = null) {
    private val seed=secret.chunked(2).map { it.toInt(16).toByte() }.toByteArray()
    private val protocol="genie/account/1".toByteArray()
    private var endpoint:Endpoint?=null
    private var connection:Connection?=null
    private var idle:Job?=null
    private val scope=CoroutineScope(Dispatchers.IO+SupervisorJob())
    init {
        require(target.matches(Regex("[0-9a-f]{64}")) && seed.size==32)
        require(loopback==null || loopback.matches(Regex("127[.]0[.]0[.]1:[0-9]{1,5}")))
    }
    private suspend fun connect():Connection {
        val options=if(loopback==null) EndpointOptions(preset=presetN0(),secretKey=seed)
            else EndpointOptions(preset=presetMinimal(),secretKey=seed,relayMode=RelayMode.disabled(),bindAddr="127.0.0.1:0")
        val ep=endpoint?:Endpoint.bind(options).also{
            endpoint=it
            if(loopback==null) it.online()
        }
        val c=connection?:EndpointId.fromString(target).use { id ->
            EndpointAddr(id,null,listOfNotNull(loopback)).use { address->ep.connect(address,protocol) }
        }.also { connection=it }
        require(c.remoteId().use{it.toString()}==target)
        return c
    }
    private suspend fun release(){
        val c=connection
        val ep=endpoint
        connection=null
        endpoint=null
        try{ c?.close(0,byteArrayOf()) }catch(_:Exception){}finally{c?.close()}
        try{withTimeout(3000){ep?.shutdown()}}catch(_:Exception){}finally{ep?.close()}
    }
    @Synchronized fun stop(){
        idle?.cancel()
        idle=null
        runBlocking { release() }
    }
    @Synchronized @JvmOverloads @Throws(IOException::class)
    fun exchange(header:String, data:ByteArray, allowed:java.util.function.BooleanSupplier?=null):ByteArray {
        idle?.cancel()
        try {
            val reply=runBlocking {
                withTimeout(24000) {
                    connect().openBi().use { stream ->
                        // The device can lock during the connection or while another stream is busy.
                        if(allowed!=null && !allowed.asBoolean) return@withTimeout "412\n".toByteArray()
                        stream.send().use { send ->
                            send.writeAll((header+"\n").toByteArray())
                            if(data.isNotEmpty())send.writeAll(data)
                            send.finish()
                        }
                        stream.recv().use { recv -> recv.readToEnd(4194352u) }
                    }
                }
            }
            val job=scope.launch(start=CoroutineStart.LAZY) {
                delay(TimeUnit.SECONDS.toMillis(27))
                synchronized(this@MacNetwork){ if(isActive)stop() }
            }
            idle=job
            job.start()
            return reply
        } catch(e:Exception) {
            stop()
            throw IOException("Mac connection unavailable")
        } catch(e:LinkageError) {
            throw IOException("Mac transport unavailable")
        }
    }
}
