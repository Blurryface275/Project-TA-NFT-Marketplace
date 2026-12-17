package com.nftix.companion

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

class TicketHceService : HostApduService() {

    override fun processCommandApdu(commandApdu: ByteArray?, extras: Bundle?): ByteArray {
        if (commandApdu == null || !isSelectAidApdu(commandApdu)) {
            return STATUS_NOT_FOUND
        }

        val payload = TicketStore.getActivePayload(this)
        if (payload.isNullOrEmpty()) {
            return STATUS_NOT_FOUND
        }

        return payload.toByteArray(Charsets.UTF_8) + STATUS_SUCCESS
    }

    override fun onDeactivated(reason: Int) {
        // No transient session state to clean up.
    }

    private fun isSelectAidApdu(apdu: ByteArray): Boolean {
        if (apdu.size != SELECT_AID_PREFIX.size && apdu.size != SELECT_AID_PREFIX.size + 1) {
            return false
        }
        for (i in SELECT_AID_PREFIX.indices) {
            if (apdu[i] != SELECT_AID_PREFIX[i]) return false
        }
        return true
    }

    companion object {
        // 00 A4 04 00 08 F0 4E 46 54 49 58 30 31 (AID: F04E465449583031)
        private val SELECT_AID_PREFIX = byteArrayOf(
            0x00, 0xA4.toByte(), 0x04, 0x00, 0x08,
            0xF0.toByte(), 0x4E, 0x46, 0x54, 0x49, 0x58, 0x30, 0x31,
        )
        private val STATUS_SUCCESS = byteArrayOf(0x90.toByte(), 0x00)
        private val STATUS_NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())
    }
}
