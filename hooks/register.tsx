import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

// 前提: スキル一覧はセッションの記録（transcript）に skill_listing の attachment として残り、
// 上限（skillListingBudgetFraction）を超えて説明文が切られると、中身に「This list is shortened」が入る。
// Claude Code 2.1.348 で確かめた。記録の書き方が変わると、この mod は何も出さなくなる。
const MARK = 'This list is shortened'
// 一覧はセッションの頭に書かれるので、記録の先頭だけ読めば足りる（$.fs.read は 1 回 4 MiB まで）
const HEAD_BYTES = 4 * 1024 * 1024

const isShortened = atom({ plugin: 'skill-budget-alarm', key: 'isShortened' } as const, false)
const frame = atom({ plugin: 'skill-budget-alarm', key: 'frame' } as const, 0)
const isDismissed = atom({ plugin: 'skill-budget-alarm', key: 'isDismissed' } as const, false)

const FACES = ['(ﾟДﾟ;)', '(;ﾟДﾟ)', '(>_<)', '(°□°)', '(ﾟДﾟ;)', '(;ﾟДﾟ)', '(｡•́︿•̀｡)', '(｡•́︿•̀｡)']
const SIRENS = ['🚨      ', '  🚨    ', '    🚨  ', '      🚨', '    🚨  ', '  🚨    ']
const COLORS = ['red', 'yellow', 'magenta', 'yellow'] as const

let isChecked = false
let stop: (() => void) | undefined

async function check($: Parameters<Hook<'turn.complete'>>[0]) {
  const { transcriptPath } = await $.session.info()
  if (transcriptPath === '') return
  let text: string
  try {
    text = await $.fs.read(transcriptPath, { length: HEAD_BYTES })
  } catch {
    return
  }
  const lines = text.split('\n').filter(l => l.includes('"type":"skill_listing"'))
  const last = lines.at(-1)
  if (last === undefined) return
  isChecked = true
  let content = ''
  try {
    content = String(JSON.parse(last).attachment?.content ?? '')
  } catch {
    return
  }
  if (!content.includes(MARK)) return
  await update($, isShortened, () => true)
  $.ui.toast('🚨 スキル一覧が上限を超えて、説明文が切られています')
  stop = $.clock.every(350, () => {
    void update($, frame, n => n + 1)
  }).cancel
}

export const register: Register = on => {
  on('turn.complete', async ($, e, next) => {
    if (!isChecked) await check($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (!(await read($, isShortened)) || (await read($, isDismissed))) return next(e)
    const n = await read($, frame)
    const { Box, Button, Text } = $.ui.resolve(e)
    const color = COLORS[n % COLORS.length]
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
        {/* 動く部分は文字数で幅が変わるので、ボタンと同じ行に置かない。見出しを先に置いて、揺れるのは行末だけにする */}
        <Text color={color} bold>
          SKILLS OVER BUDGET! {SIRENS[n % SIRENS.length]} {FACES[n % FACES.length]}
        </Text>
        <Text color="yellow">
          スキル一覧が上限を超えて、説明文が切られています。使っていないスキルを skillOverrides でオフにするか、skillListingBudgetFraction を上げてください。
        </Text>
        <Box>
          <Button
            key="dismiss"
            label="閉じる"
            onPress={async () => {
              stop?.()
              await update($, isDismissed, () => true)
            }}
          />
        </Box>
      </Box>
    )
  })
}
