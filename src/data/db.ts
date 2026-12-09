import Dexie, { type EntityTable } from 'dexie'
import type { AiSummary, Appointment, ConditionRecord, ConsultMemo, SleepRecord, Visit } from './entities'

// IndexedDB の表。名前と項目は Android 版の Room の表と同じにする

export class AppDb extends Dexie {
  sleep_records!: EntityTable<SleepRecord, 'date'>
  condition_records!: EntityTable<ConditionRecord, 'id'>
  consult_memos!: EntityTable<ConsultMemo, 'id'>
  visits!: EntityTable<Visit, 'id'>
  appointments!: EntityTable<Appointment, 'kind'>
  ai_summaries!: EntityTable<AiSummary, 'kind'>

  constructor(name = 'watakush1goto') {
    super(name)
    this.version(1).stores({
      sleep_records: 'date',
      condition_records: '++id, date',
      consult_memos: '++id',
      visits: '++id, date',
      appointments: 'kind',
      ai_summaries: 'kind',
    })
    // 相談メモに優先度と「AIに渡さない」を足す(Android 版の MIGRATION_2_3 と同じく、「優先」(pinned)は「高」にする)
    this.version(2).stores({}).upgrade((tx) =>
      tx
        .table('consult_memos')
        .toCollection()
        .modify((m: ConsultMemo) => {
          m.priority = m.pinned ? 1 : 0
          m.aiExcluded = false
        }),
    )
  }
}
