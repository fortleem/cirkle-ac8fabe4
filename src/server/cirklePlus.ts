// Cirkle — features ported from the CIRKLE superapp reference app:
// friendships (requests / accept / suggestions), saved posts, unified search,
// media uploads served back as images, and AI image generation.
// Mounted from src/server/api.ts via registerCirklePlus(api).
import type { Hono } from 'hono'
import { all, first, run, type Env } from './db'

const uid = (c: any, fallback = 1) => Number(c.req.query('user_id') ?? fallback) || fallback

export function registerCirklePlus(api: Hono<{ Bindings: Env }>) {
  // ─── Friends ─────────────────────────────────────────────────────────
  api.get('/friends', async (c) => {
    const me = uid(c)
    const friends = await all(c.env.DB, `
      SELECT u.id, u.handle, u.display_name, u.city, u.country, u.verified, u.avatar_cid,
             f.created_at AS friends_since
      FROM friendships f
      JOIN users u ON u.id = CASE WHEN f.initiator_id = ? THEN f.receiver_id ELSE f.initiator_id END
      WHERE f.status = 'accepted' AND (f.initiator_id = ? OR f.receiver_id = ?)
      ORDER BY u.display_name`, me, me, me)
    return c.json({ friends })
  })

  api.get('/friends/requests', async (c) => {
    const me = uid(c)
    const incoming = await all(c.env.DB, `
      SELECT f.id, f.created_at, u.id AS user_id, u.handle, u.display_name, u.avatar_cid
      FROM friendships f JOIN users u ON u.id = f.initiator_id
      WHERE f.receiver_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`, me)
    const outgoing = await all(c.env.DB, `
      SELECT f.id, f.created_at, u.id AS user_id, u.handle, u.display_name, u.avatar_cid
      FROM friendships f JOIN users u ON u.id = f.receiver_id
      WHERE f.initiator_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC`, me)
    return c.json({ incoming, outgoing })
  })

  api.get('/friends/suggestions', async (c) => {
    const me = uid(c)
    const rows = await all(c.env.DB, `
      SELECT u.id, u.handle, u.display_name, u.city, u.country, u.verified, u.avatar_cid
      FROM users u
      WHERE u.id != ?
        AND u.id NOT IN (
          SELECT CASE WHEN initiator_id = ? THEN receiver_id ELSE initiator_id END
          FROM friendships WHERE initiator_id = ? OR receiver_id = ?
        )
      ORDER BY u.verified DESC, u.id ASC LIMIT 8`, me, me, me, me)
    return c.json({ suggestions: rows })
  })

  api.post('/friends/request', async (c) => {
    const b = await c.req.json<{ user_id: number; target_id: number }>()
    if (!b?.target_id || b.target_id === b.user_id) return c.json({ error: 'invalid_target' }, 400)
    const existing = await first(c.env.DB,
      `SELECT id, status FROM friendships
       WHERE (initiator_id = ? AND receiver_id = ?) OR (initiator_id = ? AND receiver_id = ?)`,
      b.user_id, b.target_id, b.target_id, b.user_id)
    if (existing) return c.json({ ok: true, existed: true, status: (existing as any).status })
    await run(c.env.DB, `INSERT INTO friendships (initiator_id, receiver_id, status) VALUES (?, ?, 'pending')`,
      b.user_id, b.target_id)
    await run(c.env.DB,
      `INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?, 'friend', 'Friend request', 'Someone wants to connect with you', '/profile')`,
      b.target_id).catch(() => {})
    return c.json({ ok: true })
  })

  api.post('/friends/accept', async (c) => {
    const b = await c.req.json<{ user_id: number; target_id: number }>()
    const row = await first<{ id: number }>(c.env.DB,
      `SELECT id FROM friendships WHERE initiator_id = ? AND receiver_id = ? AND status = 'pending'`,
      b.target_id, b.user_id)
    if (!row) return c.json({ error: 'no_pending_request' }, 404)
    await run(c.env.DB, `UPDATE friendships SET status = 'accepted' WHERE id = ?`, row.id)
    await run(c.env.DB,
      `INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?, 'friend', 'Request accepted', 'You are now connected', '/profile')`,
      b.target_id).catch(() => {})
    return c.json({ ok: true })
  })

  api.post('/friends/remove', async (c) => {
    const b = await c.req.json<{ user_id: number; target_id: number }>()
    await run(c.env.DB,
      `DELETE FROM friendships WHERE (initiator_id = ? AND receiver_id = ?) OR (initiator_id = ? AND receiver_id = ?)`,
      b.user_id, b.target_id, b.target_id, b.user_id)
    return c.json({ ok: true })
  })

  // ─── Saved posts ─────────────────────────────────────────────────────
  api.get('/saved', async (c) => {
    const me = uid(c)
    const posts = await all(c.env.DB, `
      SELECT p.*, u.handle, u.display_name, u.verified, s.created_at AS saved_at
      FROM saved_posts s JOIN posts p ON p.id = s.post_id JOIN users u ON u.id = p.author_id
      WHERE s.user_id = ? ORDER BY s.created_at DESC`, me)
    return c.json({ posts })
  })

  api.post('/posts/:id/save', async (c) => {
    const postId = Number(c.req.param('id'))
    const b = await c.req.json<{ user_id: number }>().catch(() => ({ user_id: 1 }))
    const me = Number(b?.user_id ?? 1)
    const existing = await first<{ id: number }>(c.env.DB,
      `SELECT id FROM saved_posts WHERE user_id = ? AND post_id = ?`, me, postId)
    if (existing) {
      await run(c.env.DB, `DELETE FROM saved_posts WHERE id = ?`, existing.id)
      return c.json({ saved: false })
    }
    await run(c.env.DB, `INSERT INTO saved_posts (user_id, post_id) VALUES (?, ?)`, me, postId)
    return c.json({ saved: true })
  })

  // ─── Media uploads (base64 JSON; served back from the database) ──────
  api.post('/upload', async (c) => {
    const b = await c.req.json<{ user_id?: number; mime?: string; data_b64: string }>()
    if (!b?.data_b64) return c.json({ error: 'data_b64_required' }, 400)
    if (b.data_b64.length > 14_000_000) return c.json({ error: 'too_large' }, 413)
    const id = 'img' + Date.now().toString(36) + Math.floor(Math.random() * 1000)
    await run(c.env.DB, `INSERT INTO media_uploads (id, user_id, mime, bytes, data_b64) VALUES (?, ?, ?, ?, ?)`,
      id, b.user_id ?? null, b.mime ?? 'image/jpeg', Math.floor(b.data_b64.length * 0.75), b.data_b64)
    return c.json({ ok: true, id, url: `/api/image/${id}` })
  })

  api.get('/image/:id', async (c) => {
    const row = await first<{ mime: string; data_b64: string }>(c.env.DB,
      `SELECT mime, data_b64 FROM media_uploads WHERE id = ?`, c.req.param('id'))
    if (!row) return c.json({ error: 'not_found' }, 404)
    const bin = Uint8Array.from(atob(row.data_b64), (ch) => ch.charCodeAt(0))
    return new Response(bin, {
      headers: { 'content-type': row.mime, 'cache-control': 'public, max-age=31536000, immutable' },
    })
  })

  // ─── Unified search across pillars ───────────────────────────────────
  api.get('/search/all', async (c) => {
    const q = (c.req.query('q') ?? '').trim()
    if (!q) return c.json({ people: [], posts: [], videos: [] })
    const like = `%${q}%`
    const people = await all(c.env.DB,
      `SELECT id, handle, display_name, verified FROM users WHERE handle LIKE ? OR display_name LIKE ? LIMIT 10`, like, like)
    const posts = await all(c.env.DB,
      `SELECT p.id, p.content, p.created_at, u.display_name FROM posts p JOIN users u ON u.id = p.author_id
       WHERE p.content LIKE ? ORDER BY p.created_at DESC LIMIT 10`, like)
    const videos = await all(c.env.DB,
      `SELECT id, title, created_at FROM videos WHERE title LIKE ? LIMIT 10`, like).catch(() => [])
    return c.json({ people, posts, videos })
  })
}
