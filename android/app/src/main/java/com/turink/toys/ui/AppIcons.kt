package com.turink.toys.ui

import com.turink.toys.core.strokeIcon

/** 셸 화면에만 쓰는 선 아이콘(24 격자). 공통 아이콘은 core ShellIcons에 있다. */
object AppIcons {
    val Toolbox = strokeIcon("toolbox", "M9 8V7a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1 M5 8h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z M3 13h18 M11 12h2v2h-2z", 1.9f)
    val Moon = strokeIcon("moon", "M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z")
    val Globe = strokeIcon("globe", "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c2.5 2.5 3.8 5.5 3.8 9s-1.3 6.5-3.8 9c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z", 1.8f)
    val Bell = strokeIcon("bell", "M6 16v-5a6 6 0 0 1 12 0v5l1.5 2h-15z M10 21h4")
    val External = strokeIcon("external", "M14 4h6v6 M20 4l-9 9 M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4", 1.9f)
    val Download = strokeIcon("download", "M12 4v11 M7.5 11l4.5 4.5 4.5-4.5 M5 20h14", 1.9f)
    val Close = strokeIcon("close", "M6 6l12 12 M18 6L6 18")
}
