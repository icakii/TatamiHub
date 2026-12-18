// A coach fixes a student's login email (a typo at registration) and sends
// the "set your password" link to the new address; with resend_only the
// link just goes out again to the current address. (2026-12-18)
//
// Guard rails, because this touches someone's login:
// - caller must be owner/coach of the club (or a platform admin);
// - the login may belong only to student rows of THIS club, so a coach can
//   never take over a coach, an owner, or a family that is also in another
//   club;
// - the new email must be free; rate limited per coach.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { escapeHtml, sendMail } from '../_shared/mail.ts'
import { allow } from '../_shared/rateLimit.ts'

const APP_URL = 'https://app.tatamistudio.net'
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const UUID = /^[0-9a-f-]{36}$/i

function json(body: unknown, status: number, cors: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req)
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'method' }, 405, cors)

  const authHeader = req.headers.get('Authorization')
  if (!authHeader) return json({ error: 'auth' }, 401, cors)
  const url = Deno.env.get('SUPABASE_URL')!
  const callerClient = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authHeader } } })
  const {
    data: { user: caller },
  } = await callerClient.auth.getUser()
  if (!caller) return json({ error: 'auth' }, 401, cors)

  let body: { club_id?: string; member_id?: string; email?: string; resend_only?: boolean }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_request' }, 400, cors)
  }
  if (!body.club_id || !UUID.test(body.club_id) || !body.member_id || !UUID.test(body.member_id)) return json({ error: 'bad_request' }, 400, cors)
  const newEmail = body.email?.trim().toLowerCase() ?? ''
  if (!body.resend_only && (!EMAIL.test(newEmail) || newEmail.length > 200 || newEmail.endsWith('@login.tatamistudio.net'))) {
    return json({ error: 'invalid_email' }, 400, cors)
  }

  const [{ data: isPlatformAdmin }, { data: isStaff }] = await Promise.all([
    callerClient.rpc('is_platform_admin'),
    callerClient.rpc('is_club_staff', { p_club_id: body.club_id }),
  ])
  if (!isPlatformAdmin && !isStaff) return json({ error: 'forbidden' }, 403, cors)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  if (!(await allow(admin, `change-login:${caller.id}`, 20, 3600))) return json({ error: 'rate_limited' }, 429, cors)

  const { data: member } = await admin.from('members').select('id, club_id, user_id, role, full_name').eq('id', body.member_id).maybeSingle()
  if (!member || member.club_id !== body.club_id) return json({ error: 'not_found' }, 404, cors)
  if (!member.user_id) return json({ error: 'no_login' }, 400, cors)
  if (member.user_id === caller.id) return json({ error: 'forbidden' }, 403, cors)

  // Every row on this login must be a student of this club.
  const { data: rows } = await admin.from('members').select('club_id, role').eq('user_id', member.user_id)
  const safe = (rows ?? []).every((r) => r.club_id === body.club_id && r.role === 'student')
  if (!safe && !isPlatformAdmin) return json({ error: 'not_student_login' }, 403, cors)
  const { data: targetIsAdmin } = await admin.from('platform_admins').select('user_id').eq('user_id', member.user_id).maybeSingle()
  if (targetIsAdmin) return json({ error: 'forbidden' }, 403, cors)

  const { data: authUser } = await admin.auth.admin.getUserById(member.user_id)
  const oldEmail = authUser.user?.email ?? ''
  let email = oldEmail
  if (!body.resend_only && newEmail !== oldEmail) {
    const { data: taken } = await admin.rpc('auth_user_id_by_email', { p_email: newEmail })
    if (taken) return json({ error: 'email_taken' }, 409, cors)
    // Confirmed straight away: the link below proves the address works.
    const { error } = await admin.auth.admin.updateUserById(member.user_id, { email: newEmail, email_confirm: true })
    if (error) return json({ error: 'update_failed' }, 500, cors)
    await admin.from('members').update({ email: newEmail, login_name: newEmail }).eq('user_id', member.user_id).eq('club_id', body.club_id)
    email = newEmail
    console.log(JSON.stringify({ event: 'login_email_changed', by: caller.id, member: member.id, club: body.club_id }))
  }
  if (email.endsWith('@login.tatamistudio.net')) return json({ error: 'username_login' }, 400, cors)

  const { data: link, error: linkError } = await admin.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: { redirectTo: `${APP_URL}/reset-password` },
  })
  const action = link?.properties?.action_link
  if (linkError || !action) return json({ error: 'link_failed' }, 500, cors)

  const { data: club } = await admin.from('clubs').select('name').eq('id', body.club_id).single()
  const clubName = escapeHtml(club?.name ?? 'клуба')
  const sent = await sendMail({
    to: email,
    fromName: club?.name ?? 'Tatami',
    subject: `Вход в приложението на ${club?.name ?? 'клуба'}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#1f1b16;line-height:1.55">
<h2 style="margin:0 0 12px">Вход в приложението на ${clubName}</h2>
<p>Треньорът потвърди този имейл за профила на <b>${escapeHtml(member.full_name)}</b>.</p>
<p>Натиснете бутона, за да зададете парола и да влезете:</p>
<p style="margin:24px 0"><a href="${action}" style="background:#c2361f;color:#fff;text-decoration:none;padding:12px 22px;border-radius:999px;font-weight:bold">Задай парола</a></p>
<p style="font-size:14px;color:#6b6257">Ако линкът изтече, отворете ${APP_URL}/login и натиснете „Забравена парола“. Ако не очаквате този имейл, просто го игнорирайте.</p>
<p><b>Вход:</b> ${APP_URL}/login<br><b>Имейл:</b> ${escapeHtml(email)}</p></div>`,
  })
  if (!sent) return json({ error: 'send_failed', email }, 502, cors)
  return json({ ok: true, email }, 200, cors)
})
