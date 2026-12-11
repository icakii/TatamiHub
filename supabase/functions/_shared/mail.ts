// Sends through Resend (RESEND_API_KEY), from the verified tatamistudio.net.
export const FOUNDERS = ['hristo@varbanov.eu', 'deividantonov@gmail.com']

export async function sendMail(opts: { to: string | string[]; subject: string; html?: string; text?: string; fromName?: string; replyTo?: string }): Promise<boolean> {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return false
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: `${(opts.fromName ?? 'Tatami').replace(/[<>"]/g, '')} <noreply@tatamistudio.net>`,
      to: opts.to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      reply_to: opts.replyTo,
    }),
  })
  if (!res.ok) console.error('Resend error', res.status, await res.text())
  return res.ok
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
