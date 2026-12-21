package android.database.sqlite

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.Base64

class SQLiteException(message: String) : RuntimeException(message)

class Cursor(private val rows: JSONArray) : AutoCloseable {
    private var index = -1
    private val row get() = rows.getJSONArray(index)
    fun moveToNext() = ++index < rows.length()
    fun moveToFirst(): Boolean { index = -1; return moveToNext() }
    fun getLong(i: Int) = row.optLong(i, 0)
    fun getInt(i: Int) = row.optInt(i, 0)
    fun isNull(i: Int) = row.isNull(i)
    fun getString(i: Int) = row.optString(i, "")
    fun getBlob(i: Int) = Base64.getDecoder().decode(getString(i))
    override fun close() {}
}

/** Minimal Android API adapter. The Python standard library supplies SQLite,
 * with a single connection for all transactions in this test. */
class SQLiteDatabase {
    companion object {
        lateinit var command: Array<String>
        lateinit var current: SQLiteDatabase
        fun openOrCreateDatabase(file: File, factory: Nothing?) = SQLiteDatabase().also { current = it }
    }
    private val process = ProcessBuilder(*command, "--sql").redirectError(ProcessBuilder.Redirect.INHERIT).start()
    private val reader = process.inputStream.bufferedReader()
    private val writer = process.outputStream.bufferedWriter()
    private var commit = false
    fun close() {
        writer.close()
        check(process.waitFor() == 0)
        reader.close()
    }
    @Synchronized private fun execute(sql: String, args: Array<*>): JSONArray {
        val params = args.map { if (it is ByteArray) JSONObject().put("blob", Base64.getEncoder().encodeToString(it)) else it }
        writer.write(JSONArray().put(sql).put(JSONArray(params)).toString())
        writer.newLine()
        writer.flush()
        val result = JSONArray(reader.readLine())
        if (result.length() != 2) throw SQLiteException(result.getString(0))
        return result
    }
    fun execSQL(sql: String, args: Array<*> = emptyArray<Any>()) { execute(sql, args) }
    fun rawQuery(sql: String, args: Array<String>) = Cursor(execute(sql, args).getJSONArray(1))
    fun beginTransaction() { execSQL("BEGIN"); commit = false }
    fun setTransactionSuccessful() { commit = true }
    fun endTransaction() = execSQL(if (commit) "COMMIT" else "ROLLBACK")
    fun compileStatement(sql: String) = Statement(sql)
    inner class Statement(private val sql: String) : AutoCloseable {
        private var arg = 0L
        fun bindLong(index: Int, value: Long) { check(index == 1); arg = value }
        fun executeUpdateDelete() = execute(sql, arrayOf(arg)).getInt(0)
        override fun close() {}
    }
}
