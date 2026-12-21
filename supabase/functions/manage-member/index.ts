// Two things a club does from its own admin panel (2026-12-21):
//
// remove   - a coach/owner removes a student who left. Deletes the member
//            row (attendance, payments, grades, entries cascade), their
//            photos, and the login too if nothing else uses it.
// set_role - the owner makes a member a coach, or takes coach rights away.
//
// Guard rails:
// - remove: caller is staff of the club (or a platform admin); the target is
//   a student of THIS club and not the caller.
// - set_role: caller is the club's owner (or a platform admin); the target is
//   in this club, is not the owner and not the caller, has their own login
//   (not a child profile on a parent's login), and that login has no other
//   profiles in the club, so the role cannot leak to a family.
// - nobody can touch a platform admin; rate limited per caller.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { allow } from '../_shared/rateLimit.ts'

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

  let body: { action?: string; club_id?: string; member_id?: string; role?: string }
  try {
    body = await req.json()
  } catch {
    return json({ error: 'bad_request' }, 400, cors)
  }
  const { action, club_id: clubId, member_id: memberId } = body
  if (!clubId || !UUID.test(clubId) || !memberId || !UUID.test(memberId)) return json({ error: 'bad_request' }, 400, cors)
  if (action !== 'remove' && action !== 'set_role') return json({ error: 'bad_request' }, 400, cors)
  if (action === 'set_role' && body.role !== 'coach' && body.role !== 'student') return json({ error: 'bad_request' }, 400, cors)

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const [{ data: isPlatformAdmin }, { data: callerRows }] = await Promise.all([
    callerClient.rpc('is_platform_admin'),
    admin.from('members').select('id, role').eq('club_id', clubId).eq('user_id', caller.id),
  ])
  const callerRoles = new Set((callerRows ?? []).map((r) => r.role))
  const isOwner = callerRoles.has('owner')
  const isStaff = isOwner || callerRoles.has('coach')
  if (!isPlatformAdmin && !isStaff) return json({ error: 'forbidden' }, 403, cors)
  if (action === 'set_role' && !isPlatformAdmin && !isOwner) return json({ error: 'owner_only' }, 403, cors)

  if (!(await allow(admin, `manage-member:${caller.id}`, 40, 3600))) return json({ error: 'rate_limited' }, 429, cors)

  const { data: member } = await admin
    .from('members')
    .select('id, club_id, user_id, role, full_name, guardian_first_name, photo_path')
    .eq('id', memberId)
    .maybeSingle()
  if (!member || member.club_id !== clubId) return json({ error: 'not_found' }, 404, cors)
  if (member.user_id === caller.id) return json({ error: 'self' }, 403, cors)
  if (member.role === 'owner') return json({ error: 'forbidden' }, 403, cors)
  if (member.user_id) {
    const { data: targetIsAdmin } = await admin.from('platform_admins').select('user_id').eq('user_id', member.user_id).maybeSingle()
    if (targetIsAdmin) return json({ error: 'forbidden' }, 403, cors)
  }

  if (action === 'set_role') {
    const role = body.role as 'coach' | 'student'
    if (member.role === role) return json({ ok: true, role }, 200, cors)
    if (role === 'coach') {
      if (!member.user_id) return json({ error: 'no_login' }, 400, cors)
      if (member.guardian_first_name) return json({ error: 'child_profile' }, 400, cors)
      const { count } = await admin.from('members').select('id', { count: 'exact', head: true }).eq('club_id', clubId).eq('user_id', member.user_id)
      if ((count ?? 0) > 1) return json({ error: 'shared_login' }, 400, cors)
    }
    const { error } = await admin.from('members').update({ role }).eq('id', member.id)
    if (error) return json({ error: 'update_failed' }, 500, cors)
    console.log(JSON.stringify({ event: 'member_role_changed', by: caller.id, member: member.id, club: clubId, role }))
    return json({ ok: true, role }, 200, cors)
  }

  // remove: students only. A coach is first made a student by the owner.
  if (member.role !== 'student') return json({ error: 'not_student' }, 403, cors)

  const folder = `${clubId}/${member.id}`
  const { data: files } = await admin.storage.from('member-photos').list(folder, { limit: 100 })
  if (files?.length) await admin.storage.from('member-photos').remove(files.map((f) => `${folder}/${f.name}`))

  const { error: delError } = await admin.from('members').delete().eq('id', member.id)
  if (delError) return json({ error: 'delete_failed' }, 500, cors)

  // Drop the login as well if no other profile (in any club) uses it.
  let loginRemoved = false
  if (member.user_id) {
    const { count } = await admin.from('members').select('id', { count: 'exact', head: true }).eq('user_id', member.user_id)
    if ((count ?? 0) === 0) {
      const { error } = await admin.auth.admin.deleteUser(member.user_id)
      loginRemoved = !error
    }
  }
  console.log(JSON.stringify({ event: 'member_removed', by: caller.id, member: member.id, club: clubId, loginRemoved }))
  return json({ ok: true, loginRemoved }, 200, cors)
})
