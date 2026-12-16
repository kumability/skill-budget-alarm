import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On } from 'claude-code'

type Engine = Parameters<TestBody>[0]

import { analyzeListing } from './register'
import type { SkillInfo } from './register'

// 一覧の本文は、Claude Code 2.1.348 で上限を変えて実際に受け取った形をまねている
const own = (n: number): SkillInfo => ({ name: `skill-${n}`, source: 'userSettings' })
const plug = (n: number): SkillInfo => ({ name: `p:plug-${n}`, source: 'plugin' })
const SKILLS: SkillInfo[] = [...Array.from({ length: 60 }, (_, i) => own(i)), ...Array.from({ length: 10 }, (_, i) => plug(i))]

const line = (s: SkillInfo, shape: 'full' | 'cut' | 'name' = 'full') =>
  shape === 'name' ? `- ${s.name}` : shape === 'cut' ? `- ${s.name}: Does thi…` : `- ${s.name}: Does thing.`
const listing = (skills: SkillInfo[], shapeOf: (s: SkillInfo, i: number) => 'full' | 'cut' | 'name' = () => 'full', mark = false) =>
  skills.map((s, i) => line(s, shapeOf(s, i))).join('\n') +
  (mark ? '\nThis list is shortened to save room: a description that ends in … is cut there.' : '')

// --- 判定の関数だけを確かめる ---

test('切られていない全部の一覧は、全部で切られていない', () => {
  expect(analyzeListing(listing(SKILLS), SKILLS, {})).toEqual({ isFull: true, cut: [] })
})

test('「…」で切られた説明文の名前を拾う', () => {
  const r = analyzeListing(listing(SKILLS, (_, i) => (i < 3 ? 'cut' : 'full'), true), SKILLS, {})
  expect(r.cut).toEqual(['skill-0', 'skill-1', 'skill-2'])
})

test('説明文が丸ごと外れた名前だけの行を拾う', () => {
  const r = analyzeListing(listing(SKILLS, (_, i) => (i < 40 ? 'name' : 'full')), SKILLS, {})
  expect(r.cut.length).toBe(40)
})

test('自分のスキルを name-only にしたものは数えない', () => {
  const r = analyzeListing(listing(SKILLS, (_, i) => (i < 2 ? 'name' : 'full')), SKILLS, {
    'skill-0': 'name-only',
    'skill-1': 'name-only',
  })
  expect(r.cut).toEqual([])
})

test('プラグインのスキルは name-only と書いてあっても数える（効かない設定のため）', () => {
  const r = analyzeListing(listing(SKILLS, s => (s.name === 'p:plug-0' ? 'name' : 'full')), SKILLS, {
    'p:plug-0': 'name-only',
    'plug-0': 'name-only',
  })
  expect(r.cut).toEqual(['p:plug-0'])
})

test('説明文の続きの行が「- 」で始まっても、スキル名でなければ数えない', () => {
  const text = listing(SKILLS) + '\n- bullet\n- another bullet line'
  expect(analyzeListing(text, SKILLS, {}).cut).toEqual([])
})

test('説明文の中にほかのスキル名だけの箇条書きがあっても、名前だけの行と数えない', () => {
  const text = listing(SKILLS).replace('- skill-0: Does thing.', '- skill-0: Does thing. Works with:\n- skill-3\n- skill-4')
  expect(analyzeListing(text, SKILLS, {}).cut).toEqual([])
})

test('名前に空白があるスキルも照らせる', () => {
  const spaced: SkillInfo[] = [...SKILLS, { name: 'my skill', source: 'userSettings' }]
  expect(analyzeListing(listing(SKILLS) + '\n- my skill', spaced, {}).cut).toEqual(['my skill'])
})

test('差分の一覧は全部の一覧とみなさない', () => {
  expect(analyzeListing(listing(SKILLS.slice(0, 2)), SKILLS, {}).isFull).toBe(false)
})

test('スキルを大きく減らしたあとの全部の一覧は、全部の一覧とみなす', () => {
  const few = SKILLS.slice(0, 20)
  expect(analyzeListing(listing(few), few, {})).toEqual({ isFull: true, cut: [] })
})

test('同期したスキルは、一覧で接頭辞が付いていても照らせる', () => {
  const synced: SkillInfo[] = [...SKILLS, { name: 'xlsx', source: 'syncedSkills' }]
  const text = listing(SKILLS) + '\n- anthropic-skills:xlsx'
  expect(analyzeListing(text, synced, {}).cut).toEqual(['anthropic-skills:xlsx'])
  expect(analyzeListing(text, synced, { 'anthropic-skills:xlsx': 'name-only' }).cut).toEqual([])
})

test('もともと「…」で終わる説明文は、目印の文が無ければ切られたとみなさない', () => {
  expect(analyzeListing(listing(SKILLS, (_, i) => (i === 0 ? 'cut' : 'full')), SKILLS, {}).cut).toEqual([])
})

test('目印の文だけあって「…」が見つからなくても、切られた扱いにする', () => {
  expect(analyzeListing(listing(SKILLS, () => 'full', true), SKILLS, {}).cut).toEqual(['?'])
})

// --- エンジンをまねて、通しで確かめる ---

const BAND = {
  plugin: 'skill-budget-alarm',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 20,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

// 実際の usage には skills 以外の内訳もあるが、mod が読むのは skills だけなので、それだけをまねる
const usageOf = (skills: SkillInfo[]) =>
  ({
    value: { context: { breakdown: { skills: { totalSkills: skills.length, includedSkills: skills.length, tokens: 0, skillFrontmatter: skills.map(s => ({ ...s, tokens: 1 })) } } } },
  }) as never

function engine(on: On, skills: () => SkillInfo[] = () => SKILLS, overrides: Record<string, string> = {}) {
  on('session.info', () => ({ value: { transcriptPath: '', isScreenReader: false } }))
  on('session.usage', () => usageOf(skills()))
  on('settings.read', () => ({ value: { skillOverrides: overrides, language: 'japanese' } }))
  on('env.get', () => ({ value: undefined }))
  on('clock.every', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('session.end', () => ({ sessionId: 'test' }))
  on('prompt.attachment', (_, e) => ({ text: e.text }))
}

const attach = ($: Engine, text: string, agentId?: string) =>
  $.prompt.attachment({ type: 'skill_listing', text, origin: { kind: 'engine' }, ...(agentId ? { agentId } : {}) })

async function band($: Engine, surface: 'terminal' | 'desktop', props: { hasSurvey?: boolean } = {}) {
  const ui = await $.ui.mount({ ...BAND, props: { ...BAND.props, ...props }, surface })
  const body = await ui.find({ type: 'Text', text: /上限を超えて/ })
  const names = await ui.find({ type: 'Text', text: /✂/ })
  await ui.unmount()
  return { body: body?.text, names: names?.text }
}

const CUT = listing(SKILLS, (_, i) => (i < 3 ? 'cut' : 'full'), true)

test('切られていない一覧では帯を出さない', async ($, on) => {
  engine(on)
  await attach($, listing(SKILLS))
  for (const s of ['terminal', 'desktop'] as const) expect((await band($, s)).body).toBe(undefined)
})

test('切られた一覧で、日本語の帯と切られた名前を出す', async ($, on) => {
  engine(on)
  await attach($, CUT)
  for (const s of ['terminal', 'desktop'] as const) {
    const b = await band($, s)
    expect(b.body).toMatch(/上限を超えて/)
    expect(b.names).toMatch(/skill-0, skill-1, skill-2/)
  }
})

test('差分の一覧では状態を変えない', async ($, on) => {
  engine(on)
  await attach($, CUT)
  await attach($, listing(SKILLS.slice(0, 2)))
  expect((await band($, 'terminal')).body).toMatch(/上限を超えて/)
})

test('スキルを減らして直った全部の一覧が来たら帯を消す', async ($, on) => {
  const few = SKILLS.slice(0, 20)
  let current = SKILLS
  engine(on, () => current)
  await attach($, CUT)
  current = few
  await attach($, listing(few))
  expect((await band($, 'terminal')).body).toBe(undefined)
})

test('サブエージェントの一覧は見ない', async ($, on) => {
  engine(on)
  await attach($, CUT, 'a1')
  expect((await band($, 'terminal')).body).toBe(undefined)
})

test('閉じると消え、/clear のあとは次の一覧で判定し直す', async ($, on) => {
  engine(on)
  await attach($, CUT)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'dismiss' })
  await ui.unmount()
  expect((await band($, 'terminal')).body).toBe(undefined)
  await attach($, CUT)
  expect((await band($, 'terminal')).body).toBe(undefined)
  await $.session.end({ reason: 'clear', sessionId: 'test', resume: { id: 'test' } })
  await attach($, CUT)
  expect((await band($, 'terminal')).body).toMatch(/上限を超えて/)
})

test('/resume のあとも次の一覧で判定し直す', async ($, on) => {
  engine(on)
  await attach($, CUT)
  await $.session.end({ reason: 'resume', sessionId: 'test', resume: { id: 'test' } })
  expect((await band($, 'terminal')).body).toBe(undefined)
  await attach($, CUT)
  expect((await band($, 'terminal')).body).toMatch(/上限を超えて/)
})

test('アンケートが出ている間は帯を引っ込める', async ($, on) => {
  engine(on)
  await attach($, CUT)
  expect((await band($, 'terminal', { hasSurvey: true })).body).toBe(undefined)
})
