import { useState } from 'preact/hooks'
import { COUN, Priority, kindLabel, type AppData, type Appointment, type ConsultMemo, type Visit } from '../data/entities'
import { kindsOf, type AppSettings } from '../data/settings'
import { dateOfMillis, md, mdw, today as todayKey, weekdayJ, year as yearOf } from '../domain/date'
import { daysLeft, hm, leftText } from '../domain/format'
import { isLongAdvice } from '../domain/aiPrompt'
import { deleteVisit, recordVisit, returnTalked, setAppointments, updateVisit } from '../store'
import { Chevron, KindBadge, MiniButton, NoteField, PrimaryButton, Segmented, Sheet, SheetActions, SubButton, kindVar, type Tone } from '../ui/parts'
import { TimeWheelSheet } from '../ui/timeWheel'

// 診察タブのシート（Android 版 ui/screens/VisitSheets.kt と同じ）

export const createdDate = (m: ConsultMemo) => dateOfMillis(m.createdAt)

// ---- 日付・時刻の入力欄 ----

/** 日付の欄。押すとブラウザのカレンダーを出す。null は未定 */
export function DateField({ label, value, onChange }: { label: string; value: string | null; onChange: (v: string | null) => void }) {
  return (
    <label class="field-cell">
      <span class="muted small">{label}</span>
      <b>{value ? `${yearOf(value)}/${mdw(value)}` : '未定'}</b>
      <input
        type="date"
        class="cover-input"
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => onChange(e.currentTarget.value || null)}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker()
          } catch {
            // showPicker が使えないブラウザは、そのまま入力欄が開く
          }
        }}
      />
    </label>
  )
}

/** 時刻の欄。押すと5分きざみのホイールを出す。null は未定 */
export function TimeField({ label, value, onChange }: { label: string; value: number | null; onChange: (v: number | null) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" class="field-cell" onClick={() => setOpen(true)} aria-label={`${label} ${value != null ? hm(value) : '未定'}`}>
        <span class="muted small">{label}</span>
        <b>{value != null ? hm(value) : '--:--'}</b>
      </button>
      {open && (
        <TimeWheelSheet
          title={label}
          slots={[{ label, minutes: value ?? 10 * 60 }]}
          onDismiss={() => setOpen(false)}
          onConfirm={([v]) => {
            onChange(v)
            setOpen(false)
          }}
        />
      )}
    </>
  )
}

/** 日付・時刻の2つ並び */
export function DateTimeRow(p: { date: string | null; time: number | null; onDate: (v: string | null) => void; onTime: (v: number | null) => void }) {
  return (
    <div class="times">
      <DateField label="日付" value={p.date} onChange={p.onDate} />
      <TimeField label="時刻" value={p.time} onChange={p.onTime} />
    </div>
  )
}

/** 左に色帯のある囲み */
export function KindStrip({ kind, children }: { kind: string; children: preact.ComponentChildren }) {
  return (
    <div class={`kind-strip ${kind === COUN ? 'coun' : 'doc'}`}>
      <div class="col gap4">{children}</div>
    </div>
  )
}

// ---- 次の予定 ----

/** 次の予定。開いた直後は見る用、「予定を編集」で入力に切り替える */
export function AppointmentsSheet({ data, settings, onDismiss }: { data: AppData; settings: AppSettings; onDismiss: () => void }) {
  const kinds = kindsOf(settings)
  const t = todayKey()
  const [editing, setEditing] = useState(false)
  const [dates, setDates] = useState<Record<string, string | null>>(() => Object.fromEntries(kinds.map((k) => [k, data.appointments[k]?.date ?? null])))
  const [times, setTimes] = useState<Record<string, number | null>>(() => Object.fromEntries(kinds.map((k) => [k, data.appointments[k]?.timeMin ?? null])))

  return (
    <Sheet title={editing ? '次の予定を編集' : '次の予定'} onDismiss={onDismiss}>
      {!editing ? (
        <>
          {kinds.map((k) => {
            const a = data.appointments[k]
            return (
              <KindStrip kind={k}>
                <div class="row">
                  <KindBadge kind={k} />
                  <span class="grow" />
                  {a && <b class={`small ${daysLeft(a, t) <= 0 ? 'warm' : 'muted'}`}>{leftText(a, t)}</b>}
                </div>
                {!a ? (
                  <p class="muted">まだ決まっていません</p>
                ) : (
                  <div class="appt-when">
                    <span>
                      <b class="appt-date">{md(a.date)}</b>
                      <b class="muted">({weekdayJ(a.date)})</b>
                    </span>
                    {a.timeMin != null && (
                      <b class="appt-time" style={{ color: kindVar(k) }}>
                        {hm(a.timeMin)}
                      </b>
                    )}
                  </div>
                )}
              </KindStrip>
            )
          })}
          <SheetActions>
            <SubButton text="閉じる" onClick={onDismiss} />
            <PrimaryButton text={kinds.some((k) => data.appointments[k]) ? '予定を編集' : '予定を設定'} onClick={() => setEditing(true)} />
          </SheetActions>
        </>
      ) : (
        <>
          {kinds.map((k, i) => {
            const d = dates[k]
            const a: Appointment | null = d ? { kind: k, date: d, timeMin: times[k] } : null
            return (
              <>
                {i > 0 && <hr class="divider" />}
                <div class="row">
                  <b>{kindLabel(k)}</b>
                  <span class={`small grow ${a && daysLeft(a, t) <= 0 ? 'warm' : 'muted'}`}>{a ? leftText(a, t) : '未定'}</span>
                  {d && (
                    <MiniButton
                      text="消す"
                      tone="warm"
                      onClick={() => {
                        setDates({ ...dates, [k]: null })
                        setTimes({ ...times, [k]: null })
                      }}
                    />
                  )}
                </div>
                <DateTimeRow date={d} time={times[k]} onDate={(v) => setDates({ ...dates, [k]: v })} onTime={(v) => setTimes({ ...times, [k]: v })} />
              </>
            )
          })}
          <SheetActions>
            <SubButton text="戻る" onClick={() => setEditing(false)} />
            <PrimaryButton
              text="保存"
              onClick={() => {
                setAppointments(Object.fromEntries(kinds.map((k) => [k, dates[k] ? { kind: k, date: dates[k]!, timeMin: times[k] } : null])))
                onDismiss()
              }}
            />
          </SheetActions>
        </>
      )}
    </Sheet>
  )
}

// ---- 診察・カウンセリングを記録する ----

/**
 * 記録するシート。チェックした話すことは「話したこと」へ移る(その相手向け＋未分類を最初からチェック)。
 * 予定日のバナーから開くと、相手と日付は予定のものが入る
 */
export function VisitFormSheet(p: { data: AppData; settings: AppSettings; kind0: string; date0: string; onDismiss: () => void }) {
  const kinds = kindsOf(p.settings)
  const both = kinds.length >= 2
  const memos = p.data.memos
  const defaultChecks = (k: string) => new Set(memos.filter((m) => !both || m.kind == null || m.kind === k).map((m) => m.id!))
  const [kind, setKind] = useState(p.kind0)
  const [date, setDate] = useState<string | null>(p.date0)
  const [checked, setChecked] = useState(() => defaultChecks(p.kind0))
  const [feedback, setFeedback] = useState('')
  const [nextDate, setNextDate] = useState<string | null>(null)
  const [nextTime, setNextTime] = useState<number | null>(null)
  const toggle = (id: number) => {
    const s = new Set(checked)
    if (s.has(id)) s.delete(id)
    else s.add(id)
    setChecked(s)
  }

  return (
    <Sheet title="記録する" onDismiss={p.onDismiss}>
      {both && (
        <Segmented
          options={kinds.map((k) => [k, kindLabel(k)] as [string, string])}
          selected={kind}
          onSelect={(k) => {
            setKind(k)
            setChecked(defaultChecks(k))
          }}
        />
      )}
      <DateField label="日付" value={date} onChange={setDate} />
      {memos.length > 0 && (
        <>
          <h3 class="title-small">話したこと（外したものは次回へ残ります）</h3>
          <div class="check-list">
            {memos.map((m) => (
              <label class="check-row">
                <input type="checkbox" checked={checked.has(m.id!)} onChange={() => toggle(m.id!)} />
                {both && m.kind != null && <KindBadge kind={m.kind} />}
                <span class="grow ellipsis">{m.text}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <h3 class="title-small">アドバイス</h3>
      <NoteField value={feedback} onInput={setFeedback} label="アドバイス" rows={3} />
      <h3 class="title-small">次の予定（決まっていれば）</h3>
      <DateTimeRow date={nextDate} time={nextTime} onDate={setNextDate} onTime={setNextTime} />
      <SheetActions>
        <SubButton text="やめる" onClick={p.onDismiss} />
        <PrimaryButton
          text="保存"
          onClick={() => {
            recordVisit(kind, date ?? todayKey(), checked, feedback, nextDate ? { kind, date: nextDate, timeMin: nextTime } : null)
            p.onDismiss()
          }}
        />
      </SheetActions>
    </Sheet>
  )
}

// ---- 過去の記録と話したこと ----
export function VisitsSheet(p: { data: AppData; settings: AppSettings; onAddVisit: () => void; onEditVisit: (v: Visit) => void; onDismiss: () => void }) {
  const kinds = kindsOf(p.settings)
  const title = kinds.length === 1 ? `過去の${kindLabel(kinds[0])}` : '過去の記録'
  const visits = p.data.visits.filter((v) => kinds.includes(v.kind))
  return (
    <Sheet title={title} onDismiss={p.onDismiss}>
      <h3 class="title-small">記録（タップで編集）</h3>
      {visits.length === 0 && <p class="body-small">なし</p>}
      {visits.map((v, i) => (
        <>
          {i > 0 && <hr class="divider" />}
          <button type="button" class="visit-row" onClick={() => p.onEditVisit(v)} aria-label={`${mdw(v.date)} ${kindLabel(v.kind)} ${v.feedback}（押すと直せます）`}>
            <span class="grow col gap2 min0">
              <span class="row gap6">
                <b class="small14">{mdw(v.date)}</b>
                <KindBadge kind={v.kind} />
              </span>
              <span class="small muted ellipsis">{v.talkedSummary}</span>
              <span class="small14 accent clamp3">{v.feedback}</span>
            </span>
            <Chevron />
          </button>
        </>
      ))}
      <div>
        <MiniButton text="＋ 予定になかった日を記録" onClick={p.onAddVisit} />
      </div>
      <h3 class="title-small">話したこと</h3>
      {p.data.talked.length === 0 && <p class="body-small">なし</p>}
      {p.data.talked.map((m) => (
        <div class="row gap8">
          <span class="muted small">{md(createdDate(m))}</span>
          <span class="grow small14">{m.text}</span>
          <MiniButton text="戻す" onClick={() => returnTalked(m)} label={`「${m.text.slice(0, 16)}」を話すことへ戻す`} />
        </div>
      ))}
      <SheetActions>
        <SubButton text="閉じる" onClick={p.onDismiss} />
      </SheetActions>
    </Sheet>
  )
}

/** 見出しつきの選択チップ(.chips)。1つだけ選べる */
export function ChoiceChips(p: { title: string; options: [string, Tone][]; selected: number; onSelect: (i: number) => void }) {
  return (
    <div class="col gap6">
      <h3 class="title-small">{p.title}</h3>
      <div class="chips" role="radiogroup" aria-label={p.title}>
        {p.options.map(([label, tone], i) => (
          <button type="button" role="radio" aria-checked={i === p.selected} class={`chip big ${tone} ${i === p.selected ? 'on' : ''}`} onClick={() => p.onSelect(i)}>
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * 相談メモの印を並べる。相手の固定指定・優先度(高/低)・AIに渡さない。
 * forShow は相手に見せる画面用で、優先度「高」だけを出す
 */
export function MemoBadges({ m, both, forShow = false }: { m: ConsultMemo; both: boolean; forShow?: boolean }) {
  const pills: [string, Tone][] = []
  if (!forShow && both && m.kind != null && m.pinned) pills.push([m.kind === COUN ? 'カウンセリング' : '診察', m.kind === COUN ? 'warm' : 'accent'])
  if (m.priority === Priority.HIGH) pills.push(['優先度 高', 'warm'])
  else if (m.priority === Priority.LOW && !forShow) pills.push(['優先度 低', 'muted'])
  if (!forShow && m.aiExcluded) pills.push(['AIに渡さない', 'muted'])
  const kindBadge = !forShow && both && m.kind != null && !m.pinned
  if (pills.length === 0 && !kindBadge) return null
  return (
    <span class="badges">
      {kindBadge && <KindBadge kind={m.kind!} />}
      {pills.map(([label, tone]) => (
        <span class={`pin-badge ${tone}`}>{label}</span>
      ))}
    </span>
  )
}

// ---- 過去の記録の編集 ----
export function VisitEditSheet(p: { visit: Visit; onAiSummarize?: (current: Visit) => void; onDismiss: () => void }) {
  const v = p.visit
  const [date, setDate] = useState<string | null>(v.date)
  const [feedback, setFeedback] = useState(v.feedback === '-' ? '' : v.feedback)
  return (
    <Sheet title="アドバイスを直す" onDismiss={p.onDismiss}>
      <div class="row gap8">
        <KindBadge kind={v.kind} />
        {v.talkedSummary !== '-' && v.talkedSummary.trim() !== '' && <span class="muted small grow ellipsis">{v.talkedSummary}</span>}
      </div>
      <DateField label="日付" value={date} onChange={setDate} />
      <h3 class="title-small">アドバイス</h3>
      <NoteField value={feedback} onInput={setFeedback} label="アドバイス" placeholder="言われたこと・気になったことをメモ" />
      {p.onAiSummarize && isLongAdvice(feedback) && (
        <div class="row end">
          <MiniButton
            text="AIで要約"
            icon="ai"
            tone="accent"
            onClick={() => p.onAiSummarize!({ ...v, date: date ?? v.date, feedback: feedback.trim() || '-' })}
          />
        </div>
      )}
      <SheetActions
        start={
          <MiniButton
            text="消す"
            icon="trash"
            tone="warm"
            onClick={() => {
              deleteVisit(v)
              p.onDismiss()
            }}
          />
        }
      >
        <SubButton text="やめる" onClick={p.onDismiss} />
        <PrimaryButton
          text="保存"
          onClick={() => {
            updateVisit(v, date ?? v.date, feedback)
            p.onDismiss()
          }}
        />
      </SheetActions>
    </Sheet>
  )
}
