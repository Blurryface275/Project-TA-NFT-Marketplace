package com.nftix.companion

import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.nfc.NfcAdapter
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import java.text.DateFormat
import java.util.Date

class MainActivity : AppCompatActivity() {

    private lateinit var nfcStatusText: TextView
    private lateinit var activeTicketText: TextView
    private lateinit var ticketListContainer: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(buildContentView())
        handleImportIntent(intent)
        refreshUi()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleImportIntent(intent)
        refreshUi()
    }

    override fun onResume() {
        super.onResume()
        refreshUi()
    }

    private fun handleImportIntent(intent: Intent?) {
        val data = intent?.data ?: return
        if (data.scheme != "nftix" || data.host != "nfc" || data.path?.startsWith("/import") != true) {
            return
        }

        val payload = data.getQueryParameter("payload")
        if (payload.isNullOrBlank()) {
            Toast.makeText(this, "Payload tiket kosong", Toast.LENGTH_SHORT).show()
            return
        }

        val saved = TicketStore.saveTicket(this, payload)
        if (saved == null) {
            Toast.makeText(this, "Format payload tidak valid (harus NFTIXH1|...)", Toast.LENGTH_LONG).show()
        } else {
            Toast.makeText(this, "Tiket #${saved.tokenId} diimpor & aktif", Toast.LENGTH_SHORT).show()
        }
    }

    private fun refreshUi() {
        nfcStatusText.text = resolveNfcStatus()

        val activeId = TicketStore.getActiveTokenId(this)
        val tickets = TicketStore.listTickets(this)
        val activeTicket = tickets.firstOrNull { it.tokenId == activeId }

        activeTicketText.text = if (activeTicket != null) {
            "Tiket #${activeTicket.tokenId} — Siap Tap ke Reader"
        } else {
            "Belum ada tiket aktif.\nBuka tiket di web NFTix lalu tap \"Simpan ke NFC HP\"."
        }

        ticketListContainer.removeAllViews()
        if (tickets.isEmpty()) {
            ticketListContainer.addView(
                TextView(this).apply {
                    text = "Belum ada tiket tersimpan."
                    setTextColor(Color.parseColor("#6B7280"))
                    textSize = 14f
                },
            )
            return
        }

        val dateFormat = DateFormat.getDateTimeInstance(DateFormat.SHORT, DateFormat.SHORT)
        for (ticket in tickets) {
            val isActive = ticket.tokenId == activeId
            ticketListContainer.addView(buildTicketRow(ticket, isActive, dateFormat))
        }
    }

    private fun resolveNfcStatus(): String {
        val adapter = NfcAdapter.getDefaultAdapter(this)
            ?: return "Status NFC: Tidak tersedia di perangkat ini"
        val hasHce = packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)
        if (!hasHce) return "Status NFC: HCE tidak didukung perangkat ini"
        return if (adapter.isEnabled) {
            "Status NFC: Aktif & HCE Siap (AID F04E465449583031)"
        } else {
            "Status NFC: Mati — aktifkan NFC di pengaturan perangkat"
        }
    }

    private fun buildContentView(): ScrollView {
        val pad = dp(16)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(pad, pad, pad, pad)
            setBackgroundColor(Color.parseColor("#F9FAFB"))
        }

        root.addView(
            TextView(this).apply {
                text = getString(R.string.app_name)
                textSize = 20f
                setTypeface(null, Typeface.BOLD)
                setTextColor(Color.parseColor("#111827"))
            },
        )

        nfcStatusText = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#4B5563"))
            setPadding(0, dp(6), 0, dp(16))
        }
        root.addView(nfcStatusText)

        activeTicketText = TextView(this).apply {
            textSize = 16f
            setTypeface(null, Typeface.BOLD)
            setTextColor(Color.parseColor("#111827"))
            setPadding(dp(16), dp(16), dp(16), dp(16))
            background = cardBackground(borderColor = "#FF5A36", fillColor = "#FFF5F2")
        }
        root.addView(
            activeTicketText,
            LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(20) },
        )

        root.addView(
            TextView(this).apply {
                text = "Daftar Tiket Tersimpan"
                textSize = 15f
                setTypeface(null, Typeface.BOLD)
                setTextColor(Color.parseColor("#111827"))
                setPadding(0, 0, 0, dp(8))
            },
        )

        ticketListContainer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        root.addView(ticketListContainer)

        return ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F9FAFB"))
            addView(root)
        }
    }

    private fun buildTicketRow(
        ticket: SavedTicket,
        isActive: Boolean,
        dateFormat: DateFormat,
    ): LinearLayout {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
            background = cardBackground(
                borderColor = if (isActive) "#FF5A36" else "#E5E7EB",
                fillColor = "#FFFFFF",
            )
            setOnClickListener {
                TicketStore.setActive(this@MainActivity, ticket.tokenId)
                refreshUi()
            }
        }

        val info = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }
        info.addView(
            TextView(this).apply {
                text = if (isActive) "Tiket #${ticket.tokenId} (Aktif)" else "Tiket #${ticket.tokenId}"
                textSize = 15f
                setTypeface(null, Typeface.BOLD)
                setTextColor(Color.parseColor("#111827"))
            },
        )
        info.addView(
            TextView(this).apply {
                text = "Diimpor: ${dateFormat.format(Date(ticket.importedAt))}"
                textSize = 12f
                setTextColor(Color.parseColor("#6B7280"))
            },
        )

        row.addView(
            info,
            LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f),
        )

        val deleteBtn = Button(this).apply {
            text = "Hapus"
            textSize = 12f
            setOnClickListener {
                TicketStore.removeTicket(this@MainActivity, ticket.tokenId)
                refreshUi()
            }
        }
        row.addView(deleteBtn)

        return row.apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(8) }
        }
    }

    private fun cardBackground(borderColor: String, fillColor: String): GradientDrawable =
        GradientDrawable().apply {
            setColor(Color.parseColor(fillColor))
            setStroke(dp(1), Color.parseColor(borderColor))
            cornerRadius = dp(10).toFloat()
        }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()
}
