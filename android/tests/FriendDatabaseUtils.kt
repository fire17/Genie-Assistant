package android.database

import android.database.sqlite.SQLiteDatabase

object DatabaseUtils {
    fun longForQuery(db: SQLiteDatabase, sql: String, args: Array<String>) =
        db.rawQuery(sql, args).use { check(it.moveToFirst()); it.getLong(0) }
}
