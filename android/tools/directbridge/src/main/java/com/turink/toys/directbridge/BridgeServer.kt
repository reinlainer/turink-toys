package com.turink.toys.directbridge

import java.io.BufferedInputStream
import java.net.Socket

/**
 * 폰 앱의 프록시 서버. 한 포트(8282)에서 HTTP 프록시와 SOCKS5를 함께 받는다.
 * 연결의 첫 바이트로 구분한다: SOCKS5는 항상 버전 5(0x05)로 시작하고, HTTP 요청은
 * GET·CONNECT 같은 영문 대문자로 시작하므로 겹치지 않는다.
 * iPad처럼 Wi-Fi 설정에 프록시를 넣는 기기는 HTTP로, Mac의 프록시 터널(tun2socks)은 SOCKS5로 붙는다.
 */
class BridgeServer(
    port: Int,
    pages: ProxyPages,
    internet: () -> InternetSource = { BridgeState.state.value.internet },
    clientAddress: (Socket) -> String? = ::remoteAddress,
) : RelayServer(port, "bridge", internet, clientAddress) {
    private val http = HttpProxyHandler(this, pages)
    private val socks = Socks5Handler(this)

    override fun serve(session: Session, input: BufferedInputStream) {
        session.client.soTimeout = FIRST_BYTE_TIMEOUT_MS
        input.mark(1)
        val first = input.read()
        if (first < 0) return
        input.reset()
        if (first == SOCKS_VERSION) socks.serve(session, input) else http.serve(session, input)
    }

    companion object {
        private const val SOCKS_VERSION = 5
        private const val FIRST_BYTE_TIMEOUT_MS = 30_000
    }
}
