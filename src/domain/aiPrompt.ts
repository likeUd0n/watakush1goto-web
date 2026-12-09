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

const FOOTER_GUIDE =
  '前置きや挨拶・励ましなどの余計な文章は書かず、要約だけを出力してください。' +
  '最後に1行あけて、次の1行だけをそのまま添えてください：\n' +
  '※この返答をコピーして、アプリの「答えを貼る」に貼り付けてください。'

const PRIORITY_GUIDE =
  '【優先】が付いているメモは必ず要約に含め、【時間があれば】が付いているメモは、ほかに大事なことがなければ含めてください。'

const FORMAT_GUIDE =
  '各項目は「1行目: **要点の見出し（15〜20字）**」「2行目: 補足（短い1文）」の2行で簡潔に書き、長文にしないでください。' +
  'ココロやカラダの数値（例: 2.0、4.0）や細かい日付の羅列、「未入力・記録なし」の注釈は書かず、「元気」「落ち着いている」「しんどい」「だるい」など一般的な言葉で傾向だけを伝えてください。' +
  '本文中にメモの #番号（例: (#1)）は書かないでください。'

const ASK_BOTH =
  '次の精神科・心療内科の診察（5〜10分）とカウンセリングに向けて、下のメモと記録を整理してください。' +
  'まず各メモを【診察】か【カウンセリング】に振り分け、それぞれ大事な順に3つまで要約してください。' +
  '【必ず診察】【必ずカウンセリング】が付いているメモは、指定された相手から動かしてはいけません。' +
  PRIORITY_GUIDE +
  FORMAT_GUIDE +
  '診察は睡眠・調子の変化・薬のこと、カウンセリングは出来事と気持ちを中心にしてください。診断や断定はしないでください。\n' +
  `${FOOTER_GUIDE}\n\n` +
  '出力形式：\n【診察】\nメモ: #番号, #番号\n1. **要点の見出し**\n補足1文\n\n【カウンセリング】\nメモ: #番号\n1. **要点の見出し**\n補足1文'

const ASK_DOC =
  '次の精神科・心療内科の診察（5〜10分）で、医師に伝えたいことを、大事な順に3つまで挙げてください。' +
  PRIORITY_GUIDE +
  FORMAT_GUIDE +
  '睡眠と調子の変化、薬について気になることを優先してください。診断や断定はしないでください。\n' +
  `${FOOTER_GUIDE}\n\n` +
  '出力形式：\n1. **要点の見出し**\n補足1文'

const ASK_COUN =
  '次のカウンセリングで話したいことを、大事な順に3つまで挙げてください。' +
  PRIORITY_GUIDE +
  FORMAT_GUIDE +
  '出来事と、そのときの気持ちを中心にしてください。診断や断定はしないでください。\n' +
  `${FOOTER_GUIDE}\n\n` +
  '出力形式：\n1. **要点の見出し**\n補足1文'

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
  const memoLines =
    data.memos
      .filter((m) => !m.aiExcluded)
      .sort((a, b) => b.priority - a.priority)
      .filter((m) => {
        if (looksLikeCrisis(m.text)) {
          excluded++
          return false
        }
        return true
      })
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

  const ask = both ? ASK_BOTH : kinds[0] === DOC ? ASK_DOC : ASK_COUN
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

/**
 * 答えから【診察】【カウンセリング】の要約と、「メモ: #番号」の振り分けを取り出す。
 * 末尾に付けた貼り付け案内行は自動で取り除く。
 * 見出しがなければ全体を1つの要約として、両方使うときは診察へ、片方ならその相手へ入れる
 */
export function parseAiAnswer(raw: string, kinds: string[]): ParsedAi {
  const text = stripFooter(raw.replace(/\r\n/g, '\n').trim())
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
