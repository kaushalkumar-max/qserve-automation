package com.qart.qserve

import android.Manifest
import android.app.Activity
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.view.Gravity
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * "QServe Test" (tabletport/): the page below the app. It opens the app, and it is what is left when the app is gone, because it
 * runs in a process of its own. Then it closes and opens the app for a test, or, after a crash, tells the dashboard why the app
 * ended and opens it again, so that nobody has to stand beside the tablet.
 */
class GuardActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private var opened = false      // the app was opened from here
    private var asked = false       // for the camera, once
    private var working = false
    private var quick = 0           // times in a row that the app was gone again within seconds
    private var openedAt = 0L
    private lateinit var words: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        savedInstanceState?.let { opened = it.getBoolean("opened"); asked = it.getBoolean("asked"); quick = it.getInt("quick"); openedAt = it.getLong("openedAt") }
        val box = LinearLayout(this)
        box.orientation = LinearLayout.VERTICAL
        box.gravity = Gravity.CENTER
        box.setBackgroundColor(Color.rgb(16, 20, 38))
        box.setPadding(48, 48, 48, 48)
        fun line(t: String, size: Float, color: Int, bold: Boolean = false): TextView {
            val v = TextView(this)
            v.text = t; v.textSize = size; v.setTextColor(color); v.gravity = Gravity.CENTER
            if (bold) v.typeface = Typeface.DEFAULT_BOLD
            v.setPadding(0, 10, 0, 10)
            box.addView(v)
            return v
        }
        line("QServe Test", 26f, Color.WHITE, true)
        line("${Tablet.model} · number ${Tablet.code(this)}", 15f, Color.rgb(174, 182, 214))
        words = line("", 17f, Color.rgb(207, 212, 238))
        line("Leave the tablet on the charger with Wi-Fi on. The tests run by themselves.", 15f, Color.rgb(174, 182, 214))
        setContentView(box)
    }

    override fun onSaveInstanceState(o: Bundle) {
        super.onSaveInstanceState(o)
        o.putBoolean("opened", opened); o.putBoolean("asked", asked); o.putInt("quick", quick); o.putLong("openedAt", openedAt)
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); setIntent(intent) }

    override fun onResume() {
        super.onResume()
        if (working) return
        if (!asked) {
            asked = true
            if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
                say("Please allow the camera: the scan tests need it.")
                requestPermissions(arrayOf(Manifest.permission.CAMERA), 1)
                return                                                    // goes on when the question is answered
            }
        }
        working = true
        Thread { work() }.start()
    }

    private fun say(t: String) = main.post { words.text = t }

    private fun work() {
        var link = ""
        try {
            val f = File(filesDir, "qtest-order.json")
            val order = if (f.exists()) try { JSONObject(f.readText()) } catch (e: Exception) { JSONObject() } else null
            f.delete()
            if (order != null) {
                quick = 0
                Thread.sleep(300)
                end()
                carryOut(order)
                if (order.optBoolean("close")) {
                    say("The app is closed. The test opens it again by itself.")
                    waitForWord(order.optLong("seq"), 15)?.let { if (it.has("wipe") || it.has("cache")) carryOut(it); if (it.has("link")) order.put("link", it.optString("link")) }
                }
                link = order.optString("link")
            } else if (opened) {
                quick = if (System.currentTimeMillis() - openedAt < 40000) quick + 1 else 0
                say("The app has closed. It is opened again.")
                Thread.sleep(1200)
                report()
                if (quick >= 3) {                                         // it does not stay open: the dashboard decides
                    val seq = System.currentTimeMillis()
                    tell("does not open", seq)
                    say("The app closes again every time it is opened. Waiting for the dashboard.")
                    waitForWord(seq, 240)?.let { end(); carryOut(it); link = it.optString("link") }
                    quick = 0
                }
            } else {
                say("Connecting to the dashboard…")
                say(if (tell("open", 0)) "Connected to the dashboard." else "No internet. Please check the Wi-Fi of the tablet.")
                Thread.sleep(1800)
            }
        } catch (e: Exception) {
            File(filesDir, "qtest-guard.txt").writeText("$e")
        }
        main.post { open(link) }
    }

    private fun open(link: String) {
        opened = true
        working = false
        openedAt = System.currentTimeMillis()
        val i = Intent().setClassName(packageName, "@APP_PAGE@").addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
        // the app's own login link (portal and retailer), instead of the QR code
        if (link.startsWith("qserve://")) i.setAction(Intent.ACTION_VIEW).data = Uri.parse(link) else i.action = Intent.ACTION_MAIN
        startActivity(i)
    }

    /** The app's own process ends here (also one that Android has opened again in the meantime). */
    private fun end() {
        File(filesDir, "qtest-closed.txt").writeText(System.currentTimeMillis().toString())
        val am = getSystemService(ACTIVITY_SERVICE) as ActivityManager
        for (k in 0 until 25) {
            val l = am.runningAppProcesses?.filter { it.processName == packageName } ?: emptyList()
            if (l.isEmpty()) return
            for (p in l) Process.killProcess(p.pid)
            Thread.sleep(120)
        }
    }

    /** "wipe": as if the app was just installed · "cache": what "Clear cache" in the tablet's settings takes away */
    private fun carryOut(o: JSONObject) {
        val data = File(applicationInfo.dataDir)
        if (o.optBoolean("wipe")) for (k in listOf("app_flutter", "shared_prefs", "databases", "no_backup")) File(data, k).listFiles()?.forEach { it.deleteRecursively() }
        if (o.optBoolean("cache")) { cacheDir.listFiles()?.forEach { it.deleteRecursively() }; codeCacheDir.listFiles()?.forEach { it.deleteRecursively() } }
    }

    private fun call(path: String, method: String, body: String?, merge: Boolean = false): String? = try {
        val c = URL("https://iswxmlqbhndhhetvicfy.supabase.co/rest/v1/$path").openConnection() as HttpURLConnection
        c.requestMethod = method
        c.setRequestProperty("apikey", "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ")
        c.connectTimeout = 8000
        c.readTimeout = 8000
        if (body != null) {
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("Prefer", if (merge) "resolution=merge-duplicates,return=minimal" else "return=minimal")
            c.doOutput = true
            c.outputStream.use { it.write(body.toByteArray()) }
        }
        val ok = c.responseCode in 200..299
        val t = if (ok) c.inputStream.bufferedReader().use { it.readText() } else null
        c.disconnect()
        t
    } catch (e: Exception) { null }

    private fun now(): String {
        val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US)
        f.timeZone = java.util.TimeZone.getTimeZone("UTC")
        return f.format(java.util.Date())
    }

    /** The dashboard finds the tablet in this list. */
    private fun tell(state: String, seq: Long): Boolean {
        val j = JSONObject().put("code", Tablet.code(this)).put("model", Tablet.model).put("android", Build.VERSION.RELEASE)
            .put("app", packageManager.getPackageInfo(packageName, 0).versionName ?: "").put("state", state).put("seq", seq).put("seen", now())
        for (k in 0 until 4) { if (call("tablets?on_conflict=code", "POST", j.toString(), true) != null) return true; Thread.sleep(1500) }
        return false
    }

    /** Waits for the dashboard's word for this moment (seq) and returns what it wants done before the app is opened again. */
    private fun waitForWord(seq: Long, minutes: Int): JSONObject? {
        val end = System.currentTimeMillis() + minutes * 60000L
        while (System.currentTimeMillis() < end) {
            val t = call("tablet_wake?code=eq.${Tablet.code(this)}&select=seq,env", "GET", null)
            if (t != null) try {
                val a = JSONArray(t)
                if (a.length() > 0 && a.getJSONObject(0).getLong("seq") == seq) return a.getJSONObject(0).optJSONObject("env")?.optJSONObject("order") ?: JSONObject()
            } catch (e: Exception) { /* asked again */ }
            Thread.sleep(if (minutes > 60) 3000 else 700)
        }
        return null
    }

    /** Why the app ended, with the crash lines Android kept about it: for the developers. Nothing of the app's data. */
    private fun report() {
        val e = Tablet.exits(this).firstOrNull()
        if (e != null && (e["ours"] == true || System.currentTimeMillis() - (e["at"] as Long) > 180000)) return
        val out = StringBuilder()
        out.append(JSONObject((e ?: mapOf<String, Any?>("why" to "the page was closed")).filterKeys { it != "trace" }).toString()).append('\n')
        if (Build.VERSION.SDK_INT >= 30) (e?.get("trace") as? ApplicationExitInfo)?.let { x ->
            if (x.reason == ApplicationExitInfo.REASON_ANR) try { x.traceInputStream?.bufferedReader()?.use { r -> out.append(r.readText().take(30000)).append('\n') } } catch (x1: Exception) { }
        }
        try {
            val p = Runtime.getRuntime().exec(arrayOf("logcat", "-d", "-v", "time", "-b", "main,system,crash", "-t", "3000"))
            val keep = Regex("AndroidRuntime|DEBUG|libc\\s*\\(|FATAL|OutOfMemory|Fatal|backtrace|ANR|lmkd|MediaPlayer|AudioTrack|Camera|art\\s*\\(|SQLite|ObjectBox|HWUI|OpenGL|Vulkan|flutter", RegexOption.IGNORE_CASE)
            val never = Regex("pass|token|authorization|\"PS\"|bearer|qserve://", RegexOption.IGNORE_CASE)
            val l = p.inputStream.bufferedReader().readLines().filter { keep.containsMatchIn(it) && !never.containsMatchIn(it) }.takeLast(350)
            for (x in l) out.append(x.take(240)).append('\n')
        } catch (x1: Exception) { }
        val all = JSONArray()
        out.toString().chunked(3500).take(30).forEachIndexed { i, s -> all.put(JSONObject().put("session", "tablet-crash-${Tablet.code(this)}").put("level", "error").put("msg", "${System.currentTimeMillis() / 1000} part ${i + 1}: $s")) }
        for (k in 0 until 3) { if (call("webapp_logs", "POST", all.toString()) != null) break; Thread.sleep(1500) }
        tell("closed: ${e?.get("why") ?: "page closed"}", 0)
    }
}
