import { COUN, DOC, Priority, conditionsOn, kindLabel, lastVisit, type AppData } from '../data/entities'
import { looksLikeCrisis } from './crisis'
import { dateOfMillis, daysSince, md, mdw } from './date'
import { avgBody, avgMind, durJ, level, levelWord, totalMin } from './format'

// 外部のAIアプリに渡す文を作り、返ってきた答えを相手ごとに分ける（Android 版 domain/AiPrompt.kt と同じ）。
// アプリの中でAIは呼ばない。文を作る処理は、ここに独立させておく

/** 渡す文と、危機を示す語があって外した件数 */
export interface AiPrompt {
  text: string
  excluded: number
}

const FOOTER_LINE_TEXT = '※この返答をコピーして、アプリの「答えを貼る」に貼り付けてください。'

/** 指示文。目的1文＋箇条書きのルール＋出力形式。固定・優先度のルールは該当メモがあるときだけ入れる */
function buildPromptAsk(kinds: string[], hasPinned: boolean, hasPriority: boolean): string {
  const both = kinds.length >= 2
  const intro = both
    ? '次の精神科・心療内科の診察（5〜10分）とカウンセリングに向けて、下のメモと記録を整理してください。'
    : kinds[0] === DOC
      ? '次の精神科・心療内科の診察（5〜10分）で、医師に伝えたいことを大事な順に3つまで整理してください。'
      : '次のカウンセリングで話したいことを、大事な順に3つまで整理してください。'
  const rules: string[] = []
  if (both) rules.push('メモを【診察】（睡眠・調子・薬）と【カウンセリング】（出来事・気持ち）に振り分け、それぞれ大事な順に3つまで要約する')
  else if (kinds[0] === DOC) rules.push('睡眠・調子の変化・薬のことを優先する')
  else rules.push('出来事とそのときの気持ちを中心にする')
  if (hasPinned) rules.push('【必ず診察】【必ずカウンセリング】のメモは指定の相手から動かさない')
  if (hasPriority) rules.push('【優先】は必ず含め、【時間があれば】は余裕があれば含める')
  rules.push('各項目は「1行目: **短い見出し（15〜20字）**」「2行目: 補足1文」の2行にする')
  rules.push(
    both
      ? '細かい日付の羅列・未入力の注釈・本文中の #番号・診断や断定は書かず、全体の傾向を簡潔にまとめる'
      : '細かい日付の羅列・未入力の注釈・診断や断定は書かず、全体の傾向を簡潔にまとめる',
  )
  rules.push('要約はコードブロック（```）の中に出力し、前置きや挨拶は書かない。最後にコードブロックの外で1行あけて下の案内行だけを添える')
  const format = both
    ? `\`\`\`\n【診察】\nメモ: #番号, #番号\n1. **短い見出し**\n補足1文\n\n【カウンセリング】\nメモ: #番号\n1. **短い見出し**\n補足1文\n\`\`\`\n\n${FOOTER_LINE_TEXT}`
    : `\`\`\`\n1. **短い見出し**\n補足1文\n\`\`\`\n\n${FOOTER_LINE_TEXT}`
  return `${intro}\n\nルール：\n${rules.map((r) => `- ${r}\n`).join('')}\n出力形式：\n${format}`
}

/**
 * 渡す文を作る。指示文＋前回のアドバイス＋未相談のメモ＋前回からの記録。
 * 両方使うときは、前回から長いほうの期間をまとめて渡し、メモに #番号 を付けて振り分けてもらう。
 * dateOf はメモの作成日時を日付にする関数(テストで時差を固定するため)
 */
export function buildAiPrompt(
  data: AppData,
  kinds: string[],
  today: string,
  dateOf: (ms: number) => string = dateOfMillis,
): AiPrompt {
  if (kinds.length === 0) throw new Error('kinds is empty')
  const both = kinds.length >= 2
  const days = kinds
    .map((k) => daysSince(lastVisit(data, k)?.date, today))
    .reduce((a, b) => (b.length > a.length ? b : a))
  let excluded = 0

  // 「AIに渡さない」メモは外す。優先度の高い順に並べる
  const activeMemos = data.memos
    .filter((m) => !m.aiExcluded)
    .sort((a, b) => b.priority - a.priority)
    .filter((m) => {
      if (looksLikeCrisis(m.text)) {
        excluded++
        return false
      }
      return true
    })
  const hasPinned = both && activeMemos.some((m) => m.pinned && m.kind != null)
  const hasPriority = activeMemos.some((m) => m.priority !== Priority.NORMAL)
  const memoLines =
    activeMemos
      .map((m) => {
        const d = md(dateOf(m.createdAt))
        const route = both && m.pinned && m.kind != null ? `【必ず${kindLabel(m.kind)}】 ` : ''
        const pin = route + (m.priority === Priority.HIGH ? '【優先】 ' : m.priority === Priority.LOW ? '【時間があれば】 ' : '')
        return both ? `[#${m.id}] ${pin}${d} ${m.text}` : `${pin}${d} ${m.text}`
      })
      .join('\n') || '(なし)'

  const moodWord = (avg: number | null) => (avg == null ? '-' : levelWord(level(avg)))
  const recordLines = [...days]
    .reverse()
    .flatMap((d) => {
      const sr = data.sleeps[d]
      const conds = conditionsOn(data, d)
      if (!sr && conds.length === 0) return []
      const t = sr ? totalMin(sr) : 0
      const sleep = t > 0 ? durJ(t) : '-'
      const notes = conds
        .map((c) => c.note)
        .filter((n) => {
          if (n === '') return false
          if (looksLikeCrisis(n)) {
            excluded++
            return false
          }
          return true
        })
        .join(' / ')
      const line = `${md(d)} ココロ${moodWord(avgMind(conds))} カラダ${moodWord(avgBody(conds))} 睡眠 ${sleep}`
      return [notes !== '' ? `${line} ${notes}` : line]
    })
    .join('\n')

  const prevs = kinds
    .flatMap((k) => {
      const v = lastVisit(data, k)
      return v ? [`― 前回の${kindLabel(k)}（${mdw(v.date)}）でのアドバイス ―\n${v.feedback}`] : []
    })
    .join('\n\n')

  const ask = buildPromptAsk(kinds, hasPinned, hasPriority)
  let text = ask
  if (prevs !== '') text += `\n\n${prevs}`
  text += `\n\n― メモ ―\n${memoLines}`
  text += `\n\n― 記録（${md(days[0])}〜${md(days[days.length - 1])}） ―\n${recordLines}`
  return { text, excluded }
}

/** AIの答えを分けたもの。summaries は相手ごとの要約、tags は「メモ: #番号」で分かったメモの相手 */
export interface ParsedAi {
  summaries: Record<string, string>
  tags: Map<number, string>
}

// 【診察】 / [カウンセリング] / 診察向け: / **【診察】** / ## 診察 などの見出し（後ろに「メモ:」が同行で続く場合も含む）
const SECTION = /^[ \t#*]*(?:【|\[)?(診察|カウンセリング)(?:向け)?(?:】|\])?[*]*[：:]?(?=[ \t]*(?:$|[*・-]*メモ[*]*[：:]))/gm
const MEMO_LINE = /^[ \t*・-]*メモ[*]*[：:]/
const MEMO_ID = /#(\d+)/g
const FOOTER_LINE = /^[ \t*・※-]*この返答をコピーして.*/
const HR_LINE = /^[ \t]*[-*_―─]{3,}[ \t]*$/

const isBlank = (s: string) => s.trim() === ''

function stripFooter(text: string): string {
  const lines = text.split('\n')
  while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop()
  while (lines.length > 0 && (FOOTER_LINE.test(lines[lines.length - 1]) || HR_LINE.test(lines[lines.length - 1]))) {
    lines.pop()
    while (lines.length > 0 && isBlank(lines[lines.length - 1])) lines.pop()
  }
  return lines.join('\n').trim()
}

const MD_ESCAPE = /\\([.\-()[\]*#:_!~+])/g
const MD_LINE_BREAK = /[ \t]*\\(?=\n|$)/g
const CODE_FENCE_LINE = /^[ \t]*```[^\n]*$/
const unescapeMarkdown = (s: string): string => s.replace(MD_LINE_BREAK, '').replace(MD_ESCAPE, '$1')

const stripCodeFences = (s: string): string =>
  s
    .split('\n')
    .filter((line) => !CODE_FENCE_LINE.test(line))
    .join('\n')
    .trim()

/**
 * 答えから【診察】【カウンセリング】の要約と、「メモ: #番号」の振り分けを取り出す。
 * 末尾に付けた貼り付け案内行やコードブロックのフェンス行は自動で取り除く。
 * 見出しがなければ全体を1つの要約として、両方使うときは診察へ、片方ならその相手へ入れる
 */
export function parseAiAnswer(raw: string, kinds: string[]): ParsedAi {
  const text = stripCodeFences(stripFooter(unescapeMarkdown(raw.replace(/\r\n/g, '\n')).trim()))
  const hits = [...text.matchAll(SECTION)]
  if (hits.length === 0) {
    const target = kinds.length >= 2 ? DOC : kinds[0]
    return { summaries: { [target]: text }, tags: new Map() }
  }
  const summaries: Record<string, string> = {}
  const tags = new Map<number, string>()
  hits.forEach((h, i) => {
    const kind = h[1] === '診察' ? DOC : COUN
    const end = i + 1 < hits.length ? hits[i + 1].index! : text.length
    const body = text.substring(h.index! + h[0].length, end)
    const kept = body
      .split('\n')
      .filter((line) => {
        if (MEMO_LINE.test(line)) {
          for (const m of line.matchAll(MEMO_ID)) tags.set(Number(m[1]), kind)
          return false
        }
        return true
      })
      .join('\n')
      .trim()
    if (kept !== '') summaries[kind] = kept
  })
  return { summaries, tags }
}

/** 画面表示用に構造化したAI整理の1項目 */
export interface AiSummaryItem {
  number: string | null
  heading: string
  body: string
}

const ITEM_HEAD =
  /^[ \t]*(?:#+[ \t]+)?(\*\*)?(?:([0-9０-９]+)(?:[.．)）](?:\*\*)?[ \t　]+|[．）](?:\*\*)?[ \t　]*|[.)](?:\*\*)?(?=\*\*))|([・•])[ \t　]*|([-*])[ \t　]+)(.*)$/
const INLINE_MEMO_REF = /[ \t]*[（([]\s*(?:メモ\s*[:：]\s*)?#\d+(?:\s*[,、・\s]+#\d+)*\s*[）)\]]/g
const BOLD_LEAD = /^\*\*(.+?)\*\*(?:[：:\s　]+(.*))?$/
const COLON_LEAD = /^([^。、\n]{2,28})[：:][ \t　]*(.+)$/
const SPACE_LEAD = /^([^。、！？!?\s　]{3,26})[ \t　]+(.{8,})$/

const toAsciiDigits = (s: string): string => s.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))

const cleanSummaryText = (s: string): string =>
  unescapeMarkdown(s).replace(INLINE_MEMO_REF, '').replaceAll('**', '').replace(/[ \t]{2,}/g, ' ').replaceAll(' 。', '。').trim()

/**
 * 保存済みのAI整理テキストを、見やすい項目リスト（番号・見出し・補足）に分解する。
 * 本文中の (#1, #5) などのメモ番号参照や Markdown 記号・エスケープ（`1\.` 等）は表示用に取り除く。
 */
export function parseAiSummaryItems(text: string): AiSummaryItem[] {
  const lines = stripCodeFences(unescapeMarkdown(text.replace(/\r\n/g, '\n'))).split('\n')
  const rawItems: { number: string | null; isListItem: boolean; lines: string[] }[] = []
  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (line === '') continue
    const m = ITEM_HEAD.exec(line)
    if (m) {
      const leadBold = m[1] ?? ''
      const num = m[2] ? toAsciiDigits(m[2]) : null
      const restOfLine = (m[5] ?? '').trim()
      const normalizedFirst = leadBold !== '' && !restOfLine.startsWith('**') && restOfLine.includes('**') ? `**${restOfLine}` : restOfLine
      rawItems.push({ number: num, isListItem: true, lines: [normalizedFirst] })
    } else if (rawItems.length > 0) {
      rawItems[rawItems.length - 1].lines.push(line)
    } else {
      rawItems.push({ number: null, isListItem: false, lines: [line] })
    }
  }
  return rawItems.flatMap((item) => {
    const first = item.lines[0]
    const rest = item.lines.slice(1).map(cleanSummaryText).join('\n').trim()
    const bold = BOLD_LEAD.exec(first)
    let heading: string
    let body: string
    if (bold) {
      heading = cleanSummaryText(bold[1]).replace(/[:：]+$/, '')
      body = [cleanSummaryText(bold[2] ?? ''), rest].filter((s) => s !== '').join('\n')
    } else if (item.isListItem && rest !== '') {
      heading = cleanSummaryText(first)
      body = rest
    } else if (!item.isListItem) {
      heading = ''
      body = item.lines.map(cleanSummaryText).join('\n').trim()
    } else {
      const cleaned = cleanSummaryText(first)
      const colon = COLON_LEAD.exec(cleaned)
      const space = colon ? null : SPACE_LEAD.exec(cleaned)
      if (colon) {
        heading = colon[1].trim()
        body = colon[2].trim()
      } else if (space && /[^\x00-\x7f]/.test(space[1])) {
        heading = space[1].trim()
        body = space[2].trim()
      } else {
        heading = ''
        body = cleaned
      }
    }
    return heading === '' && body === '' ? [] : [{ number: item.number, heading, body }]
  })
}

const ADVICE_FOOTER_GUIDE =
  '前置きや挨拶は書かず、要約だけを出力してください。' +
  '最後に1行あけて、次の1行だけをそのまま添えてください：\n' +
  '※この返答をコピーして、アプリの「要約を貼る」に貼り付けてください。'

/** アドバイスが3行以上相当の長文か判定する（空や「-」は false） */
export function isLongAdvice(text: string): boolean {
  const t = text.trim()
  if (t === '' || t === '-') return false
  return t.split('\n').length >= 3 || t.length >= 60
}

/** 長いアドバイスを外部AIで3行以内に要約するためのプロンプトを作る */
export function buildAdviceSummaryPrompt(kind: string, date: string, feedback: string): AiPrompt {
  let excluded = 0
  const safe = feedback
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => {
      if (!isBlank(line) && looksLikeCrisis(line)) {
        excluded++
        return false
      }
      return true
    })
    .join('\n')
    .trim()
  const text =
    `次の${kindLabel(kind)}（${mdw(date)}）でもらったアドバイスが長いため、` +
    'あとで見返しやすいように大事なポイントだけを3行以内（箇条書き・各1文）で簡潔にまとめてください。' +
    '元の意図や具体的な指示（薬・生活の工夫など）は落とさないでください。\n' +
    ADVICE_FOOTER_GUIDE +
    '\n\n― アドバイス ―\n' +
    (safe || '(なし)')
  return { text, excluded }
}

/** AIが返したアドバイス要約から貼り付け案内行や余計な区切り線を取り除く */
export const parseAdviceSummary = (raw: string): string => stripFooter(raw.replace(/\r\n/g, '\n').trim())
