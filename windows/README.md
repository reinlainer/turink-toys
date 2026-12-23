# DirectBridge for Windows

Windows PC가 DirectBridge 폰의 Wi-Fi Direct 네트워크에 연결되면, PC의 인터넷 통신을 폰의 SOCKS5(192.168.49.1:8282)로 보내고 연결이 끊기면 원래대로 되돌립니다. 프록시 설정 없이 브라우저, 터미널 도구, 일반 앱이 모두 폰의 인터넷을 씁니다.

폰에는 [Turink Toys 안드로이드 앱](../android/)의 DirectBridge가 필요합니다. 이 프로그램은 macOS 앱의 프록시 터널([`packages/core/src/tasks/tunnel/`](../packages/core/src/tasks/tunnel/))을 윈도우로 포팅한 것입니다.

## 설치

```powershell
cd DirectBridge
powershell -ExecutionPolicy Bypass -File prepare.ps1   # tun2socks, Wintun, Pretendard를 받아 SHA-256 확인
.\directbridge.cmd install                            # 관리자 승인 한 번
```

설치한 뒤에는 로그인할 때 자동으로 실행됩니다. 폰 Wi-Fi에 연결하는 것만으로 켜지고, 벗어나면 꺼집니다. 작업 표시줄의 아이콘이나 시작 메뉴의 「DirectBridge」에서 상태를 보고 설정을 바꿉니다.

## 구성

| 파일 | 역할 |
|:---|:---|
| `agent.ps1` | 관리자 권한으로 상주하며 1초마다 판단한다. 폰 네트워크와 응답을 확인하고 tun2socks, 경로, DNS를 켜고 끈다 |
| `routes.ps1` | 경로 표를 읽고 판단하는 순수 함수(폰 서브넷, 폰 게이트웨이, 다른 출구) |
| `common.ps1` | 설정·상태 파일, 주소 검사 |
| `tray.ps1`, `ui/*.xaml`, `strings.ko.json` | 트레이 아이콘, 상태 패널, 설정 창(WPF). 에이전트가 멈추면 다시 실행한다 |
| `directbridge.ps1`, `directbridge.cmd` | 명령줄(`status`, `on`, `off`, `target`, `exclude`, `install`, `uninstall`) |
| `install.ps1` | Program Files 설치, 데이터 폴더 권한, 로그인 시 예약 작업 2개(에이전트·트레이), 시작 메뉴 |
| `prepare.ps1` | 동봉할 외부 파일 내려받기와 검증 |
| `tests.ps1` | 기기를 건드리지 않는 판단 시험 |

## 동작 규칙

- 폰이 자기 주소를 Wi-Fi 기본 게이트웨이로 알려 주지만 폰은 프록시만 처리하므로, 이 기본 경로는 생기는 대로 지운다. 터널로 가지 않는 통신은 원래 출구(유선 등)로 나간다.
- 터널은 /3 경로 8개를 쓴다. 전체 VPN의 /1, Wi-Fi로 인터넷을 고정하는 /2보다 우선하고, /24·/32 경로(사내 대역, VPN의 호스트 경로, 폰 서브넷)보다는 넓다.
- 켜져 있는 동안 폰 쪽 인터페이스에 weak host send, 터널에 weak host receive를 켜 Wi-Fi 주소에 묶어 통신하는 프로그램도 터널을 탄다.
- 「터널 밖으로 보낼 주소」는 다른 출구가 있을 때 그쪽 게이트웨이로 보낸다. 회사망에서만 응답하는 보안 프로그램 관리 서버를 넣는다.
- 바꾼 것은 모두 `state.json`에 먼저 기록해, 비정상 종료 뒤 다음 실행이 되돌린다.
- 서명하지 않은 실행 파일은 Windows 11 스마트 앱 컨트롤이 막을 수 있어, 상주 프로그램은 PowerShell 스크립트로 두고 실행 파일은 공식 배포본 tun2socks와 Wintun만 쓴다.

## 알려진 한계

- 유선이 함께 연결된 Windows 11 x64 노트북에서 시험했다. Wi-Fi만 있는 PC, 절전 복귀, Windows 10, ARM64는 시험하지 않았다.
- IPv4만 터널로 보낸다. 유선 등 다른 네트워크가 IPv6 인터넷을 주면 IPv6 통신은 그쪽으로 나간다.
- 설정은 설치한 사용자만 바꿀 수 있다(여러 사용자가 쓰는 PC에서 다른 사용자가 트래픽 경로를 바꾸지 못하게).
- 에이전트와 트레이는 로그인한 동안 동작한다. 에이전트가 끝나면 트레이가 3초 안에 다시 실행한다(예약 작업의 재시작은 `conhost`가 종료 코드를 가려 쓰지 못한다).
- 코드 서명이 없다. 배포하려면 서명이 필요하다.

## 데이터

`%ProgramData%\DirectBridge`: `config.json`(설정, 사용자가 쓸 수 있는 유일한 파일), `status.json`, `state.json`, `directbridge.log`, `tun2socks.log`.

## 라이선스

tun2socks(MIT), Wintun(WireGuard 사전 빌드 바이너리 라이선스), Pretendard Std(SIL OFL 1.1, `fonts/OFL.txt`).
