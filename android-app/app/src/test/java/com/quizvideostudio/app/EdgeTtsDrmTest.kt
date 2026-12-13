package com.quizvideostudio.app

import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class EdgeTtsDrmTest {

    @Test
    fun secMsGecV2MatchesPythonEdgeTts742BitForBit() {
        val expected = "2CD23A2CA0B2595A-F3C846C370E05F9CC83ACC5F995C5F5D87A4D0F14CE8936A0F902E64099E38A2"
        val actual = EdgeTtsDrm.generateSecMsGecV2(1700000000.0)
        assertEquals("Sec-MS-GEC v2 token must match edge-tts 7.4.2 reference", expected, actual)
    }

    @Test
    fun liveEgyptianVoiceSynthesisProducesValidMp3() = runBlocking {
        val mp3 = EdgeTtsClient.synthesize(
            text = "الإجابة الصح هي ب.",
            voice = "ar-EG-ShakirNeural",
            rate = "+5%"
        )
        assertTrue("Expected MP3 audio > 2000 bytes, got ${mp3.size}", mp3.size > 2000)

        // Check MP3 MPEG frame sync (0xFF 0xE0..0xFF) or ID3 header ("ID3")
        val hasId3 = mp3.size >= 3 &&
            mp3[0] == 'I'.code.toByte() &&
            mp3[1] == 'D'.code.toByte() &&
            mp3[2] == '3'.code.toByte()
        val hasFrameSync = mp3.size >= 2 &&
            (mp3[0].toInt() and 0xFF) == 0xFF &&
            (mp3[1].toInt() and 0xE0) == 0xE0
        assertTrue(
            "Expected valid MP3 header (ID3 or MPEG sync), got bytes: " +
                "${mp3[0].toInt() and 0xFF}, ${mp3[1].toInt() and 0xFF}",
            hasId3 || hasFrameSync
        )
    }
}
