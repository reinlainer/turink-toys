package com.turink.toys.directbridge

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import com.turink.toys.core.ShellIcons
import com.turink.toys.core.SmallIcon
import com.turink.toys.core.fill
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/** 오늘 사용량. 공유가 꺼져 있어도 저장한 기록을 읽고, 화면을 켜 둔 채 자정을 넘기면 새 날로 바꾼다. */
@Composable
fun rememberUsageToday(): State<UsageToday?> {
    val context = LocalContext.current
    val ledger = remember { UsageBook.get(context) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                withContext(Dispatchers.IO) { usingStorage { ledger.refresh() } }
                delay(DAY_CHECK_MS)
            }
        }
    }
    return ledger.today.collectAsStateWithLifecycle()
}

/** 공유 화면의 카드: 오늘 합계와 시간별 작은 막대. 누르면 사용량 페이지를 연다. */
@Composable
fun UsageCard(today: UsageToday, onOpen: () -> Unit) {
    val c = LocalBridgeColors.current
    val total = today.total
    BridgeCard(Modifier.clickable(role = Role.Button, onClick = onOpen)) {
        Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 8.dp, bottom = 12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(stringResource(R.string.db_usage_card_title), color = c.sub, fontSize = 13.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                SmallIcon(ShellIcons.ChevronRight, c.sub, 18.dp)
            }
            Spacer(Modifier.height(4.dp))
            Text(SizeText.short(total.total), color = c.text, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            if (total.isEmpty) {
                Text(stringResource(R.string.db_usage_card_empty), color = c.sub, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp))
            } else {
                Legend(total, Modifier.padding(top = 4.dp))
            }
            Spacer(Modifier.height(14.dp))
            MiniUsageBars(today.hours, Modifier.fillMaxWidth().height(44.dp))
        }
    }
}

/** 기간 하나를 읽은 결과. 기간과 값을 함께 바꿔, 새 기간의 제목에 앞 기간의 막대가 보이지 않게 한다. */
private class UsageView(
    val query: UsageQuery,
    val today: LocalDate,
    val zone: ZoneId,
    val rows: List<UsageRow>,
    val first: LocalDate?,
    val devices: Map<String, UsageDevice>,
) {
    val byDevice = UsageSeries.byDevice(rows)
}

private data class UsageQuery(val daily: Boolean, val days: Int, val daysBack: Int)

private fun UsageLedger.view(query: UsageQuery, today: LocalDate): UsageView {
    val zone = ZoneId.systemDefault()
    val last = if (query.daily) today else today.minusDays(query.daysBack.toLong())
    val from = if (query.daily) last.minusDays(query.days - 1L) else last
    return UsageView(query, today, zone, read(from, last.plusDays(1), zone), firstDate(), devices())
}

/** 사용량 페이지. 시간별과 일별, 전체와 기기별로 본다. */
@Composable
fun UsagePage() {
    val context = LocalContext.current
    val ledger = remember { UsageBook.get(context) }
    // 날짜가 바뀌는지 지켜보게만 한다. 여기서 값을 읽으면 1초마다 페이지 전체를 다시 그린다.
    rememberUsageToday()
    val owner = LocalLifecycleOwner.current
    var daily by rememberSaveable { mutableStateOf(false) }
    var days by rememberSaveable { mutableIntStateOf(WEEK) }
    var daysBack by rememberSaveable { mutableIntStateOf(0) }
    var device by rememberSaveable { mutableStateOf<String?>(null) }
    var selected by remember(daily, days, daysBack, device) { mutableStateOf<Int?>(null) }
    val query = UsageQuery(daily, days, daysBack)
    val view by produceState<UsageView?>(null, query) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            ledger.today.collect { now ->
                val date = now?.date ?: return@collect
                withContext(Dispatchers.IO) { usingStorage { ledger.view(query, date) } }?.let { value = it }
                // 공유 중에는 오늘 사용량이 1초마다 바뀐다. 기간 전체를 그만큼 자주 다시 읽지는 않는다.
                delay(RELOAD_MS)
            }
        }
    }

    BridgeTheme {
        BridgePage {
            val shown = view
            when {
                shown == null -> Unit
                shown.first == null -> EmptyUsage()
                else -> {
                    val names = usageNames(shown.devices)
                    Segmented(listOf(stringResource(R.string.db_usage_hourly), stringResource(R.string.db_usage_daily)), if (daily) 1 else 0, LocalBridgeColors.current.divider) { daily = it == 1 }
                    val byDevice = shown.byDevice
                    val choices = byDevice.map { it.first }.let { keys -> if (device == null || device in keys) keys else keys + device!! }
                    if (choices.size > 1 || device != null) DeviceChips(choices, names, device) { device = it }
                    ChartCard(
                        shown, device, selected, onSelect = { selected = it },
                        onDays = { days = it }, onMove = { daysBack = (daysBack + it).coerceAtLeast(0) },
                    )
                    val key = device
                    if (key == null) {
                        if (byDevice.isNotEmpty()) DeviceTotals(byDevice, shown.devices, names) { device = it }
                    } else if (key == UsageLedger.UNKNOWN) {
                        NoteBox(AnnotatedString(stringResource(R.string.db_usage_unknown_note)), LocalBridgeColors.current.card, LocalBridgeColors.current.sub)
                    } else {
                        BridgeCard { LimitSetting(key, Modifier.padding(horizontal = 20.dp, vertical = 4.dp)) }
                    }
                    Text(
                        stringResource(R.string.db_usage_note), color = LocalBridgeColors.current.sub, fontSize = 12.5.sp, lineHeight = 18.sp,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    )
                    Spacer(Modifier.height(16.dp))
                }
            }
        }
    }
}

@Composable
private fun EmptyUsage() {
    val c = LocalBridgeColors.current
    Column(Modifier.fillMaxWidth().padding(horizontal = 28.dp, vertical = 72.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(64.dp).clip(RoundedCornerShape(20.dp)).background(c.tint), contentAlignment = Alignment.Center) {
            SmallIcon(BridgeIcons.Bars, c.onTint, 30.dp)
        }
        Spacer(Modifier.height(18.dp))
        Text(stringResource(R.string.db_usage_empty_title), color = c.text, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(6.dp))
        Text(stringResource(R.string.db_usage_empty_body), color = c.sub, fontSize = 14.sp, lineHeight = 21.sp, textAlign = TextAlign.Center)
    }
}

/** 기간 고르기, 합계(막대를 고르면 그 칸의 값), 막대그래프. */
@Composable
private fun ChartCard(view: UsageView, device: String?, selected: Int?, onSelect: (Int?) -> Unit, onDays: (Int) -> Unit, onMove: (Int) -> Unit) {
    val c = LocalBridgeColors.current
    val text = rememberUsageText()
    val q = view.query
    val date = view.today.minusDays(q.daysBack.toLong())
    val values = remember(view, device) {
        if (q.daily) UsageSeries.daily(view.rows, view.today, q.days, view.zone, device) else UsageSeries.hourly(view.rows, date, view.zone, device)
    }
    fun dayOf(i: Int) = view.today.minusDays(q.days - 1L - i)
    val hourRange = stringResource(R.string.db_usage_hour_range)
    fun slotName(i: Int) = if (q.daily) text.day(dayOf(i)) else hourRange.fill("from" to i, "to" to i + 1)
    val total = values.fold(Traffic(), Traffic::plus)
    val picked = selected?.takeIf { it in values.indices }
    val shown = picked?.let { values[it] } ?: total
    BridgeCard {
        if (q.daily) {
            Row(Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ChoiceChip(stringResource(R.string.db_usage_week), q.days == WEEK) { onDays(WEEK) }
                ChoiceChip(stringResource(R.string.db_usage_month), q.days == MONTH) { onDays(MONTH) }
            }
        } else {
            DayMover(
                when (q.daysBack) {
                    0 -> stringResource(R.string.db_usage_today)
                    1 -> stringResource(R.string.db_usage_yesterday)
                    else -> null
                },
                text.day(date), canGoBack = view.first?.let { date > it } == true, canGoForward = q.daysBack > 0, onMove,
            )
        }
        Column(Modifier.padding(start = 20.dp, end = 20.dp, top = 12.dp)) {
            val label = when {
                picked != null -> slotName(picked)
                q.daily -> stringResource(R.string.db_usage_days_total).fill("n" to q.days)
                else -> stringResource(R.string.db_usage_day_total)
            }
            Text(label, color = c.sub, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            Text(SizeText.short(shown.total), color = c.text, fontSize = 30.sp, fontWeight = FontWeight.Bold)
            Legend(shown, Modifier.padding(top = 4.dp))
        }
        val labels = if (q.daily) {
            if (q.days == WEEK) values.indices.associateWith { text.weekday(dayOf(it)) }
            else values.indices.filter { (values.lastIndex - it) % 7 == 0 }.associateWith { text.shortDate(dayOf(it)) }
        } else {
            val tick = stringResource(R.string.db_usage_hour_tick)
            listOf(0, 6, 12, 18).associateWith { tick.fill("hour" to it) }
        }
        val none = stringResource(R.string.db_usage_none)
        Box(Modifier.padding(start = 20.dp, end = 16.dp, top = 14.dp, bottom = 10.dp)) {
            UsageBars(
                values, period = q to device, labels = labels, selected = picked, onSelect = onSelect,
                describe = { i -> "${slotName(i)}, ${if (values[i].isEmpty) none else SizeText.short(values[i].total)}" },
                modifier = Modifier.fillMaxWidth().height(206.dp),
            )
            if (total.isEmpty) {
                Text(none, color = c.sub, fontSize = 13.5.sp, modifier = Modifier.align(Alignment.Center).padding(end = 50.dp, bottom = 24.dp).background(c.card).padding(8.dp))
            }
        }
    }
}

@Composable
private fun DayMover(relative: String?, day: String, canGoBack: Boolean, canGoForward: Boolean, onMove: (Int) -> Unit) {
    val c = LocalBridgeColors.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        IconButton({ onMove(1) }, enabled = canGoBack) {
            Icon(ShellIcons.ChevronRight, stringResource(R.string.db_usage_prev), Modifier.size(20.dp).rotate(180f), tint = if (canGoBack) c.text else c.disabled)
        }
        Text(
            if (relative == null) day else "$relative · $day", color = c.text, fontSize = 15.sp, fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.Center, modifier = Modifier.weight(1f),
        )
        IconButton({ onMove(-1) }, enabled = canGoForward) {
            Icon(ShellIcons.ChevronRight, stringResource(R.string.db_usage_next), Modifier.size(20.dp), tint = if (canGoForward) c.text else c.disabled)
        }
    }
}

/** 기기별 합계. 막대는 가장 많이 쓴 기기를 기준으로 한 길이다. 누르면 그 기기의 그래프를 본다. */
@Composable
private fun DeviceTotals(totals: List<Pair<String, Traffic>>, devices: Map<String, UsageDevice>, names: (String) -> String, onOpen: (String) -> Unit) {
    val c = LocalBridgeColors.current
    val most = totals.maxOf { it.second.total }
    BridgeCard {
        SectionHeader(stringResource(R.string.db_usage_devices))
        totals.forEachIndexed { i, (key, traffic) ->
            if (i > 0) RowDivider(start = 70.dp)
            Row(
                Modifier.fillMaxWidth().clickable { onOpen(key) }.padding(start = 20.dp, end = 20.dp, top = 10.dp, bottom = 12.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Box(Modifier.size(36.dp).clip(RoundedCornerShape(11.dp)).background(if (key == UsageLedger.UNKNOWN) c.segment else c.tint), contentAlignment = Alignment.Center) {
                    SmallIcon((devices[key]?.kind ?: DeviceKind.OTHER).icon(), if (key == UsageLedger.UNKNOWN) c.sub else c.onTint, 20.dp)
                }
                Column(Modifier.weight(1f)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(names(key), color = c.text, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        Text(SizeText.short(traffic.total), color = c.text, fontSize = 14.5.sp, fontWeight = FontWeight.SemiBold)
                    }
                    Spacer(Modifier.height(7.dp))
                    SplitBar(traffic, traffic.total.toFloat() / most)
                }
            }
        }
    }
}

@Composable
private fun SplitBar(t: Traffic, share: Float) {
    val c = LocalBridgeColors.current
    // 아주 짧은 막대는 틈이 막대보다 눈에 띄므로 붙여 그린다.
    val gap = if (share < 0.05f) 0.dp else 2.dp
    Row(Modifier.fillMaxWidth(share.coerceIn(0.02f, 1f)).height(6.dp).clip(CircleShape), horizontalArrangement = Arrangement.spacedBy(gap)) {
        if (t.cellular > 0) Box(Modifier.weight(t.cellular.toFloat()).fillMaxHeight().background(c.usageCellular))
        if (t.other > 0) Box(Modifier.weight(t.other.toFloat()).fillMaxHeight().background(c.usageOther))
    }
}

/** 두 종류의 색과 양. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun Legend(t: Traffic, modifier: Modifier = Modifier) {
    val c = LocalBridgeColors.current
    FlowRow(modifier, horizontalArrangement = Arrangement.spacedBy(14.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        LegendItem(c.usageCellular, stringResource(R.string.db_usage_cellular), t.cellular)
        LegendItem(c.usageOther, stringResource(R.string.db_usage_other), t.other)
    }
}

@Composable
private fun LegendItem(color: Color, label: String, bytes: Long) {
    val c = LocalBridgeColors.current
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(color))
        Text(label, color = c.sub, fontSize = 12.5.sp)
        Text(SizeText.short(bytes), color = c.text, fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun DeviceChips(keys: List<String>, names: (String) -> String, selected: String?, onSelect: (String?) -> Unit) {
    val background = LocalBridgeColors.current.card
    val chosen = remember { BringIntoViewRequester() }
    // 아래 기기 목록에서 골랐을 때도 무엇을 보고 있는지 알 수 있게 고른 단추를 화면 안으로 옮긴다.
    LaunchedEffect(selected) { if (selected != null) chosen.bringIntoView() }
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ChoiceChip(stringResource(R.string.db_usage_all), selected == null, background = background) { onSelect(null) }
        keys.forEach { key ->
            ChoiceChip(names(key), selected == key, if (selected == key) Modifier.bringIntoViewRequester(chosen) else Modifier, background) { onSelect(key) }
        }
    }
}

/** 기록에 남은 기기의 이름. 붙인 이름, 마지막으로 찾은 이름 순이고, 둘 다 없으면 주소의 끝을 붙여 구분한다. */
@Composable
private fun usageNames(devices: Map<String, UsageDevice>): (String) -> String {
    val context = LocalContext.current
    val aliases by remember { DeviceNames.get(context) }.aliases.collectAsStateWithLifecycle()
    val unknown = stringResource(R.string.db_usage_unknown)
    val new = stringResource(R.string.db_devices_new)
    return { key ->
        if (key == UsageLedger.UNKNOWN) unknown
        else aliases[key] ?: devices[key]?.name ?: "$new (${key.substringAfter(':').takeLast(if (key.startsWith(ConnectedDevice.KEY_IP)) 15 else 5)})"
    }
}

/** 날짜의 표기. 앱 언어의 어순을 따른다. */
private class UsageText(locale: Locale) {
    private fun format(skeleton: String, locale: Locale) =
        DateTimeFormatter.ofPattern(android.text.format.DateFormat.getBestDateTimePattern(locale, skeleton), locale)

    private val day = format("MMMdE", locale)
    private val weekday = DateTimeFormatter.ofPattern("E", locale)
    private val short = format("Md", locale)

    fun day(date: LocalDate): String = day.format(date)
    fun weekday(date: LocalDate): String = weekday.format(date)
    fun shortDate(date: LocalDate): String = short.format(date)
}

@Composable
private fun rememberUsageText(): UsageText {
    val locale = LocalConfiguration.current.locales[0]
    return remember(locale) { UsageText(locale) }
}

private const val WEEK = 7
private const val MONTH = 30
private const val DAY_CHECK_MS = 10_000L
private const val RELOAD_MS = 2_000L
