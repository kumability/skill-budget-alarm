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
const lang = atom({ plugin: 'skill-budget-alarm', key: 'lang' } as const, 'en')

type Messages = { toast: string; body: string; close: string }
const MESSAGES: { en: Messages } & Record<string, Messages | undefined> = {
  en: {
    toast: '🚨 The skill listing is over budget, so skill descriptions are being shortened',
    body: 'The skill listing is over budget, so skill descriptions are being shortened. Turn off unused skills with skillOverrides, or raise skillListingBudgetFraction.',
    close: 'Close',
  },
  ja: {
    toast: '🚨 スキル一覧が上限を超えて、説明文が切られています',
    body: 'スキル一覧が上限を超えて、説明文が切られています。使っていないスキルを skillOverrides でオフにするか、skillListingBudgetFraction を上げてください。',
    close: '閉じる',
  },
  zh: {
    toast: '🚨 技能列表超出预算，技能描述已被截断',
    body: '技能列表超出预算，技能描述已被截断。请用 skillOverrides 关闭不用的技能，或调高 skillListingBudgetFraction。',
    close: '关闭',
  },
  ko: {
    toast: '🚨 스킬 목록이 한도를 넘어 설명이 잘리고 있습니다',
    body: '스킬 목록이 한도를 넘어 설명이 잘리고 있습니다. 쓰지 않는 스킬은 skillOverrides로 끄거나 skillListingBudgetFraction을 올려 주세요.',
    close: '닫기',
  },
  es: {
    toast: '🚨 La lista de skills supera su presupuesto y las descripciones se están recortando',
    body: 'La lista de skills supera su presupuesto y las descripciones se están recortando. Desactiva las skills que no uses con skillOverrides o sube skillListingBudgetFraction.',
    close: 'Cerrar',
  },
  fr: {
    toast: '🚨 La liste des skills dépasse son budget : les descriptions sont tronquées',
    body: 'La liste des skills dépasse son budget : les descriptions sont tronquées. Désactivez les skills inutilisées avec skillOverrides ou augmentez skillListingBudgetFraction.',
    close: 'Fermer',
  },
  de: {
    toast: '🚨 Die Skill-Liste überschreitet ihr Budget, Beschreibungen werden gekürzt',
    body: 'Die Skill-Liste überschreitet ihr Budget, Beschreibungen werden gekürzt. Schalte ungenutzte Skills mit skillOverrides aus oder erhöhe skillListingBudgetFraction.',
    close: 'Schließen',
  },
  pt: {
    toast: '🚨 A lista de skills passou do orçamento e as descrições estão sendo cortadas',
    body: 'A lista de skills passou do orçamento e as descrições estão sendo cortadas. Desative as skills que você não usa com skillOverrides ou aumente skillListingBudgetFraction.',
    close: 'Fechar',
  },
}

// Claude Code の language 設定（"japanese" や "日本語" のような自由な文字列）を先に見て、無ければ LANG などのロケールを見る
const LANG_PATTERNS: [string, RegExp][] = [
  ['ja', /^(ja|japanese|日本)/i],
  ['zh', /^(zh|chinese|中文|汉语|漢語)/i],
  ['ko', /^(ko|korean|한국)/i],
  ['es', /^(es|spanish|español)/i],
  ['fr', /^(fr|french|français)/i],
  ['de', /^(de|german|deutsch)/i],
  ['pt', /^(pt|portuguese|português)/i],
  ['en', /^(en|english)/i],
]

function pickLang(...candidates: (string | undefined)[]): string {
  for (const c of candidates) {
    const v = c?.trim()
    if (!v || v === 'C' || v === 'POSIX') continue
    const hit = LANG_PATTERNS.find(([, re]) => re.test(v))
    if (hit) return hit[0]
  }
  return 'en'
}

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
  const setting = await $.settings.read({ key: 'language' })
  const code = pickLang(
    typeof setting === 'string' ? setting : undefined,
    await $.env.get('LC_ALL'),
    await $.env.get('LC_MESSAGES'),
    await $.env.get('LANG'),
  )
  await update($, lang, () => code)
  await update($, isShortened, () => true)
  $.ui.toast((MESSAGES[code] ?? MESSAGES.en).toast)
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
    const m = MESSAGES[await read($, lang)] ?? MESSAGES.en
    const { Box, Button, Text } = $.ui.resolve(e)
    const color = COLORS[n % COLORS.length]
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
        {/* 動く部分は文字数で幅が変わるので、ボタンと同じ行に置かない。見出しを先に置いて、揺れるのは行末だけにする */}
        <Text color={color} bold>
          SKILLS OVER BUDGET! {SIRENS[n % SIRENS.length]} {FACES[n % FACES.length]}
        </Text>
        <Text color="yellow">{m.body}</Text>
        <Box>
          <Button
            key="dismiss"
            label={m.close}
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
