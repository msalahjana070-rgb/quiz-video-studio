package com.quizvideostudio.app

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.random.Random

/**
 * Native Kotlin client for Microsoft Edge Neural TTS (ar-EG-ShakirNeural, etc.)
 * Runs directly on the Android device with zero API keys and zero external servers.
 */
object EdgeTtsClient {

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(12, TimeUnit.SECONDS)
        .readTimeout(25, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    // In-memory LRU-style cache to avoid re-fetching repeated phrases (e.g. "الإجابة الصح هي دال.")
    private val cache = ConcurrentHashMap<String, ByteArray>()

    private fun dateToJsString(): String {
        val fmt = SimpleDateFormat(
            "EEE MMM dd yyyy HH:mm:ss 'GMT+0000 (Coordinated Universal Time)'",
            Locale.US
        ).apply {
            timeZone = TimeZone.getTimeZone("UTC")
        }
        return fmt.format(Date())
    }

    private fun escapeXml(raw: String): String =
        raw.replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;")

    private fun sanitizeVoice(voice: String): String =
        if (voice.isBlank()) "ar-EG-ShakirNeural" else voice.trim()

    private fun sanitizeRate(rate: String): String {
        val r = rate.trim()
        return if (Regex("^[+-]\\d+%$").matches(r)) r else "+5%"
    }

    private fun buildSsml(voice: String, rate: String, text: String): String {
        val clean = escapeXml(text.replace(Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F]"), " "))
        return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>" +
            "<voice name='$voice'>" +
            "<prosody pitch='+0Hz' rate='$rate' volume='+0%'>$clean</prosody>" +
            "</voice>" +
            "</speak>"
    }

    /**
     * Synthesizes Arabic text to MP3 bytes with automatic retries and clock-skew recovery.
     */
    suspend fun synthesize(
        text: String,
        voice: String = "ar-EG-ShakirNeural",
        rate: String = "+5%",
        maxAttempts: Int = 8
    ): ByteArray {
        val cleanText = text.trim()
        require(cleanText.isNotEmpty()) { "النص المطلوب تحويله لصوت فارغ" }

        val v = sanitizeVoice(voice)
        val r = sanitizeRate(rate)
        val cacheKey = "$v|$r|$cleanText"
        cache[cacheKey]?.let { return it }

        var lastError: Throwable? = null
        for (attempt in 1..maxAttempts) {
            try {
                val mp3 = synthesizeOnce(cleanText, v, r)
                if (mp3.size > 500) {
                    if (cache.size > 120) cache.clear()
                    cache[cacheKey] = mp3
                    return mp3
                }
                lastError = IllegalStateException("استجابة صوتية فارغة من خدمة Edge TTS")
            } catch (e: Throwable) {
                lastError = e
                val waitMs = (750L + attempt * 400L + Random.nextLong(100L, 450L)).coerceAtMost(3500L)
                delay(waitMs)
            }
        }
        throw IllegalStateException(
            "تعذر الاتصال بصوت Edge TTS بعد عدة محاولات: ${lastError?.message ?: "خطأ في الشبكة"}",
            lastError
        )
    }

    private suspend fun synthesizeOnce(text: String, voice: String, rate: String): ByteArray {
        val connId = UUID.randomUUID().toString().replace("-", "")
        val gec = EdgeTtsDrm.generateSecMsGecV2()
        val url = "wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1" +
            "?TrustedClientToken=${EdgeTtsDrm.TRUSTED_CLIENT_TOKEN}" +
            "&ConnectionId=$connId" +
            "&Sec-MS-GEC=$gec" +
            "&Sec-MS-GEC-Version=${EdgeTtsDrm.SEC_MS_GEC_VERSION}"

        val req = Request.Builder()
            .url(url)
            .header("Pragma", "no-cache")
            .header("Cache-Control", "no-cache")
            .header("Origin", "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold")
            .header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                    "(KHTML, like Gecko) Chrome/${EdgeTtsDrm.CHROMIUM_MAJOR_VERSION}.0.0.0 " +
                    "Safari/537.36 Edg/${EdgeTtsDrm.CHROMIUM_MAJOR_VERSION}.0.0.0"
            )
            .header("Accept-Language", "en-US,en;q=0.9")
            .header("Cookie", "muid=${EdgeTtsDrm.generateMuid()};")
            .build()

        val result = CompletableDeferred<ByteArray>()
        val audioOut = ByteArrayOutputStream()
        var turnEnded = false

        val ws = client.newWebSocket(req, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                val ts = dateToJsString()
                val cfgMsg = "X-Timestamp:$ts\r\n" +
                    "Content-Type:application/json; charset=utf-8\r\n" +
                    "Path:speech.config\r\n\r\n" +
                    "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":{" +
                    "\"sentenceBoundaryEnabled\":\"false\",\"wordBoundaryEnabled\":\"false\"" +
                    "},\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}\r\n"
                webSocket.send(cfgMsg)

                val reqId = UUID.randomUUID().toString().replace("-", "")
                val ssml = buildSsml(voice, rate, text)
                val ssmlMsg = "X-RequestId:$reqId\r\n" +
                    "Content-Type:application/ssml+xml\r\n" +
                    "X-Timestamp:${ts}Z\r\n" +
                    "Path:ssml\r\n\r\n" +
                    ssml
                webSocket.send(ssmlMsg)
            }

            override fun onMessage(webSocket: WebSocket, textMsg: String) {
                if (textMsg.contains("Path:turn.end")) {
                    turnEnded = true
                    webSocket.close(1000, "done")
                    if (!result.isCompleted) {
                        result.complete(audioOut.toByteArray())
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val raw = bytes.toByteArray()
                if (raw.size < 2) return
                val headerLen = ((raw[0].toInt() and 0xFF) shl 8) or (raw[1].toInt() and 0xFF)
                val payloadStart = headerLen + 2
                if (payloadStart <= raw.size) {
                    val headerText = String(raw, 2, headerLen, Charsets.UTF_8)
                    if (headerText.contains("Path:audio")) {
                        audioOut.write(raw, payloadStart, raw.size - payloadStart)
                    }
                }
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (!result.isCompleted) {
                    if (turnEnded && audioOut.size() > 0) {
                        result.complete(audioOut.toByteArray())
                    } else {
                        result.completeExceptionally(
                            IllegalStateException("WebSocket closed before audio complete (code=$code)")
                        )
                    }
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (response?.code == 403) {
                    EdgeTtsDrm.adjustClockSkewFromRfc2616Date(response.header("Date"))
                }
                if (!result.isCompleted) {
                    result.completeExceptionally(
                        IllegalStateException("Edge TTS connection error (http=${response?.code}): ${t.message}", t)
                    )
                }
            }
        })

        return try {
            withTimeout(25_000L) { result.await() }
        } finally {
            ws.cancel()
        }
    }
}
