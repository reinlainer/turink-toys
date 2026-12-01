package com.turink.toys.neuroreson

import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.turink.toys.core.LocalShellColors
import com.turink.toys.core.Panel

/** 이용 약관. 웰니스 보조 앱이며 의료기기가 아님을 밝히는 조항(제4조, 제8조)을 포함한다. */
@Composable
fun TermsContent() {
    val shell = LocalShellColors.current
    ScrollPage(Modifier.padding(horizontal = 16.dp)) {
        Panel {
            Text(
                stringResource(R.string.nr_terms_body),
                color = shell.ink2,
                style = TextStyle(fontSize = 14.sp, lineHeight = 22.sp),
                modifier = Modifier.padding(20.dp),
            )
        }
    }
}
