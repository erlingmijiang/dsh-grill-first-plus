/**
 * 休息模式的时间计算：全部按宿主进程本地时区解释 HH:mm。
 * 纯函数，便于注入固定时间做单测；不读写磁盘、不依赖 Cordis。
 */
/** 把 HH:mm / H:mm 解析成当天分钟数；非法返回 null。 */
export declare function clockTimeToMinutes(value: unknown): number | null;
/** 归一化为 HH:mm；非法值退回 fallback。 */
export declare function normalizeClockTime(value: unknown, fallback: string): string;
/** 严格晚于 nowMs 的下一次本地 HH:mm；非法时间返回 null。 */
export declare function nextClockOccurrence(nowMs: number, time: string): number | null;
/**
 * 自动休息是否处于 [关闭时间, 下一次恢复时间) 窗口内。
 * 关闭时间等于恢复时间时永不生效（设置页也会拒绝 auto 下两者相同）。
 */
export declare function isAutoResting(nowMs: number, closeTime: string, recoverTime: string): boolean;
/** 自动模式下当前休息时段的结束时间；不在休息中返回 null。 */
export declare function autoRestUntil(nowMs: number, closeTime: string, recoverTime: string): number | null;
/** 自动模式下下一次状态切换时间：休息中为恢复时间，否则为关闭时间。 */
export declare function nextAutoTransition(nowMs: number, closeTime: string, recoverTime: string): number | null;
/** 手动休息是否仍处于激活期。 */
export declare function isManualResting(nowMs: number, manualUntil: number | null | undefined): boolean;
/** 供提示词/状态展示的本地日期时间，例如 `12月31日 07:00`。 */
export declare function formatLocalDateTime(epochMs: number): string;
