import { NextResponse } from 'next/server'
import { cookieOptions, rejectCrossSite } from '@/lib/dispatch/backend'
import { SESSION_COOKIE } from '@/lib/dispatch/contracts'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const blocked = rejectCrossSite(request)
  if (blocked) return blocked
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } })
  response.cookies.set(SESSION_COOKIE, '', cookieOptions(0))
  return response
}
