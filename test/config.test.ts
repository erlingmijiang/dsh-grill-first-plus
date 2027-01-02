/** 配置归一化与协议文本的单测（工作表 3.3 / 3.7）。 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, normalizeConfig } from '../dist/config.js'
import { PROTOCOL_CHAR_LIMIT, buildProtocolText, buildRestModeText, protocolLength } from '../dist/prompt/protocol.js'

describe('normalizeConfig：13 个配置项', () => {
  it('空配置返回默认值', () => {
    expect(normalizeConfig(undefined)).toEqual(DEFAULT_CONFIG)
    expect(normalizeConfig({})).toEqual(DEFAULT_CONFIG)
  })

  it('默认值与工作表一致', () => {
    expect(DEFAULT_CONFIG.enabled).toBe(true)
    expect(DEFAULT_CONFIG.gateMode).toBe('warn')
    expect(DEFAULT_CONFIG.maxQuestionsPerRound).toBe(3)
    expect(DEFAULT_CONFIG.maxRounds).toBe(3)
    expect(DEFAULT_CONFIG.intensity).toBe('standard')
    expect(DEFAULT_CONFIG.bypassKeywords).toContain('直接做')
    expect(DEFAULT_CONFIG.memoryEnabled).toBe(true)
    expect(DEFAULT_CONFIG.memoryScope).toBe('project')
    expect(DEFAULT_CONFIG.restEnabled).toBe(false)
    expect(DEFAULT_CONFIG.restCloseTime).toBe('23:00')
    expect(DEFAULT_CONFIG.restRecoverTime).toBe('07:00')
  })

  it('合法值原样保留', () => {
    const config = normalizeConfig({
      enabled: false,
      gateMode: 'strict',
      maxQuestionsPerRound: 4,
      maxRounds: 5,
      intensity: 'grill',
      bypassKeywords: ['快做', '别问'],
      memoryEnabled: false,
      memoryScope: 'global',
    })
    expect(config).toEqual({
      enabled: false,
      gateMode: 'strict',
      maxQuestionsPerRound: 4,
      maxRounds: 5,
      intensity: 'grill',
      bypassKeywords: ['快做', '别问'],
      memoryEnabled: false,
      memoryScope: 'global',
      researchMode: 'auto',
      researchDepth: 'quick',
      restEnabled: false,
      restCloseTime: '23:00',
      restRecoverTime: '07:00',
    })
  })

  it('休息模式：开关与关闭/恢复时间可以配置，非法值回退默认', () => {
    const config = normalizeConfig({
      restEnabled: true,
      restCloseTime: '22:30',
      restRecoverTime: '6:05',
    })
    expect(config.restEnabled).toBe(true)
    expect(config.restCloseTime).toBe('22:30')
    expect(config.restRecoverTime).toBe('06:05')
    expect(config).not.toHaveProperty('restMode')
    expect(normalizeConfig({ restCloseTime: '25:00', restRecoverTime: 'oops' })).toMatchObject({
      restCloseTime: '23:00',
      restRecoverTime: '07:00',
    })
  })

  it('数字越界会被夹住，脏值退回默认', () => {
    expect(normalizeConfig({ maxRounds: 99 }).maxRounds).toBe(10)
    expect(normalizeConfig({ maxRounds: 0 }).maxRounds).toBe(1)
    expect(normalizeConfig({ maxQuestionsPerRound: 1.5 }).maxQuestionsPerRound).toBe(3)
    expect(normalizeConfig({ maxQuestionsPerRound: 'abc' }).maxQuestionsPerRound).toBe(3)
  })

  it('枚举非法值退回默认', () => {
    expect(normalizeConfig({ gateMode: 'block' }).gateMode).toBe('warn')
    expect(normalizeConfig({ intensity: 'hard' }).intensity).toBe('standard')
    expect(normalizeConfig({ memoryScope: 'workspace' }).memoryScope).toBe('project')
  })

  it('0.1.4 新增档位：gateMode=ask 与 memoryScope=global 都能原样保留', () => {
    expect(normalizeConfig({ gateMode: 'ask' }).gateMode).toBe('ask')
    expect(normalizeConfig({ memoryScope: 'global' }).memoryScope).toBe('global')
  })

  it('bypassKeywords 支持字符串（逗号/换行分隔）与数组', () => {
    expect(normalizeConfig({ bypassKeywords: '直接做, 别问' }).bypassKeywords).toEqual(['直接做', '别问'])
    expect(normalizeConfig({ bypassKeywords: ['a', '', 'b'] }).bypassKeywords).toEqual(['a', 'b'])
    expect(normalizeConfig({ bypassKeywords: '   ' }).bypassKeywords).toEqual(DEFAULT_CONFIG.bypassKeywords)
    expect(normalizeConfig({ bypassKeywords: [] }).bypassKeywords).toEqual(DEFAULT_CONFIG.bypassKeywords)
  })

  it('完全不相关的入参不抛错', () => {
    expect(() => normalizeConfig('垃圾')).not.toThrow()
    expect(normalizeConfig(null)).toEqual(DEFAULT_CONFIG)
  })
})

describe('buildProtocolText：注入的系统提示段', () => {
  const text = buildProtocolText({
    maxRounds: 3,
    maxQuestionsPerRound: 3,
    bypassKeywords: ['直接做', '跳过提问'],
    intensity: 'standard',
  })

  it('不超过 600 字（R7 字数上限）', () => {
    expect(protocolLength(text)).toBeLessThanOrEqual(PROTOCOL_CHAR_LIMIT)
  })

  it('包含六个关键动作', () => {
    for (const keyword of ['grill_start', 'grill_confirm', 'ask_user_question', 'drift-check', '目标', '验收标准']) {
      expect(text).toContain(keyword)
    }
  })

  it('明确说明门禁关闭后果与失败后的恢复动作', () => {
    expect(text).toContain('门禁已关闭')
    expect(text).toContain('不要先试工具')
    expect(text).toContain('不要连续重试其他工具')
    expect(text).toContain('门禁会直接放行')
  })

  it('把配置值写进提示（轮次与跳过词）', () => {
    expect(text).toContain('3')
    expect(text).toContain('最多 3 轮')
    expect(text).toContain('直接做')
  })

  it('力度档位影响提示文案', () => {
    const grill = buildProtocolText({
      maxRounds: 5,
      maxQuestionsPerRound: 2,
      bypassKeywords: ['直接做'],
      intensity: 'grill',
    })
    expect(grill).toContain('深入：再核对边界、异常与取舍')
    expect(grill).toContain('最多 5 轮')
    expect(protocolLength(grill)).toBeLessThanOrEqual(PROTOCOL_CHAR_LIMIT)
  })
})

describe('buildRestModeText：休息模式提示', () => {
  const until = new Date(2027, 0, 2, 7, 0).getTime()

  it('说明休息模式并抑制开工协议', () => {
    const text = buildRestModeText({ mode: 'auto', until })
    expect(text).toContain('休息模式已开启（自动）')
    expect(text).toContain('不要调用 grill_start 或 grill_confirm')
    expect(text).not.toContain('开工前提问协议')
    expect(text).toContain('1月2日 07:00')
    expect(protocolLength(text)).toBeLessThanOrEqual(PROTOCOL_CHAR_LIMIT)
  })

  it('手动模式与无结束时间也能显示', () => {
    const manual = buildRestModeText({ mode: 'manual', until: null })
    expect(manual).toContain('休息模式已开启（手动）')
    expect(manual).toContain('会在设定的恢复时间自动恢复')
  })
})
