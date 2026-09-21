// Cirkle Mail — Communication-OS features ported from the CIRKLE MAIL app:
// intent classification, smart views (now / reply / waiting / receipts /
// subscriptions), folder + label stats, labels CRUD, contacts, commitment
// detection, and AI triage helpers.
// Mounted from src/server/api.ts via registerMailPlus(api).
import type { Hono } from 'hono'
import { all, first, run, type Env } from './db'
import { sageChat, type SageMsg } from './ai'

export type MailIntent =
  | 'REQUIRES_REPLY' | 'COMMITMENT' | 'MEETING' | 'INVOICE' | 'RECEIPT'
  | 'ORDER' | 'SHIPMENT' | 'SECURITY_ALERT' | 'NEWSLETTER' | 'PROMOTION' | 'FYI'

/** Deterministic, on-device style intent detector (no data leaves the app). */
export function classifyMailIntent(subject = '', body = ''): MailIntent {
  const t = `${subject}\n${body}`.toLowerCase()
  const has = (...w: string[]) => w.some((x) => t.includes(x))
  if (has('verification code', 'security alert', 'suspicious sign-in', 'password reset', 'رمز التحقق')) return 'SECURITY_ALERT'
  if (has('invoice', 'فاتورة', 'amount due', 'payment due')) return 'INVOICE'
  if (has('receipt', 'payment received', 'إيصال', 'paid')) return 'RECEIPT'
  if (has('your order', 'order confirmation', 'طلبك')) return 'ORDER'
  if (has('shipped', 'tracking number', 'out for delivery', 'تم الشحن')) return 'SHIPMENT'
  if (has('unsubscribe', 'newsletter', 'digest', 'النشرة')) return 'NEWSLETTER'
  if (has('% off', 'sale', 'limited offer', 'discount', 'خصم')) return 'PROMOTION'
  if (has('meeting', 'calendar', 'invite', 'zoom', 'اجتماع', 'موعد')) return 'MEETING'
  if (has('i will', 'we will', 'by tomorrow', 'deadline', 'سأقوم', 'قبل')) return 'COMMITMENT'
  if (t.includes('?') || has('please', 'could you', 'let me know', 'هل يمكنك')) return 'REQUIRES_REPLY'
  return 'FYI'
}

const ACTIONABLE = ['REQUIRES_REPLY', 'SECURITY_ALERT', 'COMMITMENT', 'MEETING']
const MONEY = ['INVOICE', 'RECEIPT', 'ORDER', 'SHIPMENT']
const BULK = ['NEWSLETTER', 'PROMOTION']

interface MailRow {
  id: number; user_id: number; folder: string; from_addr: string; to_addr: string
  subject: string | null; body: string | null; read_flag: number; created_at: string
  intent: string | null; labels: string | null; is_starred: number | null
  is_important: number | null; snoozed_until: string | null; thread_id: string | null
}

const intentOf = (m: MailRow) => (m.intent || classifyMailIntent(m.subject ?? '', m.body ?? '')) as MailIntent
const isSnoozed = (m: MailRow) => !!m.snoozed_until && new Date(m.snoozed_until) > new Date()

/** Deterministic commitment detector — "who owes what by when". */
export function detectCommitments(body = '') {
  const out: { action: string; due: string | null; evidence: string }[] = []
  const sentences = body.split(/(?<=[.!?؟])\s+|\n+/).map((s) => s.trim()).filter(Boolean)
  const dueRe = /(today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|end of (?:day|week|month)|by \d{1,2}(?::\d{2})?\s?(?:am|pm)?|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|غدا|اليوم|الأسبوع القادم)/i
  const actRe = /\b(i will|we will|i'll|we'll|please|could you|can you|need(?:s)? to|must|deadline|due|send me|follow up|سأ|يرجى|مطلوب)\b/i
  for (const s of sentences) {
    if (!actRe.test(s)) continue
    const due = s.match(dueRe)?.[0] ?? null
    out.push({ action: s.slice(0, 180), due, evidence: s.slice(0, 60) })
  }
  return out.slice(0, 4)
}

export function registerMailPlus(api: Hono<{ Bindings: Env }>) {
  const load = (db: any, userId: number) =>
    all<MailRow>(db, `SELECT * FROM mail_messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 500`, userId)

  // ─── Smart views (Communication OS) ──────────────────────────────────
  api.get('/mail-plus/views/:user_id/:view', async (c) => {
    const userId = Number(c.req.param('user_id'))
    const view = c.req.param('view')
    const rows = await load(c.env.DB, userId)
    const visible = rows.filter((m) => !isSnoozed(m))
    const enrich = (m: MailRow) => ({ ...m, intent: intentOf(m) })
    let out: MailRow[] = []
    if (view === 'now') {
      out = visible.filter((m) => m.folder === 'inbox' && (!m.read_flag || m.is_important || ACTIONABLE.includes(intentOf(m))))
    } else if (view === 'reply') {
      out = visible.filter((m) => m.folder !== 'sent' && intentOf(m) === 'REQUIRES_REPLY')
    } else if (view === 'waiting') {
      out = visible.filter((m) => m.folder === 'sent' && (intentOf(m) === 'COMMITMENT' || (m.body ?? '').includes('?')))
    } else if (view === 'receipts') {
      out = visible.filter((m) => MONEY.includes(intentOf(m)) || (m.labels ?? '').toLowerCase().includes('finance'))
    } else if (view === 'subscriptions') {
      out = visible.filter((m) => BULK.includes(intentOf(m)) || (m.labels ?? '').toLowerCase().includes('newsletter'))
    } else if (view === 'snoozed') {
      out = rows.filter(isSnoozed)
    } else if (view === 'starred') {
      out = visible.filter((m) => !!m.is_starred)
    } else {
      return c.json({ error: 'unknown_view' }, 400)
    }
    return c.json({ view, messages: out.map(enrich) })
  })

  // ─── Stats: folder / view / label counts ─────────────────────────────
  api.get('/mail-plus/stats/:user_id', async (c) => {
    const rows = await load(c.env.DB, Number(c.req.param('user_id')))
    const counts: Record<string, number> = {
      inbox: 0, sent: 0, drafts: 0, archive: 0, spam: 0, trash: 0,
      STARRED: 0, IMPORTANT: 0, SNOOZED: 0, NOW: 0, REPLY: 0, WAITING: 0, RECEIPTS: 0, SUBSCRIPTIONS: 0,
    }
    const unreadByFolder: Record<string, number> = {}
    const labelCounts: Record<string, number> = {}
    const intentCounts: Record<string, number> = {}
    for (const m of rows) {
      const intent = intentOf(m)
      intentCounts[intent] = (intentCounts[intent] ?? 0) + 1
      if (counts[m.folder] !== undefined) counts[m.folder] += 1
      if (!m.read_flag) unreadByFolder[m.folder] = (unreadByFolder[m.folder] ?? 0) + 1
      if (isSnoozed(m)) { counts.SNOOZED += 1; continue }
      if (m.is_starred) counts.STARRED += 1
      if (m.is_important) counts.IMPORTANT += 1
      if (m.folder === 'inbox' && (!m.read_flag || m.is_important || ACTIONABLE.includes(intent))) counts.NOW += 1
      if (m.folder !== 'sent' && intent === 'REQUIRES_REPLY') counts.REPLY += 1
      if (m.folder === 'sent' && (intent === 'COMMITMENT' || (m.body ?? '').includes('?'))) counts.WAITING += 1
      if (MONEY.includes(intent)) counts.RECEIPTS += 1
      if (BULK.includes(intent)) counts.SUBSCRIPTIONS += 1
      for (const l of (m.labels ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
        labelCounts[l] = (labelCounts[l] ?? 0) + 1
      }
    }
    return c.json({ counts, unreadByFolder, labelCounts, intentCounts })
  })

  // ─── Labels ──────────────────────────────────────────────────────────
  api.get('/mail-plus/labels/:user_id', async (c) => {
    const labels = await all(c.env.DB, `SELECT * FROM mail_labels WHERE user_id = ? ORDER BY name`, Number(c.req.param('user_id')))
    return c.json({ labels })
  })
  api.post('/mail-plus/labels', async (c) => {
    const b = await c.req.json<{ user_id: number; name: string; color?: string }>()
    const name = (b?.name ?? '').trim()
    if (!name) return c.json({ error: 'name_required' }, 400)
    await run(c.env.DB, `INSERT OR IGNORE INTO mail_labels (user_id, name, color) VALUES (?, ?, ?)`,
      b.user_id ?? 1, name, b.color ?? 'cyan')
    return c.json({ ok: true })
  })
  api.post('/mail-plus/labels/:id/delete', async (c) => {
    await run(c.env.DB, `DELETE FROM mail_labels WHERE id = ?`, Number(c.req.param('id')))
    return c.json({ ok: true })
  })
  api.post('/mail-plus/messages/:id/labels', async (c) => {
    const b = await c.req.json<{ labels: string[] }>()
    await run(c.env.DB, `UPDATE mail_messages SET labels = ? WHERE id = ?`,
      (b.labels ?? []).join(','), Number(c.req.param('id')))
    return c.json({ ok: true })
  })

  // ─── Message actions: star / important / snooze / folder / read ──────
  api.post('/mail-plus/messages/:id/action', async (c) => {
    const id = Number(c.req.param('id'))
    const b = await c.req.json<{ action: string; value?: any }>()
    const map: Record<string, string> = {
      star: 'is_starred', important: 'is_important', read: 'read_flag',
    }
    if (map[b.action]) {
      await run(c.env.DB, `UPDATE mail_messages SET ${map[b.action]} = ? WHERE id = ?`, b.value ? 1 : 0, id)
    } else if (b.action === 'snooze') {
      await run(c.env.DB, `UPDATE mail_messages SET snoozed_until = ? WHERE id = ?`, b.value ?? null, id)
    } else if (b.action === 'move') {
      await run(c.env.DB, `UPDATE mail_messages SET folder = ? WHERE id = ?`, String(b.value ?? 'inbox'), id)
    } else {
      return c.json({ error: 'unknown_action' }, 400)
    }
    return c.json({ ok: true })
  })

  // ─── Contacts derived from correspondence ────────────────────────────
  api.get('/mail-plus/contacts/:user_id', async (c) => {
    const rows = await load(c.env.DB, Number(c.req.param('user_id')))
    const map = new Map<string, { email: string; name: string; count: number }>()
    const add = (addr?: string | null) => {
      const a = (addr ?? '').trim().toLowerCase()
      if (!a || !a.includes('@')) return
      const prev = map.get(a)
      if (prev) { prev.count += 1; return }
      const name = a.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
      map.set(a, { email: a, name, count: 1 })
    }
    for (const m of rows) { add(m.from_addr); for (const t of (m.to_addr ?? '').split(',')) add(t) }
    const contacts = [...map.values()].sort((x, y) => y.count - x.count)
    return c.json({ contacts })
  })

  // ─── Commitments derived from message bodies ─────────────────────────
  api.get('/mail-plus/commitments/:user_id', async (c) => {
    const userId = Number(c.req.param('user_id'))
    const rows = await load(c.env.DB, userId)
    const commitments = rows.flatMap((m) =>
      detectCommitments(m.body ?? '').map((s, i) => ({
        id: `${m.id}:${i}`,
        email_id: m.id,
        subject: m.subject,
        who: m.folder === 'sent' ? 'You' : m.from_addr,
        direction: m.folder === 'sent' ? 'outgoing' : 'incoming',
        action: s.action,
        due: s.due,
        date: m.created_at,
      })))
    return c.json({ commitments: commitments.slice(0, 60) })
  })

  // ─── AI triage: classify + persist ───────────────────────────────────
  api.post('/mail-plus/ai/classify', async (c) => {
    const b = await c.req.json<{ user_id: number; id?: number; persist?: boolean }>()
    const rows = b.id
      ? await all<MailRow>(c.env.DB, `SELECT * FROM mail_messages WHERE id = ?`, b.id)
      : await load(c.env.DB, b.user_id ?? 1)
    const results: { id: number; intent: MailIntent }[] = []
    for (const m of rows) {
      const intent = classifyMailIntent(m.subject ?? '', m.body ?? '')
      if (b.persist !== false) await run(c.env.DB, `UPDATE mail_messages SET intent = ? WHERE id = ?`, intent, m.id)
      results.push({ id: m.id, intent })
    }
    return c.json({ ok: true, classified: results.length, results })
  })

  // ─── AI: natural-language inbox command / triage briefing ────────────
  api.post('/mail-plus/ai/command', async (c) => {
    const b = await c.req.json<{ user_id: number; prompt: string }>()
    const rows = (await load(c.env.DB, b.user_id ?? 1)).slice(0, 30)
    const digest = rows.map((m) =>
      `#${m.id} [${intentOf(m)}] ${m.folder} from ${m.from_addr}: ${(m.subject ?? '').slice(0, 70)}`).join('\n')
    const messages: SageMsg[] = [
      { role: 'system', content: 'You are Cirkle Mail\'s assistant. Answer about the user\'s inbox using only the digest given. Be concise, list message ids you refer to, and never invent messages.' },
      { role: 'user', content: `Inbox digest:\n${digest}\n\nRequest: ${b.prompt}` },
    ]
    try {
      const reply = await sageChat(c.env as any, messages)
      return c.json({ ok: true, reply })
    } catch (e) {
      return c.json({ ok: false, reply: 'The mail assistant is unavailable right now.', detail: String(e) }, 200)
    }
  })

  // ─── AI: draft a reply to a message ──────────────────────────────────
  api.post('/mail-plus/ai/draft-reply', async (c) => {
    const b = await c.req.json<{ id: number; tone?: string }>()
    const m = await first<MailRow>(c.env.DB, `SELECT * FROM mail_messages WHERE id = ?`, b.id)
    if (!m) return c.json({ error: 'not_found' }, 404)
    const messages: SageMsg[] = [
      { role: 'system', content: `Write a ${b.tone ?? 'concise, warm'} email reply. Match the language of the original. Return only the reply body.` },
      { role: 'user', content: `Subject: ${m.subject}\nFrom: ${m.from_addr}\n\n${m.body}` },
    ]
    try {
      const reply = await sageChat(c.env as any, messages)
      return c.json({ ok: true, draft: reply })
    } catch (e) {
      return c.json({ ok: false, draft: '', detail: String(e) }, 200)
    }
  })
}
