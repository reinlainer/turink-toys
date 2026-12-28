package com.turink.toys.update

/** 새 버전을 확인한 결과. 아직 확인한 적이 없으면 [result]가 null이다. */
data class UpdateCheck(val checking: Boolean = false, val result: Result? = null) {

    sealed interface Result {
        data object Latest : Result
        data class Available(val info: UpdateInfo) : Result
        data object Failed : Result
    }

    val available: UpdateInfo? get() = (result as? Result.Available)?.info

    /** 이미 찾은 새 버전은 다음 확인이 실패해도 그대로 둔다. */
    fun failed(): UpdateCheck = UpdateCheck(result = if (result is Result.Available) result else Result.Failed)
}
