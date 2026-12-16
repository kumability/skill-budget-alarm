import { expect, test } from 'claude-code/testing'

// 一覧の本文は、Claude Code 2.1.348 で上限を変えて実際に受け取った形をまねている
const entry = (n: number, desc = true) => `- skill-${n}${desc ? `: Does thing ${n}.` : ''}`
const full = (count: number) => Array.from({ length: count }, (_, i) => entry(i)).join('\n')
const cutWithMark = (count: number) =>
  Array.from({ length: count }, (_, i) => (i < 5 ? `- skill-${i}: Does thi…` : entry(i))).join('\n') +
  '\nThis list is shortened to save room: a description that ends in … is cut there.'
const namesOnly = (count: number, without: number) =>
  Array.from({ length: count }, (_, i) => entry(i, i >= without)).join('\n')

const BAND = {
  plugin: 'skill-budget-alarm',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, bodyColumns: 80 },
} as const

function engine(on: Parameters<Parameters<typeof test>[1]>[1], overrides: Record<string, string> = {}) {
  on('session.info', () => ({ value: { transcriptPath: '', isScreenReader: false } }))
  on('settings.read', () => ({ value: { skillOverrides: overrides, language: 'japanese' } }))
  on('env.get', () => ({ value: undefined }))
  on('clock.every', () => ({ value: {} }))
  on('session.end', () => ({ sessionId: 'test' }))
  on('ui.toast', () => ({ value: undefined }))
  on('prompt.attachment', (_, e) => ({ text: (e as { text: string }).text }))
}

const attach = ($: any, text: string, agentId?: string) =>
  $.prompt.attachment({ type: 'skill_listing', text, origin: { kind: 'engine' }, ...(agentId ? { agentId } : {}) })

async function bandText($: any, surface: 'terminal' | 'desktop') {
  const ui = await $.ui.mount({ ...BAND, surface })
  const found = await ui.find({ type: 'Text', text: /上限を超えて/ })
  await ui.unmount()
  return found?.text
}

test('切られていない一覧では帯を出さない', async ($, on) => {
  engine(on)
  await attach($, full(70))
  for (const s of ['terminal', 'desktop'] as const) expect(await bandText($, s)).toBe(undefined)
})

test('「…」で切られた一覧で帯を出す（日本語）', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70))
  for (const s of ['terminal', 'desktop'] as const) expect(await bandText($, s)).toMatch(/上限を超えて/)
})

test('説明文が丸ごと外れた一覧でも帯を出す', async ($, on) => {
  engine(on)
  await attach($, namesOnly(70, 40))
  expect(await bandText($, 'terminal')).toMatch(/上限を超えて/)
})

test('自分で name-only にしたスキルだけなら出さない（接頭辞あり・なし）', async ($, on) => {
  engine(on, { 'skill-0': 'name-only', 'p:skill-1': 'name-only', 'skill-1': 'name-only' })
  await attach($, namesOnly(70, 2))
  expect(await bandText($, 'terminal')).toBe(undefined)
})

test('差分の一覧では状態を変えない', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70))
  await attach($, full(2))
  expect(await bandText($, 'terminal')).toMatch(/上限を超えて/)
})

test('直った全部の一覧が来たら帯を消す', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70))
  await attach($, full(70))
  expect(await bandText($, 'terminal')).toBe(undefined)
})

test('サブエージェントの一覧は見ない', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70), 'a1')
  expect(await bandText($, 'terminal')).toBe(undefined)
})

test('閉じると消え、/clear のあとは次の一覧で判定し直す', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70))
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'dismiss' })
  await ui.unmount()
  expect(await bandText($, 'terminal')).toBe(undefined)
  await $.session.end({ reason: 'clear' })
  await attach($, cutWithMark(70))
  expect(await bandText($, 'terminal')).toMatch(/上限を超えて/)
})

test('アンケートが出ている間は帯を引っ込める', async ($, on) => {
  engine(on)
  await attach($, cutWithMark(70))
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, hasSurvey: true }, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /上限/ })).toBe(undefined)
  await ui.unmount()
})
