package com.nftix.companion

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class SavedTicket(
    val tokenId: String,
    val rawText: String,
    val importedAt: Long,
)

object TicketStore {
    private const val PREFS_NAME = "nftix_companion_store"
    private const val KEY_TICKETS = "tickets"
    private const val KEY_ACTIVE_TOKEN_ID = "active_token_id"
    private const val PAYLOAD_PREFIX = "NFTIXH1|"
    private const val PAYLOAD_PARTS_COUNT = 5
    private val HCE_TAG_REGEX = Regex("^HCE[0-9A-Fa-f]{16}$")

    fun saveTicket(context: Context, rawText: String): SavedTicket? {
        val trimmed = rawText.trim()
        if (!trimmed.startsWith(PAYLOAD_PREFIX)) return null

        val parts = trimmed.split("|")
        if (parts.size != PAYLOAD_PARTS_COUNT) return null

        val tokenId = parts[1].trim()
        val hceTagId = parts[3].trim()
        if (
            tokenId.isEmpty() ||
            !tokenId.all { it.isDigit() } ||
            !HCE_TAG_REGEX.matches(hceTagId) ||
            parts.any { it.isBlank() }
        ) return null

        val ticket = SavedTicket(
            tokenId = tokenId,
            rawText = trimmed,
            importedAt = System.currentTimeMillis(),
        )

        val updated = listTickets(context)
            .filterNot { it.tokenId == tokenId }
            .toMutableList()
            .apply { add(0, ticket) }

        persistTickets(context, updated)
        setActive(context, tokenId)
        return ticket
    }

    fun listTickets(context: Context): List<SavedTicket> {
        val rawJson = prefs(context).getString(KEY_TICKETS, null) ?: return emptyList()
        return try {
            val array = JSONArray(rawJson)
            buildList(array.length()) {
                for (i in 0 until array.length()) {
                    val obj = array.optJSONObject(i) ?: continue
                    val tokenId = obj.optString("tokenId", "")
                    val rawText = obj.optString("rawText", "")
                    val importedAt = obj.optLong("importedAt", 0L)
                    if (tokenId.isNotEmpty() && rawText.isNotEmpty()) {
                        add(SavedTicket(tokenId, rawText, importedAt))
                    }
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun setActive(context: Context, tokenId: String) {
        prefs(context).edit().putString(KEY_ACTIVE_TOKEN_ID, tokenId).apply()
    }

    fun removeTicket(context: Context, tokenId: String) {
        val remaining = listTickets(context).filterNot { it.tokenId == tokenId }
        persistTickets(context, remaining)

        if (getActiveTokenId(context) == tokenId) {
            val nextActive = remaining.firstOrNull()?.tokenId
            prefs(context).edit().putString(KEY_ACTIVE_TOKEN_ID, nextActive).apply()
        }
    }

    fun getActiveTokenId(context: Context): String? =
        prefs(context).getString(KEY_ACTIVE_TOKEN_ID, null)

    fun getActivePayload(context: Context): String? {
        val activeId = getActiveTokenId(context) ?: return null
        return listTickets(context).firstOrNull { it.tokenId == activeId }?.rawText
    }

    private fun persistTickets(context: Context, tickets: List<SavedTicket>) {
        val array = JSONArray()
        for (ticket in tickets) {
            array.put(
                JSONObject().apply {
                    put("tokenId", ticket.tokenId)
                    put("rawText", ticket.rawText)
                    put("importedAt", ticket.importedAt)
                },
            )
        }
        prefs(context).edit().putString(KEY_TICKETS, array.toString()).apply()
    }

    private fun prefs(context: Context) =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
}
