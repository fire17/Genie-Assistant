package io.akeyo.genie.qa

import computer.iroh.Connection
import computer.iroh.RecvStream
import computer.iroh.SendStream
import kotlinx.coroutines.Job
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.security.MessageDigest
import java.util.Base64

/** Only the active grant can resolve an attachment. The bridge checks valid() during reads. */
class FriendMedia internal constructor(
    val file: File, val mime: String, val kind: String, val filename: String, val size: Long,
    val once: Boolean, private val allowed: () -> Boolean
) {
    fun valid() = allowed()
}

// Both local drafts and incoming metadata go through this schema. Never accept a
// URL, local path or browser capability from another device.
internal data class MediaInfo(
    val id: String, val kind: String, val mime: String, val filename: String,
    val size: Long, val caption: String, val seconds: Long,
    val width: Int, val height: Int, val fileAudio: Boolean, val waveform: String, val once: Boolean
) {
    fun json(): JSONObject = JSONObject()
        .put("id", id).put("kind", kind).put("mime", mime).put("filename", filename)
        .put("size", size).put("caption", caption).put("seconds", seconds)
        .put("width", width).put("height", height).put("fileAudio", fileAudio)
        .apply { if (once) put("once", true) }
        .apply { if (waveform.isNotEmpty()) put("waveform", waveform) }

    companion object {
        val ids = Regex("[a-f0-9]{32}")
        private val types = Regex("[a-z0-9][a-z0-9.+_-]{0,63}/[a-z0-9][a-z0-9.+_-]{0,127}")
        private val images = setOf("image/jpeg", "image/png", "image/webp", "image/gif")
        private val videos = setOf("video/mp4", "video/webm", "video/3gpp")
        private val audio = setOf("audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/aac",
            "audio/mp3", "audio/opus", "audio/wav", "audio/x-wav", "audio/x-m4a", "audio/m4a",
            "audio/3gpp", "audio/amr", "audio/flac", "audio/x-flac")
        private val unsafe = Regex("[\\p{Cc}\\p{Cf}/\\\\]")

        fun parse(data: JSONObject): MediaInfo {
            val id = data.getString("id")
            val kind = data.getString("kind")
            val mime = data.optString("mime", "").substringBefore(';').trim().lowercase()
            val size = data.getLong("size")
            val caption = data.optString("caption", "")
            val name = data.optString("filename", "").replace(unsafe, "").trim { it.isWhitespace() || it == '.' }
            val waveform = data.optString("waveform", "")
            require(ids.matches(id) && size in 1..9007199254740991L)
            // An ambiguous or unsupported single-use flag must never become ordinary media.
            val once = if (data.has("once")) data.get("once") as Boolean else false
            require(!data.optBoolean("flag") || once)
            require(!once || (kind == "audio" && mime in audio && !data.optBoolean("fileAudio")))
            require(name.encodeToByteArray(throwOnInvalidSequence = true).size <= 255)
            require('\u0000' !in caption && caption.encodeToByteArray(throwOnInvalidSequence = true).size <= 65536)
            require(waveform.isEmpty() || (kind == "audio" && waveform.length <= 88 &&
                Base64.getDecoder().decode(waveform).size <= 64))
            val supported = when (kind) {
                "photo", "sticker" -> mime in images
                "video" -> mime in videos
                "audio" -> mime in audio
                "file" -> true
                else -> error("unknown attachment")
            }
            return MediaInfo(id, if (supported) kind else "file",
                if (types.matches(mime)) mime else "application/octet-stream",
                name.ifEmpty { "attachment" }, size, caption, data.optLong("seconds").coerceAtLeast(0),
                data.optInt("width").coerceIn(0, 65535), data.optInt("height").coerceIn(0, 65535),
                kind == "audio" && supported && data.optBoolean("fileAudio"), if (supported) waveform else "", once)
        }
    }
}

/** One local draft. Only a final mediaSend opens a network connection. */
internal class FriendUpload(val info: MediaInfo, directory: File) {
    val file = File.createTempFile("out", ".part", directory)
    private val output = try { FileOutputStream(file) } catch (e: Exception) { file.delete(); throw e }
    private val hash = MessageDigest.getInstance("SHA-256")
    var written = 0L
        private set
    var sending: Job? = null
    var expiry: Job? = null

    fun append(offset: Long, base64: String): Long {
        require(sending == null && offset == written && base64.length in 1..262144)
        val bytes = Base64.getDecoder().decode(base64)
        require(bytes.isNotEmpty() && bytes.size <= info.size - written)
        output.write(bytes)
        hash.update(bytes)
        written += bytes.size
        return written
    }

    fun finish(): String {
        require(written == info.size)
        expiry?.cancel()
        output.fd.sync()
        output.close()
        return MediaWire.digest(hash)
    }

    fun discard() {
        expiry?.cancel()
        runCatching { output.close() }
        file.delete()
    }
}

/** A versioned binary stream on the same pinned transport. The v1 text listener
 * rejects media. Ordinary-media peers reject byte 7 before any single-play
 * metadata or bytes are sent. There is no fallback to a reusable file. Each
 * operation has an idle timeout, independent of overall transfer duration. */
internal object MediaWire {
    const val HELLO: Byte = 4
    private val ready = byteArrayOf(5)
    const val ONCE: Byte = 7
    private val onceReady = byteArrayOf(8)
    private const val HEADER_LIMIT = 128 * 1024
    private const val BLOCK = 64 * 1024L
    private const val IDLE = 30000L

    fun digest(hash: MessageDigest) = hash.digest().joinToString("") { (it.toInt() and 255).toString(16).padStart(2, '0') }

    // Receipt covers the exact transmitted metadata, ID and verified content hash.
    private fun receipt(header: ByteArray, once: Boolean) = byteArrayOf(if (once) 9 else 6) + MessageDigest.getInstance("SHA-256").digest(header)

    suspend fun transmit(conn: Connection, peer: String, info: MediaInfo, hash: String,
                         file: File, allowed: () -> Boolean) {
        FriendWire.pin(conn, peer)
        val header = info.json().put("digest", hash).toString().encodeToByteArray()
        require(header.size <= HEADER_LIMIT && allowed())
        withTimeout(IDLE) { conn.openBi() }.use { stream ->
            stream.send().use { send ->
                stream.recv().use { recv ->
                    withTimeout(IDLE) {
                        send.writeAll(byteArrayOf(if (info.once) ONCE else HELLO))
                        require(recv.readExact(1u).contentEquals(if (info.once) onceReady else ready) && allowed())
                        send.writeAll(ByteBuffer.allocate(4).putInt(header.size).array() + header)
                    }
                    file.inputStream().use { input ->
                        var remaining = info.size
                        val block = ByteArray(BLOCK.toInt())
                        while (remaining > 0) {
                            require(allowed())
                            val n = input.read(block, 0, minOf(remaining, BLOCK).toInt())
                            require(n > 0)
                            withTimeout(IDLE) { send.writeAll(if (n == block.size) block else block.copyOf(n)) }
                            remaining -= n
                        }
                    }
                    withTimeout(IDLE) {
                        send.finish()
                        require(recv.readToEnd(33u).contentEquals(receipt(header, info.once)) && allowed())
                    }
                }
            }
        }
    }

    suspend fun receive(recv: RecvStream, send: SendStream, directory: File, once: Boolean, allowed: () -> Boolean,
                        commit: (MediaInfo, String, File) -> Unit) {
        val header = withTimeout(IDLE) {
            send.writeAll(if (once) onceReady else ready)
            val length = ByteBuffer.wrap(recv.readExact(4u)).int
            require(length in 1..HEADER_LIMIT && allowed())
            recv.readExact(length.toUInt())
        }
        val data = JSONObject(header.decodeToString(throwOnInvalidSequence = true))
        val info = MediaInfo.parse(data)
        require(info.once == once)
        val expected = data.getString("digest")
        require(expected.length == 64 && info.size <= directory.usableSpace && allowed())
        val temp = File.createTempFile("in-", ".part", directory)
        try {
            val hash = MessageDigest.getInstance("SHA-256")
            FileOutputStream(temp).use { output ->
                var remaining = info.size
                while (remaining > 0) {
                    val block = withTimeout(IDLE) { recv.readExact(minOf(BLOCK, remaining).toUInt()) }
                    require(allowed())
                    output.write(block)
                    hash.update(block)
                    remaining -= block.size
                }
                require(withTimeout(IDLE) { recv.readToEnd(1u) }.isEmpty() && expected == digest(hash))
                output.fd.sync()
            }
            require(allowed())
            commit(info, expected, temp)
            withTimeout(IDLE) {
                send.writeAll(receipt(header, info.once))
                send.finish()
                send.stopped()
            }
        } finally { temp.delete() }
    }
}
