import { useEffect, useState } from 'preact/hooks'
import { COUN, DOC, Priority, type AppData, type ConsultMemo } from '../data/entities'
import { kindsOf, type AppSettings } from '../data/settings'
import { goBack } from '../nav'
import { addMemo, deleteMemo, updateMemo } from '../store'
import { Card, Divider, IconButton, NoteField, PrimaryButton, Screen, SubTopRow } from '../ui/parts'
import { ChoiceChips } from './visitSheets'

const PRIORITIES = [Priority.HIGH, Priority.NORMAL, Priority.LOW]

/** 話すことの追加・直す画面（Android 版 ui/screens/MemoScreen.kt と同じ）。id が null なら新しく足す */
export function MemoScreen({ data, settings, id }: { data: AppData; settings: AppSettings; id: number | null }) {
  const [existing] = useState(() => (id != null ? (data.memos.find((m) => m.id === id) ?? null) : null))
  const kinds = kindsOf(settings)
  const both = kinds.length >= 2
  const [text, setText] = useState(existing?.text ?? '')
  // 両方使うときだけ相手を選ぶ。null はおまかせ(AIの振り分け)
  const [route, setRoute] = useState<string | null>(existing && both && existing.pinned ? existing.kind : null)
  const [priority, setPriority] = useState<number>(existing?.priority ?? Priority.NORMAL)
  const [aiOn, setAiOn] = useState(!(existing?.aiExcluded ?? false))
  // AIに渡さないと振り分けられないので、両方使うときは相手を選んでもらう
  const needRoute = both && !aiOn && route == null

  // 消したあとなどで見つからないときは戻る
  const missing = id != null && existing == null
  useEffect(() => {
    if (missing) goBack()
  }, [missing])
  if (missing) return null

  const draft = (): ConsultMemo => {
    const base: ConsultMemo = existing ?? {
      text: '',
      kind: null,
      createdAt: 0,
      talkedAt: null,
      pinned: false,
      priority: Priority.NORMAL,
      aiExcluded: false,
    }
    const kind = both ? (route ?? (base.pinned ? null : base.kind)) : (kinds[0] ?? null)
    return { ...base, text, kind, pinned: both && route != null, priority, aiExcluded: !aiOn }
  }

  const routes: (string | null)[] = [null, DOC, COUN]
  return (
    <Screen>
      <SubTopRow
        title={existing ? '話すことを直す' : '話すことを追加'}
        backLabel="戻る"
        onBack={goBack}
        end={
          existing && (
            <IconButton
              icon="trash"
              label="この話すことを消す"
              onClick={() => {
                deleteMemo(existing)
                goBack()
              }}
            />
          )
        }
      />
      <Card>
        <NoteField value={text} onInput={setText} label="話すこと" autoFocus={!existing} />
      </Card>
      <Card>
        {both && (
          <>
            <ChoiceChips
              title="話す相手"
              options={[
                ['おまかせ', 'accent'],
                ['診察', 'accent'],
                ['カウンセリング', 'warm'],
              ]}
              selected={routes.indexOf(route)}
              onSelect={(i) => setRoute(routes[i])}
            />
            {needRoute && <p class="small warm">AIに渡さないときは、診察かカウンセリングを選んでください</p>}
            <Divider />
          </>
        )}
        <ChoiceChips
          title="優先度"
          options={[
            ['高', 'warm'],
            ['普通', 'accent'],
            ['低', 'muted'],
          ]}
          selected={PRIORITIES.indexOf(priority as (typeof PRIORITIES)[number])}
          onSelect={(i) => setPriority(PRIORITIES[i])}
        />
        <Divider />
        <label class="switch-row">
          <span class="grow col">
            <span class="t15">AIに渡す</span>
            <span class="muted small">オフにすると、「AIで整理」の文に入れません</span>
          </span>
          <input type="checkbox" role="switch" class="switch" checked={aiOn} onChange={(e) => setAiOn(e.currentTarget.checked)} />
        </label>
      </Card>
      <PrimaryButton
        text={existing ? '保存する' : '追加する'}
        icon="check"
        wide
        disabled={text.trim() === '' || needRoute}
        onClick={() => {
          if (existing) updateMemo(existing, draft())
          else addMemo(draft())
          goBack()
        }}
      />
    </Screen>
  )
}
