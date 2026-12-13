package com.quizvideostudio.app

import java.io.ByteArrayOutputStream
import java.security.SecureRandom
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone
import kotlin.math.floor

/**
 * Exact Kotlin port of Microsoft Edge Neural TTS v2 DRM token generator (Sec-MS-GEC v2)
 * with automatic server clock-skew adjustment.
 */
@OptIn(ExperimentalUnsignedTypes::class)
object EdgeTtsDrm {
    const val TRUSTED_CLIENT_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
    const val CHROMIUM_FULL_VERSION = "143.0.3650.75"
    const val CHROMIUM_MAJOR_VERSION = "143"
    const val SEC_MS_GEC_VERSION = "2-$CHROMIUM_FULL_VERSION"

    private const val WIN_EPOCH = 11644473600.0
    private const val S_TO_100NS = 10_000_000.0

    @Volatile
    private var clockSkewSeconds: Double = 0.0

    private val secureRandom = SecureRandom()

    private val SHA256_INITIAL = uintArrayOf(
        0x6A09E667u, 0xBB67AE85u, 0x3C6EF372u, 0xA54FF53Au,
        0x510E527Fu, 0x9B05688Cu, 0x1F83D9ABu, 0x5BE0CD19u
    )

    private val SHA256_STATE = uintArrayOf(
        0xFD9FBEA2u, 0x91243CE7u, 0xBE499094u, 0xCD2E1E0Au,
        0x6C006F49u, 0x04BD35ABu, 0xFEB0A7E4u, 0x03EFFBD2u
    )

    private val SHA256_SCHEDULE = uintArrayOf(
        0xEB24BF9Eu, 0x1558691Fu, 0xA0C09EE2u, 0x0CFA32BAu,
        0xA622EE8Cu, 0xD1DD9491u, 0xC0DD25A0u, 0xF9E70AB6u,
        0xF0C31573u, 0x7058CE4Eu, 0x7188E606u, 0x00E5AB33u,
        0xD258B060u, 0x72766564u
    )

    private val SHA256_ROUND_CONSTANTS = uintArrayOf(
        0x428A2F98u, 0x71374491u, 0xB5C0FBCFu, 0xE9B5DBA5u,
        0x3956C25Bu, 0x59F111F1u, 0x923F82A4u, 0xAB1C5ED5u,
        0xD807AA98u, 0x12835B01u, 0x243185BEu, 0x550C7DC3u,
        0x72BE5D74u, 0x80DEB1FEu, 0x9BDC06A7u, 0xC19BF174u,
        0xE49B69C1u, 0xEFBE4786u, 0x0FC19DC6u, 0x240CA1CCu,
        0x2DE92C6Fu, 0x4A7484AAu, 0x5CB0A9DCu, 0x76F988DAu,
        0x983E5152u, 0xA831C66Du, 0xB00327C8u, 0xBF597FC7u,
        0xC6E00BF3u, 0xD5A79147u, 0x06CA6351u, 0x14292967u,
        0x27B70A85u, 0x2E1B2138u, 0x4D2C6DFCu, 0x53380D13u,
        0x650A7354u, 0x766A0ABBu, 0x81C2C92Eu, 0x92722C85u,
        0xA2BFE8A1u, 0xA81A664Bu, 0xC24B8B70u, 0xC76C51A3u,
        0xD192E819u, 0xD6990624u, 0xF40E3585u, 0x106AA070u,
        0x19A4C116u, 0x1E376C08u, 0x2748774Cu, 0x34B0BCB5u,
        0x391C0CB3u, 0x4ED8AA4Au, 0x5B9CCA4Fu, 0x682E6FF3u,
        0x748F82EEu, 0x78A5636Fu, 0x84C87814u, 0x8CC70208u,
        0x90BEFFFAu, 0xA4506CEBu, 0xBEF9A3F7u, 0xC67178F2u
    )

    private const val SHA256_ADJUSTMENT = 0xC9DC06A7u
    private const val SHA256_SIGMA0_ADJUSTMENT = 0x059C0B80u
    private const val SHA256_SIGMA1_ADJUSTMENT = 0x000B92C0u

    private val SHA256_BLOCK_CONSTANTS = UIntArray(64) { idx ->
        if (idx == 14) SHA256_ADJUSTMENT else SHA256_ROUND_CONSTANTS[idx]
    }

    private val CS64_COEFFS = arrayOf(
        0xE82E91B1u to 0xB32700D0u,
        0x44DE24C6u to 0x88DFF51Du,
        0x3BEB65BCu to 0x29514038u,
        0xC89C5933u to 0xB328CBDFu,
        0x8D1EC211u to 0xD405B4D5u,
        0x314EF5D5u to 0x26E55F3Cu,
        0xE92491B1u to 0x607801C6u,
        0xF0A5B9D5u to 0x82B2C1FBu,
        0x06064CF3u to 0xFA51A3DAu,
        0xDA79FA60u to 0x207CC464u,
        0xBED20560u to 0x3C3C74F3u,
        0x89F9C9F8u to 0xD2D14B61u,
        0x35FA38C6u to 0xBB04A2C1u,
        0xCB49E3C6u to 0xC5626167u
    )

    private const val CS64_FACTOR = 0x82893933u
    private const val CS64_ADJUSTMENT0 = 0xF2F90B1Au
    private const val CS64_ADJUSTMENT1 = 0x0B1A0000u

    private fun rotr32(v: UInt, n: Int): UInt = (v shr n) or (v shl (32 - n))
    private fun rol16(v: UInt): UInt = (v shl 16) or (v shr 16)

    private fun sigma0(v: UInt): UInt = rotr32(v, 7) xor rotr32(v, 18) xor (v shr 3)
    private fun sigma1(v: UInt): UInt = rotr32(v, 17) xor rotr32(v, 19) xor (v shr 10)
    private fun capSigma0(v: UInt): UInt = rotr32(v, 2) xor rotr32(v, 13) xor rotr32(v, 22)
    private fun capSigma1(v: UInt): UInt = rotr32(v, 6) xor rotr32(v, 11) xor rotr32(v, 25)

    private fun expandSha256Schedule(words: UIntArray, firstWord: Int) {
        for (i in firstWord until 64) {
            words[i] = sigma1(words[i - 2]) + words[i - 7] + sigma0(words[i - 15]) + words[i - 16]
        }
    }

    private fun sha256Rounds(state: UIntArray, words: UIntArray, firstRound: Int = 0): UIntArray {
        var a = state[0]
        var b = state[1]
        var c = state[2]
        var d = state[3]
        var e = state[4]
        var f = state[5]
        var g = state[6]
        var h = state[7]
        val constants = if (firstRound == 14) SHA256_BLOCK_CONSTANTS else SHA256_ROUND_CONSTANTS
        for (i in firstRound until 64) {
            val ch = g xor (e and (f xor g))
            val maj = (a and b) or (c and (a or b))
            val t1 = h + capSigma1(e) + ch + constants[i] + words[i]
            val t2 = capSigma0(a) + maj
            h = g
            g = f
            f = e
            e = d + t1
            d = c
            c = b
            b = a
            a = t1 + t2
        }
        return uintArrayOf(a, b, c, d, e, f, g, h)
    }

    private fun sha256Init(first7: ByteArray): UIntArray {
        val words = UIntArray(64)
        words[14] = ((first7[0].toUByte().toUInt() shl 16)
            or (first7[1].toUByte().toUInt() shl 8)
            or first7[2].toUByte().toUInt())
        words[15] = ((first7[3].toUByte().toUInt() shl 24)
            or (first7[4].toUByte().toUInt() shl 16)
            or (first7[5].toUByte().toUInt() shl 8)
            or first7[6].toUByte().toUInt())

        for (index in 16 until 30) {
            var value = SHA256_SCHEDULE[index - 16]
            if (index - 2 >= 14) {
                val s1 = sigma1(words[index - 2])
                value += if (index == 16) (s1 xor SHA256_SIGMA1_ADJUSTMENT) else s1
            }
            if (index - 7 >= 14) {
                value += words[index - 7]
            }
            if (index - 15 >= 14) {
                val s0 = sigma0(words[index - 15])
                value += if (index == 29) (s0 xor SHA256_SIGMA0_ADJUSTMENT) else s0
            }
            words[index] = value
        }

        words[30] = sigma1(words[28]) + words[23] + sigma0(words[15]) + words[14] +
            SHA256_ADJUSTMENT - SHA256_ROUND_CONSTANTS[14]
        expandSha256Schedule(words, 31)
        val working = sha256Rounds(SHA256_STATE, words, 14)
        return UIntArray(8) { i -> SHA256_INITIAL[i] + working[i] }
    }

    private fun sha256Digest(data: ByteArray): ByteArray {
        require(data.size >= 7) { "Token salt must contain at least 7 bytes" }
        val totalLen = 57L + data.size.toLong()
        val padZeros = (((55L - totalLen) % 64L) + 64L) % 64L
        val baos = ByteArrayOutputStream()
        baos.write(data, 7, data.size - 7)
        baos.write(0x80)
        repeat(padZeros.toInt()) { baos.write(0) }
        val bitLen = totalLen * 8L
        for (shift in 56 downTo 0 step 8) {
            baos.write(((bitLen ushr shift) and 0xFFL).toInt())
        }
        val padded = baos.toByteArray()

        var state = sha256Init(data.copyOfRange(0, 7))
        val words = UIntArray(64)
        var offset = 0
        while (offset < padded.size) {
            for (i in 0 until 16) {
                val p = offset + i * 4
                words[i] = ((padded[p].toUByte().toUInt() shl 24)
                    or (padded[p + 1].toUByte().toUInt() shl 16)
                    or (padded[p + 2].toUByte().toUInt() shl 8)
                    or padded[p + 3].toUByte().toUInt())
            }
            expandSha256Schedule(words, 16)
            val working = sha256Rounds(state, words, 0)
            state = UIntArray(8) { i -> state[i] + working[i] }
            offset += 64
        }

        val out = ByteArray(32)
        for (i in 0 until 8) {
            val w = state[i]
            out[i * 4] = (w shr 24).toByte()
            out[i * 4 + 1] = (w shr 16).toByte()
            out[i * 4 + 2] = (w shr 8).toByte()
            out[i * 4 + 3] = w.toByte()
        }
        return out
    }

    private fun wordsLe4Even(data: ByteArray): List<UInt> {
        val rem = ((-data.size) % 4 + 4) % 4
        val padded = ByteArray(data.size + rem)
        System.arraycopy(data, 0, padded, 0, data.size)
        if (padded.isEmpty()) return emptyList()
        val words = ArrayList<UInt>(padded.size / 4 + 1)
        var i = 0
        while (i < padded.size) {
            val w = (padded[i].toUByte().toUInt()) or
                (padded[i + 1].toUByte().toUInt() shl 8) or
                (padded[i + 2].toUByte().toUInt() shl 16) or
                (padded[i + 3].toUByte().toUInt() shl 24)
            words.add(w)
            i += 4
        }
        if (words.size % 2 != 0) words.add(0u)
        return words
    }

    private fun cs64Digest(data: ByteArray, digest: ByteArray): Pair<UInt, UInt> {
        val keyA = ((digest[0].toUByte().toUInt())
            or (digest[1].toUByte().toUInt() shl 8)
            or (digest[2].toUByte().toUInt() shl 16)
            or (digest[3].toUByte().toUInt() shl 24)) or 1u
        val keyB = ((digest[4].toUByte().toUInt())
            or (digest[5].toUByte().toUInt() shl 8)
            or (digest[6].toUByte().toUInt() shl 16)
            or (digest[7].toUByte().toUInt() shl 24)) or 1u

        val factor0 = keyA * CS64_FACTOR
        val factor1 = keyB * CS64_FACTOR

        val terms = ArrayList<UInt>(64)
        val offsets = ArrayList<UInt>(64)
        CS64_COEFFS.forEachIndexed { idx, (coeff, off) ->
            terms.add(coeff * if (idx % 2 == 0) factor0 else factor1)
            offsets.add(off)
        }

        val prefixed = ByteArray(data.size + 1)
        prefixed[0] = 0
        System.arraycopy(data, 0, prefixed, 1, data.size)

        wordsLe4Even(prefixed).forEachIndexed { idx, word ->
            var term = word * if (idx % 2 == 0) keyA else keyB
            var offset = rol16(word) * if (idx % 2 == 0) 0xEF0569FBu else 0xC31713DBu
            if (idx == 0) {
                term += CS64_ADJUSTMENT0 * factor0
                offset += CS64_ADJUSTMENT1
            }
            terms.add(term)
            offsets.add(offset)
        }

        var swapAcc = 0u
        var swapLast = 0u
        var state = 0u
        var acc = 0u

        var idx = 0
        while (idx < terms.size) {
            val x = terms[idx]
            val y = terms[idx + 1]
            var t = rol16(offsets[idx] + x)
            var q = t * 0x76F50F34u
            swapAcc += rol16(q) * 0xC3EFEA97u + q

            t = rol16(offsets[idx + 1] + y)
            q = t * 0x1881CE3Cu
            swapLast = rol16(q) * 0x35BD1EC9u + q
            swapAcc += swapLast

            state = state * keyA + x
            state = rol16(state) * 0xCF98B111u
            state = rol16(state) * 0x87085B9Fu
            state = rol16(state) * 0x12CEB96Du
            state = rol16(state) * 0x257E1D83u
            acc += state

            t = state * keyB + y
            t = rol16(t) * 0xA27416F5u
            t = rol16(t) * 0xD38396FFu
            state = rol16(rol16(t) * 0x7C932B89u) * 0xBFA49F69u
            acc += state

            idx += 2
        }

        return (swapLast xor state) to (swapAcc xor acc)
    }

    private fun bytesToHexUpper(bytes: ByteArray): String {
        val hex = "0123456789ABCDEF"
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            val v = b.toInt() and 0xFF
            sb.append(hex[v ushr 4])
            sb.append(hex[v and 0x0F])
        }
        return sb.toString()
    }

    fun getUnixTimestampSeconds(): Double =
        (System.currentTimeMillis() / 1000.0) + clockSkewSeconds

    fun adjustClockSkewFromRfc2616Date(dateHeader: String?): Boolean {
        if (dateHeader.isNullOrBlank()) return false
        return try {
            val fmt = SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss zzz", Locale.US).apply {
                timeZone = TimeZone.getTimeZone("GMT")
            }
            val parsed = fmt.parse(dateHeader) ?: return false
            val serverSec = parsed.time / 1000.0
            val clientSec = getUnixTimestampSeconds()
            clockSkewSeconds += (serverSec - clientSec)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun generateSecMsGecV2(unixTimestampSec: Double? = null): String {
        var ticks = (unixTimestampSec ?: getUnixTimestampSeconds()) + WIN_EPOCH
        ticks -= (ticks % 300.0)
        val ticks100ns = floor(ticks * S_TO_100NS).toLong()
        val strToHash = "${ticks100ns}$TRUSTED_CLIENT_TOKEN".toByteArray(Charsets.US_ASCII)
        val digest = sha256Digest(strToHash)
        val (w0, w1) = cs64Digest(strToHash, digest)
        val cs64Bytes = byteArrayOf(
            (w0 and 0xFFu).toByte(),
            ((w0 shr 8) and 0xFFu).toByte(),
            ((w0 shr 16) and 0xFFu).toByte(),
            ((w0 shr 24) and 0xFFu).toByte(),
            (w1 and 0xFFu).toByte(),
            ((w1 shr 8) and 0xFFu).toByte(),
            ((w1 shr 16) and 0xFFu).toByte(),
            ((w1 shr 24) and 0xFFu).toByte()
        )
        return "${bytesToHexUpper(cs64Bytes)}-${bytesToHexUpper(digest)}"
    }

    fun generateMuid(): String {
        val bytes = ByteArray(16)
        secureRandom.nextBytes(bytes)
        return bytesToHexUpper(bytes)
    }
}
