import type { Intensity } from '../config.js'
import { formatLocalDateTime } from '../rest/time.js'

export const PROTOCOL_SECTION_NAME = 'dsh-grill-first-plus:protocol'
export const PROTOCOL_SECTION_ORDER = 60
export const PROTOCOL_CHAR_LIMIT = 900

export interface ProtocolOptions {
  maxRounds: number
  maxQuestionsPerRound: number
  bypassKeywords: readonly string[]
  intensity: Intensity
  researchMode?: 'off' | 'auto' | 'always'
}

const INTENSITY_HINT: Record<Intensity, string> = {
  gentle: '快速：只问影响执行的关键歧义。',
  standard: '标准：问清目标、范围、约束和验收。',
  grill: '深入：再核对边界、异常与取舍；不问无关细节。',
}

export function protocolLength(text: string): number { return text.replace(/\s+/g, '').length }

export function buildProtocolText(options: ProtocolOptions): string {
  const bypass = options.bypassKeywords.filter((k) => k.trim() !== '').join('、') || '直接做'
  const research = options.researchMode === 'off' ? '' : options.researchMode === 'always'
    ? '7. 需求确认后调用 grill_research 获取调研指引，调研后再建议；不可用时说明限制。'
    : '7. 需求确认后，涉及外部事实或选型时按需调用 grill_research 获取调研指引，再给建议；不可用时说明限制。'
  return [
    '【开工前提问协议（grill-first）】',
    '1. 新任务先调 grill_start；clear 才可开工。纯咨询直接回答；咨询与“继续”不等于确认待办任务。',
    '2. grill_start 返回 needs-clarification 时门禁已关闭：在调用 grill_confirm 并获用户确认前，写文件、命令、委派等变更类工具都会被拒绝；不要先试工具再补救。',
    `3. 任务已能从当前消息与上下文写清目标/范围/约束/验收标准（可标假设）时，直接整理四段清单调用 grill_confirm，无需为凑维度追问；确有影响方案的歧义才用 ask_user_question，只问尚不明确的问题，不重复已知偏好。每轮最多 ${options.maxQuestionsPerRound} 问、最多 ${options.maxRounds} 轮，不凑数。${INTENSITY_HINT[options.intensity]}`,
    '4. 每轮回答后调 grill_start(mode:"continue")，提交 answer_summary 与 asked_dimensions；要改就修订再确认，不计追问轮数；失败、取消、无回答均不放行。',
    '5. 工具报“需求尚未确认”时不要连续重试其他工具：立即整理四段清单调用 grill_confirm，或请用户明确确认/说跳过词。清单过长先摘要，不得截断后授权。',
    `6. 用户明确要求「${bypass}」时停止提问并开工，收到这类真实用户消息门禁会直接放行；新任务用 new-task，目标/范围大改用 drift-check，轮数重置。`,
    research,
  ].filter(Boolean).join('\n')
}

/**
 * 休息模式期间替换正常开工协议：告知 Agent 当前没有强制澄清，
 * 并抑制原有“先 grill_start / 再 grill_confirm”的规则注入。
 */
export function buildRestModeText(options: { mode: 'auto' | 'manual'; until?: number | null }): string {
  const modeLabel = options.mode === 'auto' ? '自动' : '手动'
  const until = typeof options.until === 'number' ? formatLocalDateTime(options.until) : ''
  return [
    `【休息模式已开启（${modeLabel}）】`,
    '需求澄清与需求门禁暂时停用：不要调用 grill_start 或 grill_confirm 等待需求确认，也不要询问用户是否开工；请直接按用户当前要求推进任务。',
    until ? `预计 ${until} 自动恢复。` : '会在设定的恢复时间自动恢复。',
  ].join('')
}
