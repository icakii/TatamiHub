// "Free first training" sign-ups from our clients' websites (2026-12-18,
// first: Sport Club SILA). The form posts here; we email the club with the
// parent as reply-to. Nothing is stored. Public endpoint, so:
// - each site has a fixed recipient and fixed allowed origins (a caller
//   can't choose where mail goes);
// - honeypot field, strict lengths and formats, HTML-escaped mail;
// - rate limited per IP and per site.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { escapeHtml, sendMail } from '../_shared/mail.ts'
import { allow, clientIp } from '../_shared/rateLimit.ts'

interface Site {
  name: string
  to: string
  origins: string[]
}

const DEV = ['http://localhost:5173', 'http://localhost:4173', 'http://localhost:4175']
const SITES: Record<string, Site> = {
  sila: {
    name: 'Спортен клуб СИЛА',
    to: 'karate@sportclubsila.com',
    origins: ['https://sportclubsila.com', 'https://www.sportclubsila.com', 'https://sila.tatamistudio.net', 'https://silaclub.onrender.com', ...DEV],
  },
}

const PHONE = /^\+?[0-9 ()-]{6,20}$/
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function cors(origin: string, site?: Site): Record<string, string> {
  const ok = site?.origins.includes(origin)
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'null',
    'Access-Control-Allow-Headers': 'content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '')

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? ''
  const siteKey = new URL(req.url).searchParams.get('site') ?? ''
  const site = SITES[siteKey]
  const headers = cors(origin, site)
  const json = (body: unknown, status: number) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })

  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  if (!site || !site.origins.includes(origin)) return json({ error: 'forbidden' }, 403)
  if (Number(req.headers.get('content-length') ?? 0) > 8000) return json({ error: 'too_large' }, 413)

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_request' }, 400)
  }
  // Bots fill every field; people never see this one.
  if (clean(body.website, 200)) return json({ ok: true }, 200)

  const f = {
    parent: clean(body.parent, 80),
    phone: clean(body.phone, 20),
    email: clean(body.email, 120).toLowerCase(),
    child: clean(body.child, 80),
    age: clean(body.age, 3),
    group: clean(body.group, 80),
    hall: clean(body.hall, 120),
    message: clean(body.message, 800),
  }
  if (f.parent.length < 2 || !PHONE.test(f.phone) || (f.email && !EMAIL.test(f.email)) || body.consent !== true) {
    return json({ error: 'invalid' }, 400)
  }
  if (f.age && !/^[0-9]{1,2}$/.test(f.age)) return json({ error: 'invalid' }, 400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const ip = clientIp(req)
  if (!(await allow(admin, `signup:${siteKey}:${ip}`, 5, 3600)) || !(await allow(admin, `signup:${siteKey}`, 60, 3600))) {
    return json({ error: 'rate_limited' }, 429)
  }

  const row = (k: string, v: string) => (v ? `<tr><td style="padding:6px 12px 6px 0;color:#7a6a45">${k}</td><td style="padding:6px 0"><b>${escapeHtml(v)}</b></td></tr>` : '')
  const sent = await sendMail({
    to: site.to,
    fromName: `${site.name} · сайт`,
    replyTo: f.email || undefined,
    subject: `Записване за безплатна тренировка: ${f.child || f.parent}${f.group ? ` (${f.group})` : ''}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;color:#111;line-height:1.5">
<h2 style="margin:0 0 4px">Ново записване от сайта</h2>
<p style="margin:0 0 16px;color:#555">Безплатна първа тренировка</p>
<table style="border-collapse:collapse;font-size:15px">
${row('Родител', f.parent)}${row('Телефон', f.phone)}${row('Имейл', f.email)}${row('Дете', f.child)}${row('Години', f.age)}${row('Група', f.group)}${row('Зала', f.hall)}${row('Съобщение', f.message)}
</table>
<p style="margin-top:20px;font-size:13px;color:#777">Обадете се на родителя, за да уговорите първата тренировка.${f.email ? ' Може и да отговорите директно на този имейл.' : ''} Родителят се е съгласил данните да се ползват само за връзка относно записването.</p>
</div>`,
  })
  if (!sent) return json({ error: 'send_failed' }, 502)
  return json({ ok: true }, 200)
})
