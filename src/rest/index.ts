/**
 * 休息模式：自动时段按本地时间推导，会话输入栏的开关可手动开启或提前结束休息。
 *
 * - 自动休息：每天 [restCloseTime, 下一次 restRecoverTime) 生效，不依赖定时器；
 * - 手动休息：点击开关后生效到下一次恢复时间（manualUntil）；
 * - 提前结束：若当前正处于自动时段，手动结束后把该时段抑制到恢复时间（autoSuppressedUntil），
 *   避免下一次切换时间到达前又重新进入自动休息。
 *
 * 两个手动状态写入 rest-state.json，DSH 重启后仍保留到各自时间点。
 */
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { GrillConfig } from '../config.js'
import { autoRestUntil, isAutoResting, isManualResting, nextClockOccurrence } from './time.js'

/** 当前休息状态：供提示词、门禁、设置页与输入栏按钮读取。 */
export interface RestStatus {
  /** 当前是否处于休息：自动生效或手动生效。 */
  active: boolean
  /** 生效原因：手动优先。 */
  reason: 'auto' | 'manual' | null
  /** 插件总开关开启且启用了休息模式。 */
  restEnabled: boolean
  pluginEnabled: boolean
  /** 当前休息结束时间；未休息时为 null。 */
  until: number | null
  /** 下一次休息状态切换时间：休息中为 until，否则为下一次自动关闭时间。 */
  nextTransition: number | null
  /** 下一次到达恢复时间的时间。 */
  nextRecovery: number | null
  /** 下一次自动关闭时间；自动时间表无效（关闭时间等于恢复时间）时为 null。 */
  nextAutoClose: number | null
  /** 当前手动休息的结束时间；仅手动生效时有值。 */
  manualUntil: number | null
  /** 自动时段当前是否生效（未被提前结束）。 */
  autoActive: boolean
  /** 自动时段是否被手动提前结束，且抑制期未结束。 */
  autoSuppressed: boolean
  autoSuppressedUntil: number | null
  now: number
}

export interface RestModeServiceOptions {
  config: () => GrillConfig
  /** 休息状态文件；测试可省略以使用纯内存状态。 */
  stateFile?: string
  now?: () => number
  logger?: { warn(message: string): void }
}

interface RestStateFile {
  manualUntil?: unknown
  autoSuppressedUntil?: unknown
}

function codedError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code })
}

/** 状态文件里的时间戳只接受有限正数；其他值视作无效。 */
function readTimestamp(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

export class RestModeService {
  private manualUntil: number | null = null
  private autoSuppressedUntil: number | null = null
  private readonly now: () => number

  constructor(private readonly options: RestModeServiceOptions) {
    this.now = options.now ?? Date.now
    this.loadState()
    this.pruneDeadState()
  }

  private get config(): GrillConfig {
    return this.options.config()
  }

  private loadState(): void {
    const file = this.options.stateFile
    if (!file) return
    try {
      const data = JSON.parse(readFileSync(file, 'utf8')) as RestStateFile | null
      this.manualUntil = readTimestamp(data?.manualUntil)
      this.autoSuppressedUntil = readTimestamp(data?.autoSuppressedUntil)
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code !== 'ENOENT') {
        this.options.logger?.warn(
          `[grill-first] 读取休息状态失败：${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
  }

  private writeState(manualUntil: number | null, autoSuppressedUntil: number | null): void {
    const file = this.options.stateFile
    if (!file) return
    const temp = `${file}.${process.pid}.${randomUUID()}.tmp`
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(
        temp,
        `${JSON.stringify({ manualUntil, autoSuppressedUntil }, null, 2)}\n`,
        'utf8',
      )
      renameSync(temp, file)
    } catch (error) {
      try { unlinkSync(temp) } catch { /* 清理失败不覆盖原始错误 */ }
      throw codedError(
        'REST_STATE_WRITE_FAILED',
        `无法保存休息状态：${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  private updateState(manualUntil: number | null, autoSuppressedUntil: number | null): void {
    this.writeState(manualUntil, autoSuppressedUntil)
    this.manualUntil = manualUntil
    this.autoSuppressedUntil = autoSuppressedUntil
  }

  /** 插件重新装载时：清掉已过期、或当前配置已不允许的状态；写盘失败只记录，不阻断启动。 */
  private pruneDeadState(): void {
    const config = this.config
    const now = this.now()
    let manual = this.manualUntil
    let suppressed = this.autoSuppressedUntil
    if (!config.enabled || !config.restEnabled) {
      manual = null
      suppressed = null
    } else {
      if (!isManualResting(now, manual)) manual = null
      if (!isManualResting(now, suppressed)) suppressed = null
    }
    if (manual === this.manualUntil && suppressed === this.autoSuppressedUntil) return
    try {
      this.updateState(manual, suppressed)
    } catch (error) {
      this.options.logger?.warn(
        `[grill-first] 清理过期休息状态失败：${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  /** 当前休息状态；自动时段按当前时间推导，因此恢复时间到达后自动失效。 */
  status(nowMs: number = this.now()): RestStatus {
    const config = this.config
    const pluginEnabled = config.enabled
    const restEnabled = pluginEnabled && config.restEnabled
    if (!restEnabled) {
      return {
        active: false, reason: null, restEnabled: false, pluginEnabled,
        until: null, nextTransition: null, nextRecovery: null, nextAutoClose: null,
        manualUntil: null, autoActive: false, autoSuppressed: false, autoSuppressedUntil: null,
        now: nowMs,
      }
    }
    const autoScheduleValid = config.restCloseTime !== config.restRecoverTime
    const autoWindowActive = autoScheduleValid
      && isAutoResting(nowMs, config.restCloseTime, config.restRecoverTime)
    const autoSuppressed = autoWindowActive
      && typeof this.autoSuppressedUntil === 'number'
      && this.autoSuppressedUntil > nowMs
    const autoActive = autoWindowActive && !autoSuppressed
    const manualActive = isManualResting(nowMs, this.manualUntil)
    const active = manualActive || autoActive

    const autoUntil = autoWindowActive
      ? autoRestUntil(nowMs, config.restCloseTime, config.restRecoverTime)
      : null
    let until: number | null = null
    if (manualActive) until = this.manualUntil
    if (autoActive && autoUntil !== null) until = until === null ? autoUntil : Math.max(until, autoUntil)

    const nextAutoClose = autoScheduleValid
      ? nextClockOccurrence(nowMs, config.restCloseTime)
      : null
    const nextRecovery = nextClockOccurrence(nowMs, config.restRecoverTime)
    return {
      active,
      reason: manualActive ? 'manual' : autoActive ? 'auto' : null,
      restEnabled: true,
      pluginEnabled,
      until,
      nextTransition: active ? until : nextAutoClose,
      nextRecovery,
      nextAutoClose,
      manualUntil: manualActive ? this.manualUntil : null,
      autoActive,
      autoSuppressed,
      autoSuppressedUntil: autoSuppressed ? this.autoSuppressedUntil : null,
      now: nowMs,
    }
  }

  /** 是否处于休息模式（提示词、门禁与工具即时查询）。 */
  isResting(nowMs: number = this.now()): boolean {
    return this.status(nowMs).active
  }

  /**
   * 会话输入栏开关：
   * - 未休息 → 手动休息到下一次恢复时间；
   * - 休息中 → 提前结束；若当前处于自动时段，则把该时段抑制到恢复时间。
   */
  toggle(nowMs: number = this.now()): RestStatus {
    const config = this.config
    if (!config.enabled) throw codedError('PLUGIN_DISABLED', '插件总开关已关闭，无法切换休息模式。')
    if (!config.restEnabled) throw codedError('REST_DISABLED', '休息模式尚未启用，请先在设置页开启。')
    const current = this.status(nowMs)
    if (current.active) {
      let suppressed = this.autoSuppressedUntil
      const inAutoWindow = current.autoActive || current.autoSuppressed
      if (inAutoWindow) {
        if (!(typeof suppressed === 'number' && Number.isFinite(suppressed) && suppressed > nowMs)) {
          suppressed = nextClockOccurrence(nowMs, config.restRecoverTime)
        }
      } else {
        suppressed = null
      }
      this.updateState(null, suppressed)
      return this.status(nowMs)
    }
    const until = nextClockOccurrence(nowMs, config.restRecoverTime)
    if (until === null) throw codedError('INVALID_RECOVER_TIME', '恢复时间无效，请设置 HH:mm 格式的时间。')
    this.updateState(until, null)
    return this.status(nowMs)
  }
}
