package com.turink.toys.directbridge

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/** 폰에 저장하는 사용량. 시(時)와 기기마다 한 줄이다. */
class SqliteUsageStore(context: Context, name: String = "usage.db") : UsageStore {
    private val helper = object : SQLiteOpenHelper(context.applicationContext, name, null, 1) {
        override fun onCreate(db: SQLiteDatabase) {
            db.execSQL(
                "CREATE TABLE usage (hour INTEGER NOT NULL, device TEXT NOT NULL, cellular INTEGER NOT NULL, other INTEGER NOT NULL, " +
                    "PRIMARY KEY (hour, device)) WITHOUT ROWID",
            )
            db.execSQL("CREATE TABLE devices (device TEXT NOT NULL PRIMARY KEY, name TEXT, kind TEXT NOT NULL) WITHOUT ROWID")
        }

        override fun onUpgrade(db: SQLiteDatabase, old: Int, new: Int) = Unit
    }

    override fun read(from: Long, until: Long): List<UsageRow> =
        helper.readableDatabase.rawQuery(
            "SELECT hour, device, cellular, other FROM usage WHERE hour >= ? AND hour < ?", arrayOf("$from", "$until"),
        ).use { c ->
            buildList { while (c.moveToNext()) add(UsageRow(c.getLong(0), c.getString(1), Traffic(c.getLong(2), c.getLong(3)))) }
        }

    override fun add(rows: List<UsageRow>) {
        val db = helper.writableDatabase
        db.beginTransaction()
        try {
            rows.forEach { row ->
                // Android 10의 SQLite에는 「있으면 더하기」 구문이 없어, 고친 줄이 없을 때 새로 넣는다.
                val changed = db.compileStatement("UPDATE usage SET cellular = cellular + ?, other = other + ? WHERE hour = ? AND device = ?").use {
                    it.bindLong(1, row.traffic.cellular)
                    it.bindLong(2, row.traffic.other)
                    it.bindLong(3, row.hour)
                    it.bindString(4, row.device)
                    it.executeUpdateDelete()
                }
                if (changed == 0) {
                    db.insertOrThrow("usage", null, ContentValues().apply {
                        put("hour", row.hour)
                        put("device", row.device)
                        put("cellular", row.traffic.cellular)
                        put("other", row.traffic.other)
                    })
                }
            }
            db.setTransactionSuccessful()
        } finally {
            db.endTransaction()
        }
    }

    override fun devices(): List<UsageDevice> =
        helper.readableDatabase.rawQuery("SELECT device, name, kind FROM devices", null).use { c ->
            buildList {
                while (c.moveToNext()) add(UsageDevice(c.getString(0), if (c.isNull(1)) null else c.getString(1), DeviceKind.valueOf(c.getString(2))))
            }
        }

    override fun saveDevice(device: UsageDevice) {
        helper.writableDatabase.replaceOrThrow("devices", null, ContentValues().apply {
            put("device", device.key)
            put("name", device.name)
            put("kind", device.kind.name)
        })
    }

    override fun firstHour(): Long? =
        helper.readableDatabase.rawQuery("SELECT MIN(hour) FROM usage", null).use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else null
        }

    override fun prune(before: Long) {
        val db = helper.writableDatabase
        db.delete("usage", "hour < ?", arrayOf("$before"))
        db.delete("devices", "device NOT IN (SELECT device FROM usage)", null)
    }
}

/** 앱에 하나뿐인 사용량 장부. 공유 서비스가 적고 화면이 읽는다. */
object UsageBook {
    @Volatile private var instance: UsageLedger? = null

    fun get(context: Context): UsageLedger =
        instance ?: synchronized(this) { instance ?: UsageLedger(SqliteUsageStore(context)).also { instance = it } }
}
