import { useEffect, useState } from 'preact/hooks'
import type { Visit } from '../data/entities'
import { AI_APPS, aiAppInfo, type AiApp } from '../data/settings'
import { buildAdviceSummaryPrompt, parseAdviceSummary, type AiPrompt } from '../domain/aiPrompt'
import { useBackClose } from '../nav'
import { saveAiAnswer, toast, updateVisit } from '../store'
import { Icon } from '../ui/icons'
import { CrisisBox, MiniButton, NoteField, PrimaryButton, Sheet, SheetActions, SubButton } from '../ui/parts'

// 「AIで整理」「アドバイスを要約」のシート（Android 版 ui/screens/AiSheets.kt と同じ流れ）。
// ブラウザはほかのアプリを直接開けないので、コピーしてから選んだAIの Web 版を開く(スマホでは入っていればアプリが開く)

/** AIアプリの識別バッジ */
export function AiAppIcon({ app, size = 24 }: { app: AiApp; size?: number }) {
  const a = aiAppInfo(app)
  return (
    <span class="ai-app-icon" style={{ width: `${size}px`, height: `${size}px`, background: a.color, fontSize: `${size >= 24 ? 13 : 11}px` }} aria-hidden="true">
      {a.badge}
    </span>
  )
}

/** 初回のみ（および設定画面から）表示する「使うAIアプリ」選択シート */
export function AiAppPickerSheet(p: { initial: AiApp; confirmLabel: string; onConfirm: (app: AiApp) => void; onDismiss: () => void }) {
  const [selected, setSelected] = useState(p.initial)
  return (
    <Sheet title="使うAIアプリ" onDismiss={p.onDismiss}>
      <p class="body-small">
        選んだアプリをワンタップで開きます。
        <br />
        あとで設定から変更できます。
      </p>
      <div class="ai-app-grid" role="radiogroup" aria-label="使うAIアプリ">
        {AI_APPS.map((a) => (
          <button type="button" role="radio" aria-checked={a.code === selected} class={`ai-app-choice ${a.code === selected ? 'on' : ''}`} onClick={() => setSelected(a.code)}>
            <AiAppIcon app={a.code} />
            <span>{a.label}</span>
          </button>
        ))}
      </div>
      <PrimaryButton text={p.confirmLabel} wide onClick={() => p.onConfirm(selected)} />
    </Sheet>
  )
}

/** 「AIで整理」シート（ステップ1: コピー＆AIアプリを開く → ステップ2: 返答を貼り付けて保存） */
export function AiShareSheet(p: { prompt: AiPrompt; kinds: string[]; aiApp: AiApp; onDismiss: () => void }) {
  return (
    <AiStepFlowSheet
      title="AIで整理"
      prompt={p.prompt}
      excludedUnit="件"
      pasteLabel="返答を貼り付け"
      footerNote="AIアプリに渡した内容は、そのAIの会社に送られます。"
      aiApp={p.aiApp}
      onSave={(raw) => {
        saveAiAnswer(raw.trim(), p.kinds)
        p.onDismiss()
      }}
      onDismiss={p.onDismiss}
    />
  )
}

/** 長いアドバイスを外部AIで要約し、そのまま結果を貼って上書きするシート（元に戻す対応） */
export function AdviceSummarySheet(p: { visit: Visit; aiApp: AiApp; onDismiss: () => void }) {
  const [prompt] = useState(() => buildAdviceSummaryPrompt(p.visit.kind, p.visit.date, p.visit.feedback))
  return (
    <AiStepFlowSheet
      title="アドバイスを要約"
      prompt={prompt}
      excludedUnit="行"
      pasteLabel="要約を貼り付け"
      footerNote="※保存しても下の「元に戻す」から元の文に戻せます。"
      aiApp={p.aiApp}
      transformPaste={parseAdviceSummary}
      onSave={(raw) => {
        const cleaned = parseAdviceSummary(raw)
        if (cleaned === '') return
        updateVisit(p.visit, p.visit.date, cleaned, '要約を反映しました')
        p.onDismiss()
      }}
      onDismiss={p.onDismiss}
    />
  )
}

/** 次にすること（1/2 → 2/2）を上に出し、済んだステップ1をたたんで貼り付けに集中させる共通シート */
function AiStepFlowSheet(p: {
  title: string
  prompt: AiPrompt
  excludedUnit: string
  pasteLabel: string
  footerNote: string
  aiApp: AiApp
  transformPaste?: (s: string) => string
  onSave: (raw: string) => void
  onDismiss: () => void
}) {
  const [step, setStep] = useState<1 | 2>(1)
  const [pasted, setPasted] = useState('')
  const [preview, setPreview] = useState(false)
  const app = aiAppInfo(p.aiApp)
  const canRead = typeof navigator.clipboard?.readText === 'function'

  return (
    <Sheet title={p.title} onDismiss={p.onDismiss}>
      {/* 上部：次にすること＋2ステップのプログレスバー */}
      <div class="next-step" aria-live="polite">
        <span class="next-step-count">次にすること（{step} / 2）</span>
        <b>{step === 1 ? 'コピーしてAIアプリへ貼る' : '返答を貼り付けて保存'}</b>
        <span class="next-step-bar" aria-hidden="true">
          <i class={step === 1 ? 'on' : 'done'} />
          <i class={step === 2 ? 'on' : ''} />
        </span>
      </div>

      {p.prompt.excluded > 0 && (
        <>
          <p class="body-small">
            {p.prompt.excluded}
            {p.excludedUnit}の文は外しました。
          </p>
          <CrisisBox />
        </>
      )}

      {/* ステップ1（済んだら薄い1行にたたむ） */}
      {step === 1 ? (
        <div class="step-box active row gap8">
          <button
            type="button"
            class="open-ai-btn grow"
            aria-label={`${app.label}を開く（文章をコピー）`}
            onClick={() => {
              openAiApp(p.aiApp, p.prompt.text)
              setStep(2)
            }}
          >
            <AiAppIcon app={p.aiApp} />
            <span>開く</span>
          </button>
          <button
            type="button"
            class="circle-btn"
            aria-label="コピーだけする"
            title="コピーだけする"
            onClick={async () => {
              toast((await copyText(p.prompt.text)) ? 'コピーしました' : 'コピーできませんでした')
              setStep(2)
            }}
          >
            <Icon name="copy" size={19} />
          </button>
          <button type="button" class="circle-btn" aria-label="送る内容を確認" title="送る内容を確認" onClick={() => setPreview(true)}>
            <Icon name="eye" size={19} />
          </button>
        </div>
      ) : (
        <div class="step-done">
          <span class="row gap6 dim">
            <AiAppIcon app={p.aiApp} size={20} />
            <b class="small muted">✓ コピー済み</b>
          </span>
          <button type="button" class="again-btn" onClick={() => setStep(1)}>
            もう一度
          </button>
        </div>
      )}

      {/* ステップ2（ステップ1の間は薄くし、戻ってきたら主役にする） */}
      <div class={`step-box col gap8 ${step === 2 ? 'active' : 'idle'}`}>
        <div class="row gap8">
          <b class={`small grow ${step === 2 ? 'accent' : ''}`}>{p.pasteLabel}</b>
          {canRead && (
            <button
              type="button"
              class={`paste-btn ${step === 2 ? 'on' : ''}`}
              aria-label="クリップボードから貼り付け"
              onClick={async () => {
                let clip = ''
                try {
                  clip = await navigator.clipboard.readText()
                } catch {
                  toast('読めませんでした。入力欄を長押しして貼り付けてください')
                  return
                }
                if (clip.trim() === '' || clip === p.prompt.text) {
                  toast('貼り付けできる文がありません')
                  return
                }
                setPasted(p.transformPaste ? p.transformPaste(clip) : clip)
                setStep(2)
              }}
            >
              <Icon name="paste" size={16} />
              <span>貼る</span>
            </button>
          )}
        </div>
        <NoteField
          value={pasted}
          onInput={(v) => {
            setPasted(v)
            if (v.trim() !== '') setStep(2)
          }}
          label={p.pasteLabel}
          placeholder="AIの返答をここに貼り付け"
        />
      </div>

      <p class="body-small">{p.footerNote}</p>
      <SheetActions>
        <SubButton text="やめる" onClick={p.onDismiss} />
        <PrimaryButton text="保存" disabled={pasted.trim() === ''} onClick={() => p.onSave(pasted)} />
      </SheetActions>

      {preview && <PromptPreview text={p.prompt.text} onDismiss={() => setPreview(false)} />}
    </Sheet>
  )
}

/** 送る内容をシートの上に重ねて見せる */
function PromptPreview({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  useBackClose(onDismiss)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onDismiss()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [])
  return (
    <div class="overlay-backdrop" onClick={(e) => e.target === e.currentTarget && onDismiss()}>
      <div class="overlay-card" role="dialog" aria-modal="true" aria-label="送る内容">
        <div class="row">
          <b class="grow t15">送る内容</b>
          <button type="button" class="again-btn" onClick={onDismiss}>
            閉じる
          </button>
        </div>
        <pre class="preview-text" aria-label="AIに渡す文">
          {text}
        </pre>
      </div>
    </div>
  )
}

const canShareText = () => typeof navigator.share === 'function' && (navigator.canShare?.({ text: 'a' }) ?? true)

/**
 * 押した直後にその場でコピーする(新しいタブを開くと、このページからはクリップボードに書けなくなるため)。
 * 古い方法で書けなければ、クリップボードの API を試す
 */
function copyNow(text: string): boolean {
  const prev = document.activeElement as HTMLElement | null
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  prev?.focus?.()
  return ok
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyNow(text)
  }
}

/** 全文をコピーしてから、選んだAIの Web 版を開く。「毎回選ぶ」は OS の共有画面で選ぶ(できなければコピーだけ) */
function openAiApp(code: AiApp, text: string) {
  const app = aiAppInfo(code)
  const copied = copyNow(text)
  if (!copied) navigator.clipboard?.writeText(text).catch(() => undefined)
  if (app.url) {
    window.open(app.url, '_blank', 'noopener')
    toast(`コピーしました。${app.label}に貼ってください`)
    return
  }
  if (canShareText()) {
    navigator.share({ text }).catch((e) => {
      if (!(e instanceof DOMException && e.name === 'AbortError')) toast('共有できませんでした。コピー済みなので、AIアプリに貼ってください')
    })
    return
  }
  toast('コピーしました。使うAIアプリに貼ってください')
}

/**
 * AIの答えを貼るシート（診察「準備」の「答えを貼る」から）。ブラウザはクリップボードを勝手に読めないので、
 * 「クリップボードから貼る」を押したときだけ読む(渡した文そのものなら入れない)
 */
export function AiPasteSheet({ kinds, lastPrompt, onDismiss }: { kinds: string[]; lastPrompt: string | null; onDismiss: () => void }) {
  const [text, setText] = useState('')
  const canRead = typeof navigator.clipboard?.readText === 'function'
  return (
    <Sheet title="AIの答えを貼る" onDismiss={onDismiss}>
      <NoteField value={text} onInput={setText} label="AIの答え" rows={6} autoFocus placeholder="ここに貼り付け" />
      {canRead && (
        <div>
          <MiniButton
            text="クリップボードから貼る"
            onClick={async () => {
              try {
                const c = await navigator.clipboard.readText()
                if (c.trim() === '') toast('クリップボードが空です')
                else if (c === lastPrompt) toast('コピーされているのは、AIに渡した文です')
                else setText(c)
              } catch {
                toast('読めませんでした。入力欄を長押しして貼り付けてください')
              }
            }}
          />
        </div>
      )}
      <SheetActions>
        <SubButton text="やめる" onClick={onDismiss} />
        <PrimaryButton
          text="保存"
          disabled={text.trim() === ''}
          onClick={() => {
            saveAiAnswer(text.trim(), kinds)
            onDismiss()
          }}
        />
      </SheetActions>
    </Sheet>
  )
}
