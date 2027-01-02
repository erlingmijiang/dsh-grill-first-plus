/**
 * 休息模式的时间计算：全部按宿主进程本地时区解释 HH:mm。
 * 纯函数，便于注入固定时间做单测；不读写磁盘、不依赖 Cordis。
 */

const CLOCK_TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/

/** 把 HH:mm / H:mm 解析成当天分钟数；非法返回 null。 */
export function clockTimeToMinutes(value: unknown): number | null {
  if (typeof value !== 'string') return null
  const match = CLOCK_TIME_RE.exec(value.trim())
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

/** 归一化为 HH:mm；非法值退回 fallback。 */
export function normalizeClockTime(value: unknown, fallback: string): string {
  const minutes = clockTimeToMinutes(value)
  if (minutes === null) return fallback
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

function localTimeAt(nowMs: number, minutes: number, dayOffset = 0): number {
  const now = new Date(nowMs)
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    Math.floor(minutes / 60),
    minutes % 60,
    0,
    0,
  ).getTime()
}

/** 严格晚于 nowMs 的下一次本地 HH:mm；非法时间返回 null。 */
export function nextClockOccurrence(nowMs: number, time: string): number | null {
  const minutes = clockTimeToMinutes(time)
  if (minutes === null) return null
  const today = localTimeAt(nowMs, minutes)
  if (today > nowMs) return today
  return localTimeAt(nowMs, minutes, 1)
}

/**
 * 自动休息是否处于 [关闭时间, 下一次恢复时间) 窗口内。
 * 关闭时间等于恢复时间时永不生效（设置页也会拒绝 auto 下两者相同）。
 */
export function isAutoResting(nowMs: number, closeTime: string, recoverTime: string): boolean {
  const close = clockTimeToMinutes(closeTime)
  const recover = clockTimeToMinutes(recoverTime)
  if (close === null || recover === null || close === recover) return false
  const todayClose = localTimeAt(nowMs, close)
  const todayRecover = localTimeAt(nowMs, recover)
  if (close < recover) return nowMs >= todayClose && nowMs < todayRecover
  return nowMs >= todayClose || nowMs < todayRecover
}

/** 自动模式下当前休息时段的结束时间；不在休息中返回 null。 */
export function autoRestUntil(nowMs: number, closeTime: string, recoverTime: string): number | null {
  if (!isAutoResting(nowMs, closeTime, recoverTime)) return null
  return nextClockOccurrence(nowMs, recoverTime)
}

/** 自动模式下下一次状态切换时间：休息中为恢复时间，否则为关闭时间。 */
export function nextAutoTransition(nowMs: number, closeTime: string, recoverTime: string): number | null {
  const close = clockTimeToMinutes(closeTime)
  const recover = clockTimeToMinutes(recoverTime)
  if (close === null || recover === null || close === recover) return null
  if (isAutoResting(nowMs, closeTime, recoverTime)) return nextClockOccurrence(nowMs, recoverTime)
  return nextClockOccurrence(nowMs, closeTime)
}

/** 手动休息是否仍处于激活期。 */
export function isManualResting(nowMs: number, manualUntil: number | null | undefined): boolean {
  return typeof manualUntil === 'number' && Number.isFinite(manualUntil) && manualUntil > nowMs
}

/** 供提示词/状态展示的本地日期时间，例如 `12月31日 07:00`。 */
export function formatLocalDateTime(epochMs: number): string {
  const date = new Date(epochMs)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getMonth() + 1}月${date.getDate()}日 ${pad(date.getHours())}:${pad(date.getMinutes())}`
}
