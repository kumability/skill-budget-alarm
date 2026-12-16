import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

// 前提: エンジンはスキル一覧をモデルに渡す前に、type が 'skill_listing' の prompt.attachment を起こす。
// 上限（skillListingBudgetFraction）を超えた一覧は、2 通りの形になる（Claude Code 2.1.348 で上限を変えて確かめた）。
// - 少し超えたとき: 一部の説明文の末尾が「…」で切られ、本文に「This list is shortened」が入る
// - 大きく超えたとき: 説明文が丸ごと外れて「- 名前」だけの行になり、上の文は入らない
// 文言や形が変わると、この mod は何も出さなくなる。
const MARK = 'This list is shortened'

// 一覧には、セッションの頭やコンパクションのあとに送る「全部の一覧」と、スキルが増えたときの「差分」がある。
// attachment には見分ける目印が無いので、$.session.usage が返す今のスキルの総数と、一覧に並ぶ数を比べる
// （2.1.348 で、全部の一覧は総数と同じ数、差分は 1〜5 個だった）。総数の半分以上が並んでいれば全部の一覧とみなす。
const FULL_RATIO = 0.5

// $.session.usage が返すスキル 1 つ分。source が 'plugin' のスキルには skillOverrides が効かない（2.1.348 で確かめた）
export type SkillInfo = { name: string; source: string }

export type Analysis = { isFull: boolean; cut: string[] }

// 一覧の本文を、実在するスキル名と突き合わせて読む。説明文の続きの行が「- 」で始まっていても、スキル名でなければ数えない。
// 名前だけの行は skillOverrides の "name-only" でも出るので、プラグイン以外のスキルを自分でそう設定したものは数えない。
// キーは一覧に出る名前そのままで照らす（プラグインの接頭辞を外したキーは、プラグインのスキルに効かないため見ない）。
export function analyzeListing(text: string, skills: SkillInfo[], overrides: Record<string, unknown>): Analysis {
  const byName = new Map(skills.map(s => [s.name, s]))
  const hasMark = text.includes(MARK)
  // スキルごとに、自分の行の形を集める。説明文の中にほかのスキル名だけの箇条書きがあっても、
  // そのスキル自身の説明つきの行があれば、名前だけの行としては扱わない
  const seen = new Map<string, { listedName: string; skill: SkillInfo; hasDesc: boolean; isCutDesc: boolean }>()
  for (const line of text.split('\n')) {
    if (!line.startsWith('- ')) continue
    const rest = line.slice(2)
    // 名前は「: 」の前まで（名前に空白があっても読める）。正規表現で名前の形を決めず、実在するスキル名と照らす
    const at = rest.indexOf(': ')
    const listedName = (at < 0 ? rest : rest.slice(0, at)).trim()
    const desc = at < 0 ? undefined : rest.slice(at + 2)
    // claude.ai から同期したスキルは、usage では「xlsx」、一覧では「anthropic-skills:xlsx」と、接頭辞の付き方が違うことがある
    // （2.1.348 で確かめた）。そのままの名前で見つからなければ、最初の「:」より後ろで引き直す。プラグインのスキルは usage でも接頭辞付きなので引き直さない
    const bare = byName.get(listedName.slice(listedName.indexOf(':') + 1))
    const skill = byName.get(listedName) ?? (bare?.source === 'plugin' ? undefined : bare)
    if (skill === undefined) continue
    const entry = seen.get(skill.name) ?? { listedName, skill, hasDesc: false, isCutDesc: false }
    if (desc !== undefined) {
      entry.hasDesc = true
      // もともと「…」で終わる説明文もあるので、目印の文があるときだけ切られたとみなす
      if (hasMark && desc.trimEnd().endsWith('…')) entry.isCutDesc = true
    }
    seen.set(skill.name, entry)
  }
  const cut: string[] = []
  for (const { listedName, skill, hasDesc, isCutDesc } of seen.values()) {
    if (isCutDesc) cut.push(listedName)
    else if (!hasDesc) {
      const isChosen =
        skill.source !== 'plugin' && (overrides[listedName] === 'name-only' || overrides[skill.name] === 'name-only')
      if (!isChosen) cut.push(listedName)
    }
  }
  const isFull = skills.length > 0 && seen.size >= skills.length * FULL_RATIO
  // 「…」で終わる説明文が見つからなくても、目印の文があれば切られている（名前が拾えないだけ）
  const isCut = cut.length > 0 || hasMark
  return { isFull, cut: isCut && cut.length === 0 ? ['?'] : cut }
}

const isShortened = atom({ plugin: 'skill-budget-alarm', key: 'isShortened' } as const, false)
const isDismissed = atom({ plugin: 'skill-budget-alarm', key: 'isDismissed' } as const, false)
const cutNames = atom({ plugin: 'skill-budget-alarm', key: 'cutNames' } as const, [] as string[])
const frame = atom({ plugin: 'skill-budget-alarm', key: 'frame' } as const, 0)
const lang = atom({ plugin: 'skill-budget-alarm', key: 'lang' } as const, 'en')

type Dollar = Parameters<Hook<'session.start'>>[0]

type Messages = { title: string; toast: string; body: string; close: string }
const MESSAGES: { en: Messages } & Record<string, Messages | undefined> = {
  en: {
    title: 'SKILLS OVER BUDGET!',
    toast: '🚨 The skill listing is over budget, so some skill descriptions are being cut',
    body: 'The skill listing is over budget, so some skill descriptions are being cut. In skillOverrides, set skills you rarely use to "name-only" or "off" (for plugin skills, turn the plugin off in /plugin), or raise skillListingBudgetFraction.',
    close: 'Close',
  },
  ja: {
    title: 'スキル一覧が上限オーバー！',
    toast: '🚨 スキル一覧が上限を超えて、一部の説明文が省かれています',
    body: 'スキル一覧が上限を超えて、一部のスキルの説明文が省かれています。あまり使わないスキルを skillOverrides で "name-only" か "off" にするか（プラグインのスキルは /plugin でプラグインをオフ）、skillListingBudgetFraction を上げてください。',
    close: '閉じる',
  },
  zh: {
    title: '技能列表超出预算！',
    toast: '🚨 技能列表超出预算，部分技能描述已被截断',
    body: '技能列表超出预算，部分技能描述已被截断。请在 skillOverrides 中把不常用的技能设为 "name-only" 或 "off"（插件技能请在 /plugin 中关闭该插件），或调高 skillListingBudgetFraction。',
    close: '关闭',
  },
  'zh-Hant': {
    title: '技能清單超出預算！',
    toast: '🚨 技能清單超出預算，部分技能說明已被截斷',
    body: '技能清單超出預算，部分技能說明已被截斷。請在 skillOverrides 中將不常用的技能設為 "name-only" 或 "off"（外掛技能請在 /plugin 中停用該外掛），或調高 skillListingBudgetFraction。',
    close: '關閉',
  },
  ko: {
    title: '스킬 목록 한도 초과!',
    toast: '🚨 스킬 목록이 한도를 넘어 일부 설명이 잘리고 있습니다',
    body: '스킬 목록이 한도를 넘어 일부 스킬 설명이 잘리고 있습니다. 자주 쓰지 않는 스킬을 skillOverrides에서 "name-only" 또는 "off"로 설정하거나(플러그인 스킬은 /plugin에서 플러그인을 끄세요) skillListingBudgetFraction을 올려 주세요.',
    close: '닫기',
  },
  es: {
    title: '¡Lista de skills fuera de presupuesto!',
    toast: '🚨 La lista de skills supera su presupuesto y algunas descripciones se están recortando',
    body: 'La lista de skills supera su presupuesto y algunas descripciones se están recortando. En skillOverrides, pon en "name-only" u "off" las skills que uses poco (para skills de plugins, desactiva el plugin en /plugin), o aumenta skillListingBudgetFraction.',
    close: 'Cerrar',
  },
  fr: {
    title: 'Liste des skills hors budget\u00a0!',
    toast: '🚨 La liste des skills dépasse son budget\u00a0: certaines descriptions sont tronquées',
    body: 'La liste des skills dépasse son budget\u00a0: certaines descriptions sont tronquées. Dans skillOverrides, passez les skills peu utilisés à "name-only" ou "off" (pour les skills de plugins, désactivez le plugin dans /plugin), ou augmentez skillListingBudgetFraction.',
    close: 'Fermer',
  },
  de: {
    title: 'Skill-Liste über dem Budget!',
    toast: '🚨 Die Skill-Liste überschreitet ihr Budget, daher werden einige Beschreibungen gekürzt',
    body: 'Die Skill-Liste überschreitet ihr Budget, daher werden einige Beschreibungen gekürzt. Setze selten genutzte Skills in skillOverrides auf "name-only" oder "off" (bei Plugin-Skills schalte das Plugin in /plugin aus) oder erhöhe skillListingBudgetFraction.',
    close: 'Schließen',
  },
  pt: {
    title: 'Lista de skills acima do limite!',
    toast: '🚨 A lista de skills está acima do limite e algumas descrições estão sendo cortadas',
    body: 'A lista de skills está acima do limite e algumas descrições estão sendo cortadas. Em skillOverrides, defina as skills que você usa pouco como "name-only" ou "off" (para skills de plugins, desative o plugin em /plugin) ou aumente skillListingBudgetFraction.',
    close: 'Fechar',
  },
}

// 言語は、Claude Code の language 設定（"japanese" や "日本語" のような自由な文字列）を先に見る。
// 設定があるのにどれにも当たらなければ英語にする（ロケールに回すと、その人が選んでいない言語が出るため）。
// 設定が無いときだけ LC_ALL / LC_MESSAGES / LANG のロケールを見る。
const NAMES: [string, RegExp][] = [
  // 「traditional」だけでは英語の言い回しにも当たるので、中国語と組で見る
  ['zh-Hant', /traditional\s*chinese|chinese.*(traditional|taiwan|hong\s*kong)|mandarin.*(taiwan|hong\s*kong)|繁體|繁体|繁中|正體|台灣|臺灣|台湾|香港|粵語|cantonese/i],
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
    // C と POSIX（C.UTF-8 なども）は「言語を決めていない」の意味なので、次の変数を見る
    if (!v || /^(C|POSIX)([._@]|$)/.test(v)) continue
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
  // 呼び出しが重なると、古い判断のままタイマーが残ることがあるので、毎回状態を見て、要らなければ自分で止まる
  // 止めるのは自分自身だけにする。判断の間に別のタイマーが作られていたら、そちらは残す
  const t: { cancel(): void } = $.clock.every(350, () => {
    void (async () => {
      if (await isAnimating($)) await update($, frame, n => n + 1)
      else {
        t.cancel()
        if (timer === t) timer = undefined
      }
    })()
  })
  timer = t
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
    // /clear と /resume のあとは別の会話になり、session.start は来ない。状態を戻して、次の一覧でまた判定する
    if (e.reason === 'clear' || e.reason === 'resume') {
      await update($, isShortened, () => false)
      await update($, isDismissed, () => false)
      await update($, cutNames, () => [])
      await syncTimer($)
    }
    return next(e)
  })

  on('prompt.attachment', { type: 'skill_listing' }, async ($, e, next) => {
    // サブエージェントの一覧は見ない。警告はメインの会話のものだけ
    if (e.agentId === undefined) {
      const usage = await $.session.usage({ breakdown: 'summary' })
      const skills: SkillInfo[] = (usage.context?.breakdown?.skills?.skillFrontmatter ?? []).map(s => ({
        name: s.name,
        source: String(s.source),
      }))
      const overrides = ((await $.settings.read({ key: 'skillOverrides' })) ?? {}) as Record<string, unknown>
      const { isFull, cut } = analyzeListing(e.text, skills, overrides)
      if (isFull) {
        const shortened = cut.length > 0
        const was = await read($, isShortened)
        if (shortened && !was) {
          const code = await detectLang($)
          await update($, lang, () => code)
          await update($, isDismissed, () => false)
          $.ui.toast((MESSAGES[code] ?? MESSAGES.en).toast)
        }
        await update($, cutNames, () => cut)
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
    const names = await read($, cutNames)
    const { Box, Button, Text } = $.ui.resolve(e)
    const color = COLORS[n % COLORS.length]
    return (
      <Box flexDirection="column" borderStyle="round" borderColor={color} paddingX={1}>
        {/* 動く部分は幅が変わるので、行末に置いて 1 行に切り詰める。折り返すと帯の高さがコマごとに変わる */}
        <Text color={color} weight="bold" wrap="truncate-end">
          {m.title} {SIRENS[n % SIRENS.length]} {FACES[n % FACES.length]}
        </Text>
        <Text>{m.body}</Text>
        {names.length > 0 && names[0] !== '?' ? (
          <Text dimColor wrap="truncate-end">
            ✂ {names.slice(0, 8).join(', ')}
            {names.length > 8 ? ` +${names.length - 8}` : ''}
          </Text>
        ) : null}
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
