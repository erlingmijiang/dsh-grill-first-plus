/** 休息模式：时间窗口、自动时段与手动开关、抑制状态、持久化与服务限制。 */
import { describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DEFAULT_CONFIG, type GrillConfig } from '../dist/config.js'
import { RestModeService } from '../dist/rest/index.js'
import {
  clockTimeToMinutes,
  isAutoResting,
  isManualResting,
  nextAutoTransition,
  nextClockOccurrence,
  normalizeClockTime,
} from '../dist/rest/time.js'

function at(year: number, month: number, day: number, hour: number, minute: number): number {
  return new Date(year, month - 1, day, hour, minute, 0, 0).getTime()
}

describe('休息模式时间计算', () => {
  it('解析与归一化 HH:mm', () => {
    expect(clockTimeToMinutes('23:59')).toBe(1439)
    expect(clockTimeToMinutes('7:05')).toBe(425)
    expect(clockTimeToMinutes('24:00')).toBeNull()
    expect(clockTimeToMinutes('abc')).toBeNull()
    expect(normalizeClockTime('7:05', '00:00')).toBe('07:05')
    expect(normalizeClockTime('bad', '23:00')).toBe('23:00')
  })

  it('自动模式跨午夜窗口按本地时间生效', () => {
    expect(isAutoResting(at(2027, 1, 2, 22, 59), '23:00', '07:00')).toBe(false)
    expect(isAutoResting(at(2027, 1, 2, 23, 0), '23:00', '07:00')).toBe(true)
    expect(isAutoResting(at(2027, 1, 3, 2, 0), '23:00', '07:00')).toBe(true)
    expect(isAutoResting(at(2027, 1, 3, 7, 0), '23:00', '07:00')).toBe(false)
    expect(isAutoResting(at(2027, 1, 3, 8, 0), '07:00', '23:00')).toBe(true)
    expect(isAutoResting(at(2027, 1, 3, 23, 0), '07:00', '23:00')).toBe(false)
  })

  it('关闭时间等于恢复时间时自动休息不生效', () => {
    expect(isAutoResting(at(2027, 1, 2, 12, 0), '23:00', '23:00')).toBe(false)
    expect(nextAutoTransition(at(2027, 1, 2, 12, 0), '23:00', '23:00')).toBeNull()
  })

  it('下一次恢复时间严格晚于当前时间', () => {
    expect(nextClockOccurrence(at(2027, 1, 2, 23, 30), '07:00')).toBe(at(2027, 1, 3, 7, 0))
    expect(nextClockOccurrence(at(2027, 1, 3, 2, 0), '07:00')).toBe(at(2027, 1, 3, 7, 0))
    expect(nextClockOccurrence(at(2027, 1, 3, 7, 0), '07:00')).toBe(at(2027, 1, 4, 7, 0))
  })

  it('自动模式下一次切换时间', () => {
    expect(nextAutoTransition(at(2027, 1, 2, 12, 0), '23:00', '07:00')).toBe(at(2027, 1, 2, 23, 0))
    expect(nextAutoTransition(at(2027, 1, 2, 23, 30), '23:00', '07:00')).toBe(at(2027, 1, 3, 7, 0))
  })

  it('手动休息到指定时间为止', () => {
    const until = at(2027, 1, 3, 7, 0)
    expect(isManualResting(at(2027, 1, 3, 6, 59), until)).toBe(true)
    expect(isManualResting(at(2027, 1, 3, 7, 0), until)).toBe(false)
  })
})

describe('RestModeService', () => {
  const baseConfig = (overrides: Partial<GrillConfig> = {}): GrillConfig => ({
    ...DEFAULT_CONFIG,
    restEnabled: true,
    restCloseTime: '23:00',
    restRecoverTime: '07:00',
    ...overrides,
  })

  it('关闭前点击开关：开启手动休息，再点一次提前结束', () => {
    const now = at(2027, 1, 2, 22, 59)
    const rest = new RestModeService({ config: () => baseConfig(), now: () => now })
    expect(rest.status()).toMatchObject({
      active: false, reason: null, nextAutoClose: at(2027, 1, 2, 23, 0),
      nextTransition: at(2027, 1, 2, 23, 0), manualUntil: null,
    })

    const started = rest.toggle()
    expect(started).toMatchObject({
      active: true,
      reason: 'manual',
      until: at(2027, 1, 3, 7, 0),
      nextTransition: at(2027, 1, 3, 7, 0),
      manualUntil: at(2027, 1, 3, 7, 0),
      autoActive: false,
      autoSuppressed: false,
    })
    expect(rest.isResting()).toBe(true)

    const ended = rest.toggle()
    expect(ended).toMatchObject({
      active: false, reason: null, until: null, manualUntil: null,
      autoSuppressed: false, autoSuppressedUntil: null,
    })
  })

  it('自动时段生效时点击开关：抑制到恢复时间；再点一次转为手动休息', () => {
    let now = at(2027, 1, 2, 23, 30)
    const rest = new RestModeService({ config: () => baseConfig(), now: () => now })
    expect(rest.status()).toMatchObject({
      active: true, reason: 'auto', until: at(2027, 1, 3, 7, 0),
      nextTransition: at(2027, 1, 3, 7, 0), autoActive: true, autoSuppressed: false,
    })

    const ended = rest.toggle()
    expect(ended).toMatchObject({
      active: false, reason: null, until: null, autoActive: false, autoSuppressed: true,
      autoSuppressedUntil: at(2027, 1, 3, 7, 0),
    })
    now = at(2027, 1, 3, 2, 0)
    expect(rest.isResting()).toBe(false)

    const restarted = rest.toggle()
    expect(restarted).toMatchObject({
      active: true, reason: 'manual', until: at(2027, 1, 3, 7, 0),
      nextTransition: at(2027, 1, 3, 7, 0), manualUntil: at(2027, 1, 3, 7, 0),
      autoSuppressed: false, autoSuppressedUntil: null,
    })

    // 手动休息中再点开关：手动结束，但自动时段随即重新被抑制。
    const endedAgain = rest.toggle()
    expect(endedAgain).toMatchObject({
      active: false, reason: null, manualUntil: null,
      autoSuppressed: true, autoSuppressedUntil: at(2027, 1, 3, 7, 0),
    })
  })

  it('自动休息按关闭/恢复时间切换，关闭时间等于恢复时间时不自动生效', () => {
    let now = at(2027, 1, 2, 22, 59)
    const rest = new RestModeService({ config: () => baseConfig(), now: () => now })
    expect(rest.status()).toMatchObject({ active: false, nextTransition: at(2027, 1, 2, 23, 0) })

    now = at(2027, 1, 2, 23, 0)
    expect(rest.status()).toMatchObject({
      active: true,
      reason: 'auto',
      until: at(2027, 1, 3, 7, 0),
      nextTransition: at(2027, 1, 3, 7, 0),
    })

    now = at(2027, 1, 3, 7, 0)
    expect(rest.status()).toMatchObject({
      active: false, nextTransition: at(2027, 1, 3, 23, 0), nextAutoClose: at(2027, 1, 3, 23, 0),
    })

    const invalid = new RestModeService({
      config: () => baseConfig({ restCloseTime: '07:00', restRecoverTime: '07:00' }),
      now: () => at(2027, 1, 2, 12, 0),
    })
    expect(invalid.status()).toMatchObject({ active: false, nextAutoClose: null, nextTransition: null })
    // 自动时间表无效时，手动开关仍可用。
    expect(invalid.toggle()).toMatchObject({
      active: true, reason: 'manual', until: at(2027, 1, 3, 7, 0),
    })
  })

  it('手动休息与自动抑制状态在重启后保留，过期或关闭休息后清理', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'grill-rest-'))
    try {
      const file = path.join(dir, 'rest-state.json')
      let now = at(2027, 1, 2, 23, 30)
      const config = baseConfig()
      const first = new RestModeService({ config: () => config, now: () => now, stateFile: file })
      first.toggle()
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
        manualUntil: null,
        autoSuppressedUntil: at(2027, 1, 3, 7, 0),
      })

      const reloaded = new RestModeService({ config: () => config, now: () => now, stateFile: file })
      expect(reloaded.status()).toMatchObject({
        active: false, autoSuppressed: true, autoSuppressedUntil: at(2027, 1, 3, 7, 0),
      })

      now = at(2027, 1, 3, 7, 0)
      const expired = new RestModeService({ config: () => config, now: () => now, stateFile: file })
      expect(expired.status()).toMatchObject({ active: false, autoSuppressed: false })
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
        manualUntil: null,
        autoSuppressedUntil: null,
      })

      now = at(2027, 1, 3, 22, 0)
      const manual = new RestModeService({ config: () => config, now: () => now, stateFile: file })
      expect(manual.toggle().active).toBe(true)
      expect(JSON.parse(await readFile(file, 'utf8')).manualUntil).toBe(at(2027, 1, 4, 7, 0))

      now = at(2027, 1, 3, 23, 0)
      const disabled = new RestModeService({
        config: () => baseConfig({ restEnabled: false }), now: () => now, stateFile: file,
      })
      expect(disabled.isResting()).toBe(false)
      expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
        manualUntil: null,
        autoSuppressedUntil: null,
      })
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('休息开关、总开关与恢复时间校验会拒绝切换', () => {
    const now = at(2027, 1, 2, 23, 30)
    const cases: Array<[Partial<GrillConfig>, string]> = [
      [{ enabled: false }, 'PLUGIN_DISABLED'],
      [{ restEnabled: false }, 'REST_DISABLED'],
      [{ restRecoverTime: 'bad' }, 'INVALID_RECOVER_TIME'],
    ]
    for (const [override, code] of cases) {
      const config = { ...baseConfig(), ...override }
      const rest = new RestModeService({ config: () => config, now: () => now })
      let caught: unknown
      try { rest.toggle() } catch (error) { caught = error }
      expect((caught as { code?: string }).code).toBe(code)
    }
  })

  it('损坏的状态文件不阻止服务启动', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'grill-rest-corrupt-'))
    try {
      const file = path.join(dir, 'rest-state.json')
      await writeFile(file, '{broken', 'utf8')
      const rest = new RestModeService({ config: baseConfig, now: () => at(2027, 1, 2, 12, 0), stateFile: file })
      expect(rest.isResting()).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('状态文件写入失败返回 REST_STATE_WRITE_FAILED 且不改内存状态', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'grill-rest-writefail-'))
    try {
      const blocker = path.join(dir, 'blocker')
      await writeFile(blocker, 'x', 'utf8')
      const stateFile = path.join(blocker, 'rest-state.json')
      const rest = new RestModeService({
        config: baseConfig, now: () => at(2027, 1, 2, 22, 30), stateFile,
      })
      let caught: unknown
      try { rest.toggle() } catch (error) { caught = error }
      expect((caught as { code?: string }).code).toBe('REST_STATE_WRITE_FAILED')
      expect(rest.isResting()).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
