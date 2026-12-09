// Push notifications to the phones of students and parents.
//   { announcement_id }: a coach's message just went out (called by the app
//     or the Hub right after the inbox rows are written). The caller must be
//     staff of that club or one of us.
//   { mode: 'morning' } + x-cron-secret: the 8:00 (Sofia) reminder for
//     everyone who trains today. Called by pg_cron.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { corsHeaders } from '../_shared/cors.ts'

const url = Deno.env.get('SUPABASE_URL')!
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') ?? 'mailto:hristo@varbanov.eu', Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!)

const APP = 'https://app.tatamistudio.net'
const TZ = 'Europe/Sofia'

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

type Payload = { title: string; body: string; url: string }

// Every phone of these logins; dead subscriptions are removed.
async function sendToUsers(userIds: string[], payload: (userId: string) => Payload | null): Promise<number> {
  if (userIds.length === 0) return 0
  const { data: subs } = await admin.from('push_subscriptions').select('id, user_id, endpoint, p256dh, auth').in('user_id', userIds)
  let sent = 0
  await Promise.all(
    (subs ?? []).map(async (s) => {
      const p = payload(s.user_id)
      if (!p) return
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(p), { TTL: 60 * 60 * 12 })
        sent++
      } catch (err) {
        const code = (err as { statusCode?: number })?.statusCode
        if (code === 404 || code === 410) await admin.from('push_subscriptions').delete().eq('id', s.id)
        else console.error('push failed', code, (err as Error)?.message)
      }
    }),
  )
  return sent
}

async function announcement(req: Request, id: string, cors: Record<string, string>) {
  const auth = req.headers.get('Authorization') ?? ''
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: me } = await caller.auth.getUser()
  if (!me.user) return json({ error: 'Not signed in' }, 401, cors)

  const { data: a } = await admin.from('announcements').select('id, club_id, title, club:clubs(slug)').eq('id', id).maybeSingle()
  if (!a) return json({ error: 'Not found' }, 404, cors)
  const { data: staff } = await caller.rpc('is_club_staff', { p_club_id: a.club_id })
  const { data: founder } = await caller.rpc('is_platform_admin')
  if (!staff && !founder) return json({ error: 'Not allowed' }, 403, cors)

  const { data: rows } = await admin.from('notifications').select('title, body, member:members(user_id)').eq('announcement_id', id)
  const byUser = new Map<string, { title: string; body: string }>()
  for (const r of rows ?? []) {
    const uid = (r.member as { user_id: string | null } | null)?.user_id
    if (uid && !byUser.has(uid)) byUser.set(uid, { title: r.title, body: r.body })
  }
  const slug = (a.club as { slug: string } | null)?.slug ?? ''
  const sent = await sendToUsers([...byUser.keys()], (uid) => {
    const n = byUser.get(uid)
    return n ? { title: n.title, body: n.body.slice(0, 180), url: `${APP}/${slug}` } : null
  })
  return json({ ok: true, sent }, 200, cors)
}

function sofiaNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false, weekday: 'short' }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) // 0 = Monday, as in the DB
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')), weekday }
}

async function morning(req: Request, force: boolean, cors: Record<string, string>) {
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return json({ error: 'Not allowed' }, 403, cors)
  const now = sofiaNow()
  // Cron fires at 05:00 and 06:00 UTC; only the run that is 8:00 in Sofia sends (summer/winter time).
  if (now.hour !== 8 && !force) return json({ ok: true, skipped: now.hour }, 200, cors)

  const { data: classes } = await admin
    .from('classes')
    .select('id, club_id, title, start_time, group_id, group:groups(name), club:clubs(slug, status)')
    .eq('weekday', now.weekday)
  const live = (classes ?? []).filter((c) => (c.club as { status: string } | null)?.status !== 'paused')
  if (live.length === 0) return json({ ok: true, sent: 0 }, 200, cors)

  const { data: notices } = await admin.from('class_notices').select('class_id, new_start_time, note').eq('effective_date', now.date).in('class_id', live.map((c) => c.id))
  const clubIds = [...new Set(live.map((c) => c.club_id))]
  const { data: members } = await admin
    .from('members')
    .select('user_id, club_id, group_id, full_name')
    .in('club_id', clubIds)
    .eq('role', 'student')
    .neq('status', 'left')
    .not('user_id', 'is', null)

  // One message per login: the earliest class of the day for any of its kids.
  const plan = new Map<string, Payload>()
  const sorted = [...live].sort((a, b) => a.start_time.localeCompare(b.start_time))
  for (const m of members ?? []) {
    if (plan.has(m.user_id)) continue
    const c = sorted.find((x) => x.club_id === m.club_id && (!x.group_id || x.group_id === m.group_id))
    if (!c) continue
    const n = notices?.find((x) => x.class_id === c.id)
    const time = (n?.new_start_time ?? c.start_time).slice(0, 5)
    const group = (c.group as { name: string } | null)?.name ?? c.title
    const first = m.full_name.split(/\s+/)[0]
    plan.set(m.user_id, {
      title: `Днес има тренировка в ${time}`,
      body: `${first} · ${group}${n?.new_start_time ? ' · нов час' : ''}${n?.note ? ` · ${n.note}` : ''}`.slice(0, 180),
      url: `${APP}/${(c.club as { slug: string } | null)?.slug ?? ''}/schedule`,
    })
  }
  const sent = await sendToUsers([...plan.keys()], (uid) => plan.get(uid) ?? null)
  return json({ ok: true, sent }, 200, cors)
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405, cors)
  const body = await req.json().catch(() => ({}))
  if (body.mode === 'morning') return morning(req, body.force === true, cors)
  if (typeof body.announcement_id === 'string') return announcement(req, body.announcement_id, cors)
  return json({ error: 'Bad request' }, 400, cors)
})
