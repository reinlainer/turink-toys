package com.turink.toys.directbridge

import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Socket
import java.net.URI

/** 프록시가 직접 돌려주는 페이지의 문구. */
class ProxyPage(val title: String, val body: String)

/** 동작 확인 페이지와, 기기를 막은 까닭별로 알리는 페이지. */
class ProxyPages(val status: ProxyPage, val refusal: (Refusal) -> ProxyPage)

/**
 * 최소 HTTP 프록시.
 * - CONNECT(HTTPS 등): 내용을 열지 않고 양방향으로 그대로 이어 준다.
 * - 일반 HTTP: 요청 줄을 원 서버 형식으로 바꿔 보내고 요청마다 연결을 닫는다.
 * - 프록시 자신에게 온 요청(브라우저로 주소를 직접 연 경우): 동작 확인 페이지를 돌려준다.
 * - 막은 기기(하루 한도, 접속 끊기): 403으로 거절한다. 일반 HTTP는 까닭을 적은 페이지를 함께 보낸다.
 */
class HttpProxyHandler(
    private val server: RelayServer,
    private val pages: ProxyPages,
) {
    fun serve(session: RelayServer.Session, input: BufferedInputStream) {
        val client = session.client
        var upstream: RelayServer.Upstream? = null
        try {
            client.soTimeout = HEAD_TIMEOUT_MS
            val head = readHead(input) ?: return
            val lines = head.split("\r\n")
            val parts = lines.first().split(" ")
            if (parts.size < 3) {
                respond(client, 400, "Bad Request")
                return
            }
            val (method, target, version) = parts
            session.refusal?.let {
                // CONNECT의 거절 응답은 브라우저가 내용을 보여 주지 않으므로 페이지를 붙이지 않는다.
                if (method.equals("CONNECT", ignoreCase = true)) respond(client, 403, "Forbidden")
                else respondPage(client, "403 Forbidden", pages.refusal(it))
                return
            }
            if (method.equals("CONNECT", ignoreCase = true)) {
                val (host, port) = splitHostPort(target, 443) ?: run {
                    respond(client, 400, "Bad Request"); return
                }
                upstream = server.connectUpstream(session, host, port) ?: run {
                    respond(client, 502, "Bad Gateway"); return
                }
                client.getOutputStream().apply {
                    write("HTTP/1.1 200 Connection Established\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
                    flush()
                }
                server.relay(session, input, upstream)
            } else if (target.startsWith("http://", ignoreCase = true)) {
                val uri = try { URI(target) } catch (e: Exception) { null }
                val host = uri?.host ?: run { respond(client, 400, "Bad Request"); return }
                val port = if (uri.port > 0) uri.port else 80
                val path = buildString {
                    append(uri.rawPath?.ifEmpty { "/" } ?: "/")
                    uri.rawQuery?.let { append('?').append(it) }
                }
                upstream = server.connectUpstream(session, host, port) ?: run {
                    respond(client, 502, "Bad Gateway"); return
                }
                val newHead = buildString {
                    append("$method $path $version\r\n")
                    lines.drop(1).filter { it.isNotEmpty() && !isHopHeader(it) }
                        .forEach { append(it).append("\r\n") }
                    append("Connection: close\r\n\r\n")
                }
                val bytes = newHead.toByteArray(Charsets.ISO_8859_1)
                upstream.socket.getOutputStream().apply {
                    write(bytes)
                    flush()
                }
                session.link.add(bytes.size.toLong(), upstream.viaCellular)
                server.relay(session, input, upstream)
            } else {
                respondPage(client, "200 OK", pages.status)
            }
        } finally {
            upstream?.let { server.closeQuietly(it.socket); session.untrack(it.socket) }
        }
    }

    private fun readHead(input: InputStream): String? {
        val out = ByteArrayOutputStream(1024)
        var last = 0
        while (out.size() < MAX_HEAD_BYTES) {
            val b = input.read()
            if (b < 0) return null
            out.write(b)
            last = (last shl 8) or b
            if (last == 0x0D0A0D0A) return out.toString(Charsets.ISO_8859_1.name()).trimEnd()
        }
        return null
    }

    private fun splitHostPort(target: String, defaultPort: Int): Pair<String, Int>? {
        if (target.startsWith("[")) {
            val end = target.indexOf(']')
            if (end < 0) return null
            val host = target.substring(1, end)
            val port = target.substring(end + 1).removePrefix(":").toIntOrNull() ?: defaultPort
            return host to port
        }
        val idx = target.lastIndexOf(':')
        if (idx < 0) return target to defaultPort
        val port = target.substring(idx + 1).toIntOrNull() ?: return null
        return target.substring(0, idx) to port
    }

    private fun isHopHeader(line: String): Boolean {
        val name = line.substringBefore(':').trim().lowercase()
        return name == "proxy-connection" || name == "proxy-authorization" ||
            name == "connection" || name == "keep-alive"
    }

    private fun respond(client: Socket, code: Int, reason: String) {
        try {
            client.getOutputStream().apply {
                write("HTTP/1.1 $code $reason\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
                flush()
            }
        } catch (e: IOException) {
        }
    }

    private fun respondPage(client: Socket, status: String, page: ProxyPage) {
        val body = """
            <!doctype html><html lang="ko"><head><meta charset="utf-8">
            <meta name="viewport" content="width=device-width,initial-scale=1">
            <title>DirectBridge</title></head>
            <body style="font-family:-apple-system,sans-serif;padding:24px;line-height:1.5">
            <h2>${escapeHtml(page.title)}</h2>
            <p>${escapeHtml(page.body)}</p>
            </body></html>
        """.trimIndent().toByteArray(Charsets.UTF_8)
        try {
            client.getOutputStream().apply {
                write(("HTTP/1.1 $status\r\nContent-Type: text/html; charset=utf-8\r\n" +
                    "Content-Length: ${body.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.ISO_8859_1))
                write(body)
                flush()
            }
        } catch (e: IOException) {
        }
    }

    private fun escapeHtml(text: String) =
        text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

    companion object {
        private const val HEAD_TIMEOUT_MS = 30_000
        private const val MAX_HEAD_BYTES = 64 * 1024
    }
}
