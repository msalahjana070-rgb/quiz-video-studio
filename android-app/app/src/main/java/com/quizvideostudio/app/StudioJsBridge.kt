package com.quizvideostudio.app

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Native Android <-> WebView JS Bridge exposed as `window.QuizStudioAndroid`.
 * Provides:
 * 1) Direct built-in Microsoft Edge Neural TTS (free, no external server or API key).
 * 2) Chunked MP4 saving straight into Android Gallery (Movies/QuizVideoStudio/).
 * 3) Native Android Share Sheet (WhatsApp, YouTube, TikTok) & Video Player launch.
 * 4) Keep-screen-on during export so Android never suspends WebCodecs mid-render.
 */
class StudioJsBridge(
    private val activity: Activity,
    private val webView: WebView,
    private val scope: CoroutineScope
) {
    private data class ActiveUpload(
        val outputStream: OutputStream,
        val uri: Uri,
        val isMediaStorePending: Boolean
    )

    private val uploads = ConcurrentHashMap<String, ActiveUpload>()

    @JavascriptInterface
    fun isNativeApp(): Boolean = true

    @JavascriptInterface
    fun synthesizeEdgeTtsAsync(reqId: String, text: String, voice: String, rate: String) {
        scope.launch(Dispatchers.IO) {
            try {
                val mp3Bytes = EdgeTtsClient.synthesize(text, voice, rate)
                val b64 = Base64.encodeToString(mp3Bytes, Base64.NO_WRAP)
                deliverTtsResult(reqId, b64, null)
            } catch (e: Throwable) {
                deliverTtsResult(reqId, null, e.message ?: "تعذر توليد الصوت المصري من Edge TTS")
            }
        }
    }

    private fun deliverTtsResult(reqId: String, b64Audio: String?, errMsg: String?) {
        val reqJson = JSONObject.quote(reqId)
        val audioJson = if (b64Audio != null) JSONObject.quote(b64Audio) else "null"
        val errJson = if (errMsg != null) JSONObject.quote(errMsg) else "null"
        val js = "window.__onAndroidTtsResult && window.__onAndroidTtsResult($reqJson, $audioJson, $errJson);"
        activity.runOnUiThread {
            webView.evaluateJavascript(js, null)
        }
    }

    @JavascriptInterface
    fun setKeepScreenOn(enabled: Boolean) {
        activity.runOnUiThread {
            if (enabled) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }

    @JavascriptInterface
    fun beginSaveVideo(filename: String, mimeType: String): String {
        val safeName = filename.trim()
            .replace(Regex("[^A-Za-z0-9_\\-\\u0600-\\u06FF.]"), "_")
            .ifBlank { "quiz_video_${System.currentTimeMillis()}.mp4" }
            .let { if (it.endsWith(".mp4", ignoreCase = true)) it else "$it.mp4" }

        val mime = mimeType.ifBlank { "video/mp4" }
        val uploadId = UUID.randomUUID().toString()

        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                    put(MediaStore.MediaColumns.MIME_TYPE, mime)
                    put(
                        MediaStore.MediaColumns.RELATIVE_PATH,
                        "${Environment.DIRECTORY_MOVIES}/QuizVideoStudio"
                    )
                    put(MediaStore.Video.Media.IS_PENDING, 1)
                }
                val resolver = activity.contentResolver
                val uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values)
                    ?: return ""
                val os = resolver.openOutputStream(uri) ?: return ""
                uploads[uploadId] = ActiveUpload(os, uri, isMediaStorePending = true)
                uploadId
            } else {
                val dir = File(
                    activity.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: activity.filesDir,
                    "QuizVideoStudio"
                )
                dir.mkdirs()
                val outFile = File(dir, safeName)
                val uri = FileProvider.getUriForFile(
                    activity,
                    "${activity.packageName}.fileprovider",
                    outFile
                )
                uploads[uploadId] = ActiveUpload(FileOutputStream(outFile), uri, isMediaStorePending = false)
                uploadId
            }
        } catch (_: Throwable) {
            ""
        }
    }

    @JavascriptInterface
    fun appendVideoChunk(uploadId: String, base64Chunk: String): Boolean {
        val active = uploads[uploadId] ?: return false
        return try {
            val bytes = Base64.decode(base64Chunk, Base64.DEFAULT)
            active.outputStream.write(bytes)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun finishSaveVideo(uploadId: String): String {
        val active = uploads.remove(uploadId) ?: return ""
        return try {
            active.outputStream.flush()
            active.outputStream.close()
            if (active.isMediaStorePending && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val done = ContentValues().apply {
                    put(MediaStore.Video.Media.IS_PENDING, 0)
                }
                activity.contentResolver.update(active.uri, done, null, null)
            }
            active.uri.toString()
        } catch (_: Throwable) {
            ""
        }
    }

    @JavascriptInterface
    fun openSavedVideo(uriStr: String) {
        activity.runOnUiThread {
            try {
                val uri = Uri.parse(uriStr)
                val intent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(uri, "video/mp4")
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(intent, "فتح الفيديو باستخدام"))
            } catch (_: Throwable) {
            }
        }
    }

    @JavascriptInterface
    fun shareSavedVideo(uriStr: String, title: String) {
        activity.runOnUiThread {
            try {
                val uri = Uri.parse(uriStr)
                val intent = Intent(Intent.ACTION_SEND).apply {
                    type = "video/mp4"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_SUBJECT, title.ifBlank { "فيديو مراجعة تعليمي" })
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                activity.startActivity(Intent.createChooser(intent, "مشاركة الفيديو"))
            } catch (_: Throwable) {
            }
        }
    }
}
