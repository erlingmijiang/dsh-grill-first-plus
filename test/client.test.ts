import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../client/index.js', import.meta.url), 'utf8')

type Registration = { name: string; id: string; label?: unknown; order?: number; inject?: unknown }

// 执行真实客户端组件，替换 React 渲染器与传输；不宣称真实浏览器验收。
function loadClient(React: any, connection: any) {
  const components: Record<string, any> = {}
  const registrations: Registration[] = []
  vm.runInNewContext(source, { window: { __ModuleLoader__: { load: ({ factory }: any) => {
    factory(() => React).apply({
      connection,
      slots: {
        inject: (_name: string, callback: any) => callback(),
        register: (options: Registration, component: any) => {
          registrations.push(options)
          components[options.name] = component
        },
      },
    })
  } } } }, AbortController)
  return { components, registrations }
}

function makeReact() {
  const state: any[] = []
  let cursor = 0
  const React = {
    createElement: (type: any, props: any, ...children: any[]) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState: (initial: any) => { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], (v: any) => { state[i] = typeof v === 'function' ? v(state[i]) : v }] },
    useRef: (initial: any) => { const i = cursor++; return state[i] ??= { current: initial } },
    useEffect: () => {},
  }
  return { React, state, resetCursor: () => { cursor = 0 } }
}

function nodes(node: any): any[] { return node && typeof node === 'object' ? [node, ...(node.children ?? []).flatMap(nodes)] : [] }

function harness(failAt = 0) {
  const hook = makeReact()
  let revision = 'r0'
  let rows = [1, 3, 2].map(n => ({ id: String(n), text: `偏好${n}`, tags: [], source: 'user', enabled: true, updated: n }))
  const calls: any[] = []
  const connection = { rpc: { call: async (_channel: string, endpoint: string, payload: any) => {
    expect(endpoint).toBe('mutate')
    expect(payload.mutation.revision).toBe(revision)
    calls.push(payload)
    if (failAt === calls.length) return { ok: false, error: { message: '模拟冲突', code: 'REVISION_CONFLICT' } }
    rows = rows.filter(p => payload.mutation.action !== 'delete' || p.id !== payload.mutation.id).map(p => p.id === payload.mutation.id ? { ...p, enabled: payload.mutation.enabled } : p)
    revision = `r${calls.length}`
    return { ok: true, value: { revision, preferences: rows } }
  } } }
  const { components } = loadClient(hook.React, connection)
  const component = components['settings.section']
  const render = () => { hook.resetCursor(); return component({ connection }) }
  render()
  hook.state[4] = { revision, preferences: rows }
  const all = () => nodes(render())
  const button = (label: string) => all().find(n => n.type === 'button' && n.children.includes(label))
  return { state: hook.state, calls, all, button }
}

function restHarness(configOverrides: Record<string, unknown> = {}) {
  const hook = makeReact()
  const calls: any[] = []
  const nextClose = new Date(2027, 0, 2, 23, 0).getTime()
  const until = new Date(2027, 0, 3, 7, 0).getTime()
  const config = {
    enabled: true,
    intensity: 'standard',
    gateMode: 'warn',
    maxRounds: 3,
    maxQuestionsPerRound: 3,
    memoryEnabled: true,
    memoryScope: 'project',
    researchMode: 'auto',
    researchDepth: 'quick',
    bypassKeywords: ['直接做'],
    restEnabled: true,
    restCloseTime: '23:00',
    restRecoverTime: '07:00',
    ...configOverrides,
  }
  const restStatus = {
    active: false,
    reason: null,
    restEnabled: Boolean(config.restEnabled),
    pluginEnabled: true,
    until: null,
    nextTransition: nextClose,
    nextRecovery: until,
    nextAutoClose: nextClose,
    manualUntil: null,
    autoActive: false,
    autoSuppressed: false,
    autoSuppressedUntil: null,
    now: Date.now(),
  }
  const connection = { rpc: { call: async (_channel: string, endpoint: string, payload: any) => {
    calls.push({ endpoint, payload })
    return { ok: false, error: { code: 'TEST', message: `unexpected ${endpoint}` } }
  } } }
  const { components, registrations } = loadClient(hook.React, connection)
  const component = components['settings.section']
  const render = () => { hook.resetCursor(); return component({ connection }) }
  render()
  hook.state[0] = { config, revision: 1, workspaces: [], rest: restStatus }
  hook.state[1] = config
  hook.state[14] = restStatus
  const all = () => nodes(render())
  const button = (label: string) => all().find(n => n.type === 'button' && n.children.includes(label))
  return { state: hook.state, calls, all, button, until, nextClose, config, registrations }
}

function restToggleHarness(initialStatus: any, toggleResult?: any) {
  const hook = makeReact()
  const calls: any[] = []
  const connection = { rpc: { call: async (_channel: string, endpoint: string, payload: any) => {
    calls.push({ endpoint, payload })
    if (endpoint === 'rest' && payload?.action === 'toggle') {
      return { ok: true, value: toggleResult ?? { ...initialStatus, active: true, reason: 'manual', manualUntil: initialStatus.nextRecovery } }
    }
    if (endpoint === 'rest' && payload?.action === 'status') return { ok: true, value: initialStatus }
    return { ok: false, error: { code: 'TEST', message: `unexpected ${endpoint}` } }
  } } }
  const { components, registrations } = loadClient(hook.React, connection)
  const component = components['conversation.input.right']
  const render = () => { hook.resetCursor(); return component({ connection }) }
  render()
  if (initialStatus !== undefined) hook.state[0] = initialStatus
  const all = () => nodes(render())
  const button = () => all().find(n => n.type === 'button' && n.props.className === 'gf-rest-toggle')
  return { state: hook.state, calls, all, button, render, registrations }
}

const baseRestStatus = () => ({
  active: false,
  reason: null,
  restEnabled: true,
  pluginEnabled: true,
  until: null,
  nextTransition: new Date(2027, 0, 2, 23, 0).getTime(),
  nextRecovery: new Date(2027, 0, 3, 7, 0).getTime(),
  nextAutoClose: new Date(2027, 0, 2, 23, 0).getTime(),
  manualUntil: null,
  autoActive: false,
  autoSuppressed: false,
  autoSuppressedUntil: null,
  now: Date.now(),
})

describe('客户端偏好排序与批量操作', () => {
  it('按更新时间倒序；全选后逐条使用最新 revision 停用', async () => {
    const h = harness()
    expect(h.all().filter(n => n.props.className === 'gf-text').map(n => n.children[0])).toEqual(['偏好3', '偏好2', '偏好1'])
    h.all().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props['aria-label']).props.onChange({ target: { checked: true } })
    await h.button('批量停用').props.onClick()
    expect(h.calls.map(c => c.mutation.id)).toEqual(['3', '2', '1'])
    expect(h.state[4].preferences.every((p: any) => !p.enabled)).toBe(true)
  })
  it('搜索后只选当前结果，删除先确认', async () => {
    const h = harness()
    h.all().find(n => n.props.type === 'search').props.onChange({ target: { value: '偏好2' } })
    h.all().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props['aria-label']).props.onChange({ target: { checked: true } })
    h.button('批量删除').props.onClick()
    expect(h.calls).toHaveLength(0)
    await h.button('确认批量删除').props.onClick()
    expect(h.calls.map(c => c.mutation.id)).toEqual(['2'])
    expect(h.state[4].preferences).toHaveLength(2)
  })
  it('中途失败停止并保留剩余选择及已完成结果', async () => {
    const h = harness(2)
    h.all().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props['aria-label']).props.onChange({ target: { checked: true } })
    await h.button('批量停用').props.onClick()
    expect(h.calls).toHaveLength(2)
    expect(h.all().find(n => n.props.role === 'alert').children.join(' ')).toContain('1/3')
    expect(h.all().filter(n => n.props['aria-label']?.startsWith('选择偏好') && n.props.checked)).toHaveLength(2)
  })
})

describe('客户端休息模式设置页（仅自动休息配置）', () => {
  it('移除手动模式选择与设置页“休息”按钮，保留启用开关与两个时间', () => {
    const h = restHarness()
    expect(h.button('休息')).toBeUndefined()
    expect(h.button('休息中')).toBeUndefined()
    expect(h.all().some(n => n.type === 'select' && n.children.some((c: any) => c.props?.value === 'manual'))).toBe(false)
    const switchInput = h.all().find(n => n.type === 'input' && n.props.role === 'switch' && n.props.checked === true)
    expect(switchInput).toBeTruthy()
    const closeInput = h.all().find(n => n.type === 'input' && n.props.type === 'time' && n.props.value === '23:00')
    const recoverInput = h.all().find(n => n.type === 'input' && n.props.type === 'time' && n.props.value === '07:00')
    expect(closeInput?.props.disabled).toBe(false)
    expect(recoverInput?.props.disabled).toBe(false)
  })

  it('状态文本显示下次自动休息时间，并提示输入栏开关', () => {
    const h = restHarness()
    const status = h.all().find(n => n.type === 'p' && n.props?.role === 'status' && n.children.join('').includes('当前：未休息'))
    expect(status?.children.join('')).toContain('下次自动休息于')
    expect(h.all().some(n => n.type === 'p' && n.children.join('').includes('会话输入栏'))).toBe(true)
  })

  it('休息中状态显示原因与恢复时间，自动时间表无效时如实说明', () => {
    const until = new Date(2027, 0, 3, 7, 0).getTime()
    const h = restHarness()
    h.state[14] = { ...h.state[14], active: true, reason: 'manual', until, nextTransition: until }
    const status = h.all().find(n => n.type === 'p' && n.props?.role === 'status' && n.children.join('').includes('当前：休息中'))
    expect(status?.children.join('')).toContain('手动')
    expect(status?.children.join('')).toContain('07:00')

    const invalid = restHarness()
    invalid.state[14] = { ...invalid.state[14], nextAutoClose: null, nextTransition: null }
    const invalidStatus = invalid.all().find(n => n.type === 'p' && n.props?.role === 'status' && n.children.join('').includes('当前：未休息'))
    expect(invalidStatus?.children.join('')).toContain('自动关闭时间与恢复时间相同')
  })
})

describe('会话输入栏手动休息开关', () => {
  it('注册到 conversation.input.right 且 id 为 grill-first-rest', () => {
    const h = restToggleHarness(baseRestStatus())
    expect(h.registrations).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'conversation.input.right', id: 'grill-first-rest', label: '休息' }),
      expect.objectContaining({ name: 'settings.section', id: 'grill-first' }),
    ]))
  })

  it('未休息时点击调用 rest toggle，之后显示休息中且 aria-pressed 为 true', async () => {
    const initial = baseRestStatus()
    const until = new Date(2027, 0, 3, 7, 0).getTime()
    const activeStatus = { ...initial, active: true, reason: 'manual', until, nextTransition: until, manualUntil: until }
    const h = restToggleHarness(initial, activeStatus)
    const button = h.button()
    expect(button).toBeTruthy()
    expect(button?.props.disabled).toBe(false)
    expect(button?.props['aria-pressed']).toBe(false)
    expect(button?.children.join('')).toContain('休息')
    expect(button?.props.title).toContain('点击开启休息')

    await button?.props.onClick()

    expect(h.calls).toEqual([{ endpoint: 'rest', payload: { action: 'toggle' } }])
    expect(h.state[0]).toMatchObject({ active: true, reason: 'manual', until })
    const after = h.button()
    expect(after?.props['aria-pressed']).toBe(true)
    expect(after?.children.join('')).toContain('休息中')
    expect(after?.props.title).toContain('点击提前结束休息')
  })

  it('自动休息生效时点击按钮可提前结束', async () => {
    const until = new Date(2027, 0, 3, 7, 0).getTime()
    const active = {
      ...baseRestStatus(), active: true, reason: 'auto', until, nextTransition: until,
      autoActive: true,
    }
    const suppressed = {
      ...active, active: false, reason: null, until: null, autoActive: false,
      autoSuppressed: true, autoSuppressedUntil: until, nextTransition: baseRestStatus().nextAutoClose,
    }
    const h = restToggleHarness(active, suppressed)
    expect(h.button()?.props['aria-pressed']).toBe(true)
    await h.button()?.props.onClick()
    expect(h.calls).toEqual([{ endpoint: 'rest', payload: { action: 'toggle' } }])
    expect(h.state[0]).toMatchObject({ active: false, autoSuppressed: true })
    expect(h.button()?.props['aria-pressed']).toBe(false)
    expect(h.button()?.children.join('')).toContain('休息')
  })

  it('休息模式未启用或插件关闭时按钮禁用并说明原因', () => {
    const disabledRest = restToggleHarness({ ...baseRestStatus(), restEnabled: false })
    expect(disabledRest.button()?.props.disabled).toBe(true)
    expect(disabledRest.button()?.props.title).toBe('请先在设置页启用休息模式')

    const disabledPlugin = restToggleHarness({ ...baseRestStatus(), pluginEnabled: false })
    expect(disabledPlugin.button()?.props.disabled).toBe(true)
    expect(disabledPlugin.button()?.props.title).toBe('插件总开关已关闭')
  })

  it('状态尚未加载时按钮禁用，不显示错误', () => {
    const h = restToggleHarness(undefined)
    expect(h.button()?.props.disabled).toBe(true)
    expect(h.button()?.props.title).toBe('正在读取休息状态')
  })
})
