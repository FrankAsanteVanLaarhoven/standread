package com.standread.android.data

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject

/** Synchronized watch-party WebSocket client enforcing fail-closed rights_revoked teardown. */
class WatchPartySyncClient(
    private val http: OkHttpClient = OkHttpClient(),
    private val onRightsRevoked: (String) -> Unit,
    private val onChatMessage: (String) -> Unit,
) {
    private var socket: WebSocket? = null

    fun connect(wsUrl: String) {
        disconnect()
        val req = Request.Builder().url(wsUrl).build()
        socket = http.newWebSocket(req, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                val obj = JSONObject(text)
                when (obj.optString("type")) {
                    "rights_revoked" -> {
                        onRightsRevoked(obj.optString("reason", "RIGHTS_REVOKED"))
                        disconnect()
                    }
                    "chat_message" -> onChatMessage(obj.optString("text"))
                }
            }
        })
    }

    fun sendChat(author: String, text: String) {
        val msg = JSONObject().put("type", "chat").put("author", author).put("text", text)
        socket?.send(msg.toString())
    }

    fun disconnect() {
        socket?.close(1000, "closed")
        socket = null
    }
}

