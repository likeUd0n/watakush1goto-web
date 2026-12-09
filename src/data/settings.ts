import { COUN, DOC } from './entities'

/** AI連携で開くアプリ。url が null のときは毎回 OS の共有画面で選ぶ */
export type AiApp = 'chatgpt' | 'gemini' | 'claude' | 'choose'

export interface AiAppInfo {
  code: AiApp
  label: string
  url: string | null
  badge: string
  color: string
}

/** Android 版 data/Settings.kt の AiApp と同じ並び。ブラウザ版はアプリの代わりに Web 版を開く */
export const AI_APPS: AiAppInfo[] = [
  { code: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/', badge: 'G', color: '#10A37F' },
  { code: 'gemini', label: 'Gemini', url: 'https://gemini.google.com/app', badge: '✦', color: '#4E7BF2' },
  { code: 'claude', label: 'Claude', url: 'https://claude.ai/new', badge: 'C', color: '#C96A42' },
  { code: 'choose', label: '毎回選ぶ', url: null, badge: '⋯', color: '#64748B' },
]

export const aiAppInfo = (code: AiApp): AiAppInfo => AI_APPS.find((a) => a.code === code) ?? AI_APPS[0]

/**
 * アプリ設定。localStorage に置き、バックアップの JSON には入れない(Android 版と同じ)。
 * 「使うもの」をオフにしても記録は消さず、見せないだけにする
 */
export interface AppSettings {
  useDoc: boolean
  useCoun: boolean
  onboardingDone: boolean
  aiGuideDone: boolean
  /** 使うAIアプリを一度選んだか(選ぶまでは「AIで整理」の前に選択シートを出す) */
  aiAppSelected: boolean
  aiApp: AiApp
  /** 初めて開いたときのホーム画面追加の案内を閉じたか */
  installGuideDone: boolean
  /** 最後に書き出した日時(ミリ秒)。まだなら null */
  lastExportAt: number | null
}

const KEY = 'watakush1goto.settings'

const DEFAULTS: AppSettings = {
  useDoc: true,
  useCoun: true,
  onboardingDone: false,
  aiGuideDone: false,
  aiAppSelected: false,
  aiApp: 'chatgpt',
  installGuideDone: false,
  lastExportAt: null,
}

/** いま使っている相手(診察 → カウンセリングの順) */
export function kindsOf(s: AppSettings): string[] {
  const out: string[] = []
  if (s.useDoc) out.push(DOC)
  if (s.useCoun) out.push(COUN)
  return out
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : { ...DEFAULTS }
  } catch {
    return { ...DEFAULTS }
  }
}

export function saveSettings(s: AppSettings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // 保存できない環境(プライベートモードなど)では、開いているあいだだけ覚えておく
  }
}
