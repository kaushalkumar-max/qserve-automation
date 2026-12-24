package com.qart.qserve

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.view.Gravity
import android.view.WindowManager
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * "QServe Test": closes the app and opens it again, as a swipe and a tap do it. It runs in a process of its own, so the app is
 * really gone in between. Before it is opened again the phone can be made empty (wipe), or its memory put aside and brought back
 * (stash / unstash: two phones on one tablet). With close = true the app stays closed until the dashboard says "open".
 */
class RestartActivity : Activity() {
    private val main = Handler(Looper.getMainLooper())
    private val kept = listOf("app_flutter", "shared_prefs")

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        val t = TextView(this)
        t.text = if (intent.getBooleanExtra("close", false)) "The app is closed.\nThe test opens it again by itself." else ""
        t.setTextColor(Color.rgb(207, 212, 238))
        t.textSize = 17f
        t.gravity = Gravity.CENTER
        t.setBackgroundColor(Color.rgb(16, 20, 38))
        setContentView(t)
        main.postDelayed({ Thread { work() }.start() }, 600)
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

    private fun work() {
        try {
            end()
            val data = File(applicationInfo.dataDir)
            val put = intent.getStringExtra("stash")
            if (put != null) {
                val to = File(filesDir, "stash-$put")
                to.deleteRecursively()
                for (k in kept) File(data, k).let { if (it.exists()) it.copyRecursively(File(to, k), true) }
            }
            val from = intent.getStringExtra("unstash")
            if (intent.getBooleanExtra("wipe", false) || from != null) for (k in kept) File(data, k).listFiles()?.forEach { it.deleteRecursively() }
            if (from != null) {
                val f = File(filesDir, "stash-$from")
                for (k in kept) File(f, k).let { if (it.exists()) it.copyRecursively(File(data, k), true) }
            }
            if (intent.getBooleanExtra("close", false)) waitForWord()
        } catch (e: Exception) {
            File(filesDir, "qtest-restart.txt").writeText("$e")
        }
        main.post { open() }
    }

    /** The app is closed: the dashboard writes "open again" (with what the phone looks like then) into its table. */
    private fun waitForWord() {
        val code = intent.getStringExtra("code") ?: return
        val seq = intent.getLongExtra("seq", 0)
        val end = System.currentTimeMillis() + 15 * 60000
        while (System.currentTimeMillis() < end) {
            try {
                val c = URL("https://iswxmlqbhndhhetvicfy.supabase.co/rest/v1/tablet_wake?code=eq.$code&select=seq,env").openConnection() as HttpURLConnection
                c.setRequestProperty("apikey", "sb_publishable_Xs3EJ48siHD78sBhGjrt6g_8kbRnCYZ")
                c.connectTimeout = 6000
                c.readTimeout = 6000
                val a = JSONArray(c.inputStream.bufferedReader().use { it.readText() })
                c.disconnect()
                if (a.length() > 0 && a.getJSONObject(0).getLong("seq") == seq) {
                    val f = File(filesDir, "qtest.json")
                    val j = JSONObject(f.readText())
                    a.getJSONObject(0).optJSONObject("env")?.let { j.put("env", it) }
                    f.writeText(j.toString())
                    return
                }
            } catch (e: Exception) {
                // no internet for a moment: asked again
            }
            Thread.sleep(600)
        }
    }

    private fun open() {
        val i = packageManager.getLaunchIntentForPackage(packageName)!!
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        startActivity(i)
        main.postDelayed({
            finish()
            Process.killProcess(Process.myPid())
        }, 2500)
    }
}
