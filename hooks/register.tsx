import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

// 前提: エンジンはスキル一覧をモデルに渡す前に、type が 'skill_listing' の prompt.attachment を起こす。
// 上限（skillListingBudgetFraction）を超えた一覧は、2 通りの形になる（Claude Code 2.1.348 で上限を変えて確かめた）。
// - 少し超えたとき: 一部の説明文の末尾が「…」で切られ、本文に「This list is shortened」が入る
// - 大きく超えたとき: 説明文が丸ごと外れて「- 名前」だけの行になり、上の文は入らない
// 名前だけの行は skillOverrides の "name-only" でも出るので、そう設定したスキルは数えない。
// 文言や形が変わると、この mod は何も出さなくなる。
const MARK = 'This list is shortened'

type Dollar = Parameters<Hook<'session.start'>>[0]

async function isListingCut($: Dollar, text: string): Promise<boolean> {
  if (text.includes(MARK)) return true
  const nameOnly = text
    .split('\n')
    .filter(l => /^- \S/.test(l) && !l.includes(': '))
    .map(l => l.slice(2).trim())
  if (nameOnly.length === 0) return false
  const overrides = await $.settings.read({ key: 'skillOverrides' })
  const set = (overrides ?? {}) as Record<string, unknown>
  // キーはプラグインの接頭辞（"figma:"）付きでも無しでも書けるので、両方を見る
  const isChosen = (name: string) =>
    set[name] === 'name-only' || set[name.slice(name.indexOf(':') + 1)] === 'name-only'
  return nameOnly.some(name => !isChosen(name))
}

// 一覧には、セッションの頭やコンパクションのあとに送る「全部の一覧」と、スキルが増えたときの「差分」がある。
// attachment には見分ける目印が無いので、並ぶスキルの数で見分ける（2.1.348 の記録では、全部は約 80、差分は 1〜2）。
// これまでに見た全部の一覧の半分以上が並んでいれば、全部の一覧とみなす。
const FULL_RATIO = 0.5

const isShortened = atom({ plugin: 'skill-budget-alarm', key: 'isShortened' } as const, false)
const isDismissed = atom({ plugin: 'skill-budget-alarm', key: 'isDismissed' } as const, false)
const fullEntries = atom({ plugin: 'skill-budget-alarm', key: 'fullEntries' } as const, 0)
const frame = atom({ plugin: 'skill-budget-alarm', key: 'frame' } as const, 0)
const lang = atom({ plugin: 'skill-budget-alarm', key: 'lang' } as const, 'en')

type Messages = { title: string; toast: string; body: string; close: string }
const MESSAGES: { en: Messages } & Record<string, Messages | undefined> = {
  en: {
    title: 'SKILLS OVER BUDGET!',
    toast: '🚨 The skill listing is over budget, so some skill descriptions are being cut',
    body: 'The skill listing is over budget, so some skill descriptions are being cut. Turn off skills you do not use with skillOverrides (plugin skills: /plugin), or raise skillListingBudgetFraction.',
    close: 'Close',
  },
  ja: {
    title: 'スキル一覧が上限オーバー！',
    toast: '🚨 スキル一覧が上限を超えて、一部の説明文が切られています',
    body: 'スキル一覧が上限を超えて、一部のスキルの説明文が切られています。使っていないスキルを skillOverrides（プラグインのスキルは /plugin）でオフにするか、skillListingBudgetFraction を上げてください。',
    close: '閉じる',
  },
  zh: {
    title: '技能列表超出预算！',
    toast: '🚨 技能列表超出预算，部分技能描述已被截断',
    body: '技能列表超出预算，部分技能描述已被截断。请用 skillOverrides（插件技能请用 /plugin）关闭不用的技能，或调高 skillListingBudgetFraction。',
    close: '关闭',
  },
  'zh-Hant': {
    title: '技能清單超出預算！',
    toast: '🚨 技能清單超出預算，部分技能說明已被截斷',
    body: '技能清單超出預算，部分技能說明已被截斷。請用 skillOverrides（外掛技能請用 /plugin）停用不需要的技能，或調高 skillListingBudgetFraction。',
    close: '關閉',
  },
  ko: {
    title: '스킬 목록 한도 초과!',
    toast: '🚨 스킬 목록이 한도를 넘어 일부 설명이 잘리고 있습니다',
    body: '스킬 목록이 한도를 넘어 일부 스킬 설명이 잘리고 있습니다. 쓰지 않는 스킬은 skillOverrides(플러그인 스킬은 /plugin)로 끄거나 skillListingBudgetFraction을 올려 주세요.',
    close: '닫기',
  },
  es: {
    title: '¡Lista de skills sin espacio!',
    toast: '🚨 La lista de skills supera su presupuesto y algunas descripciones se están recortando',
    body: 'La lista de skills supera su presupuesto y algunas descripciones se están recortando. Desactiva las skills que no uses con skillOverrides (skills de plugins: /plugin) o aumenta skillListingBudgetFraction.',
    close: 'Cerrar',
  },
  fr: {
    title: 'Liste des compétences saturée !',
    toast: '🚨 La liste des compétences dépasse son budget : certaines descriptions sont tronquées',
    body: 'La liste des compétences dépasse son budget : certaines descriptions sont tronquées. Désactivez les compétences inutilisées avec skillOverrides (compétences de plugins : /plugin) ou augmentez skillListingBudgetFraction.',
    close: 'Fermer',
  },
  de: {
    title: 'Skill-Liste über dem Budget!',
    toast: '🚨 Die Skill-Liste überschreitet ihr Budget, einige Beschreibungen werden gekürzt',
    body: 'Die Skill-Liste überschreitet ihr Budget, einige Beschreibungen werden gekürzt. Schalte ungenutzte Skills mit skillOverrides aus (Plugin-Skills: /plugin) oder erhöhe skillListingBudgetFraction.',
    close: 'Schließen',
  },
  pt: {
    title: 'Lista de skills acima do limite!',
    toast: '🚨 A lista de skills excedeu o limite e algumas descrições foram encurtadas',
    body: 'A lista de skills excedeu o limite e algumas descrições foram encurtadas. Desative as skills que não usa com skillOverrides (skills de plugins: /plugin) ou aumente skillListingBudgetFraction.',
    close: 'Fechar',
  },
}

// 言語は、Claude Code の language 設定（"japanese" や "日本語" のような自由な文字列）を先に見る。
// 設定があるのにどれにも当たらなければ英語にする（ロケールに回すと、その人が選んでいない言語が出るため）。
// 設定が無いときだけ LC_ALL / LC_MESSAGES / LANG のロケールを見る。
const NAMES: [string, RegExp][] = [
  ['zh-Hant', /traditional|繁體|繁体|正體/i],
  ['ja', /\bjapanese\b|日本語/i],
  ['zh', /\b(chinese|mandarin)\b|中文|汉语|漢語|普通话/i],
  ['ko', /\bkorean\b|한국어/i],
  ['es', /\b(spanish|castellano)\b|español|espanol/i],
  ['fr', /\bfrench\b|français|francais/i],
  ['de', /\b(german|deutsch)\b/i],
  ['pt', /\b(portuguese|portugues)\b|português/i],
  ['en', /\benglish\b/i],
]

function fromLocale(value: string): string | undefined {
  // ロケールのコード（ja_JP.UTF-8、pt-BR、zh_TW）は「2 文字 + 区切りか終わり」だけを見る
  const m = /^([a-z]{2})(?:[_.@-]([a-z]+))?/i.exec(value)
  if (m === null || !/^[a-z]{2}(?:[_.@-]|$)/i.test(value)) return undefined
  const code = m[1]!.toLowerCase()
  if (code === 'zh') return /^(tw|hk|mo|hant)$/i.test(m[2] ?? '') ? 'zh-Hant' : 'zh'
  return code in MESSAGES ? code : undefined
}

function pickLang(setting: string | undefined, ...locales: (string | undefined)[]): string {
  const s = setting?.trim()
  if (s) return NAMES.find(([, re]) => re.test(s))?.[0] ?? fromLocale(s) ?? 'en'
  for (const l of locales) {
    const v = l?.trim()
    if (!v || v === 'C' || v === 'POSIX') continue
    return fromLocale(v) ?? 'en'
  }
  return 'en'
}

const FACES = ['(ﾟДﾟ;)', '(;ﾟДﾟ)', '(>_<)', '(°□°)', '(ﾟДﾟ;)', '(;ﾟДﾟ)', '(｡•́︿•̀｡)', '(｡•́︿•̀｡)']
const SIRENS = ['🚨      ', '  🚨    ', '    🚨  ', '      🚨', '    🚨  ', '  🚨    ']
// 色は名前ではなくテーマのキーにする。明るいテーマでも読めるように、色が付くのは見出しと枠だけ
const COLORS = ['error', 'warning', 'claude', 'warning'] as const

// タイマーはモジュールの変数に持つ。reload でタイマーも変数も消えるので、session.start で掛け直す
let timer: { cancel: () => void } | undefined

async function isAnimating($: Dollar): Promise<boolean> {
  if (!(await read($, isShortened)) || (await read($, isDismissed))) return false
  return (await $.session.info()).isScreenReader !== true
}

async function syncTimer($: Dollar) {
  if (!(await isAnimating($))) {
    timer?.cancel()
    timer = undefined
    return
  }
  if (timer !== undefined) return
  timer = $.clock.every(350, () => {
    void update($, frame, n => n + 1)
  })
}

async function detectLang($: Dollar): Promise<string> {
  const setting = await $.settings.read({ key: 'language' })
  return pickLang(
    typeof setting === 'string' ? setting : undefined,
    await $.env.get('LC_ALL'),
    await $.env.get('LC_MESSAGES'),
    await $.env.get('LANG'),
  )
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await syncTimer($)
    return next(e)
  })

  on('session.end', async ($, e, next) => {
    // /clear のあとは新しいセッションになり、session.start は来ない。次の一覧でまた判定する
    if (e.reason === 'clear') {
      await update($, isShortened, () => false)
      await update($, isDismissed, () => false)
      await update($, fullEntries, () => 0)
      await syncTimer($)
    }
    return next(e)
  })

  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    // サブエージェントの一覧は見ない。警告はメインの会話のものだけ
    if (e.agentId === undefined) {
      const entries = (e.text.match(/^- \S/gm) ?? []).length
      const seen = await read($, fullEntries)
      const shortened = await isListingCut($, e.text)
      if (shortened || entries >= seen * FULL_RATIO) {
        await update($, fullEntries, n => Math.max(n, entries))
        const was = await read($, isShortened)
        if (shortened && !was) {
          const code = await detectLang($)
          await update($, lang, () => code)
          await update($, isDismissed, () => false)
          $.ui.toast((MESSAGES[code] ?? MESSAGES.en).toast)
        }
        await update($, isShortened, () => shortened)
        await syncTimer($)
      }
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || !(await read($, isShortened)) || (await read($, isDismissed))) return next(e)
    const n = (await $.session.info()).isScreenReader === true ? 0 : await read($, frame)
    const m = MESSAGES[await read($, lang)] ?? MESSAGES.en
    const { Box, Button, Text } = $.ui.resolve(e)
    const color = COLORS[n % COLORS.length]
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
        {/* 動く部分は幅が変わるので、行末に置いて 1 行に切り詰める。折り返すと帯の高さがコマごとに変わる */}
        <Text color={color} weight="bold" wrap="truncate-end">
          {m.title} {SIRENS[n % SIRENS.length]} {FACES[n % FACES.length]}
        </Text>
        <Text>{m.body}</Text>
        <Box>
          <Button
            key="dismiss"
            role="dismiss"
            label={m.close}
            onPress={async () => {
              await update($, isDismissed, () => true)
              await syncTimer($)
            }}
          />
        </Box>
      </Box>
    )
  })
}
