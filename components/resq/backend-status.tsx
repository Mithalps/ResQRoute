import { LockKeyhole, ServerCrash, ShieldX } from 'lucide-react'
import Link from 'next/link'
import { LogoMark } from '@/components/resq/logo'
import type { ConsoleData } from '@/lib/dispatch/api'

type Problem = Exclude<ConsoleData, { kind: 'ready' }>

const COPY = {
  unauthenticated: {
    icon: LockKeyhole,
    title: 'Sign-in required',
    body: 'This console is running against the ResQRoute backend and needs a staff account. The sign-in screen is added together with the backend in the next phase.',
  },
  forbidden: { icon: ShieldX, title: 'Access not permitted', body: '' },
  unavailable: { icon: ServerCrash, title: 'Backend unavailable', body: '' },
} as const

export function BackendStatusScreen({ problem, consoleName }: { problem: Problem; consoleName: string }) {
  const copy = COPY[problem.kind]
  const Icon = copy.icon
  const detail = 'message' in problem ? problem.message : copy.body

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <section
        aria-labelledby="backend-status-title"
        className="flex w-full max-w-md flex-col gap-4 rounded-lg border border-border bg-card p-6"
      >
        <div className="flex items-center gap-2">
          <LogoMark className="size-7" />
          <span className="text-base font-extrabold tracking-tight">
            ResQ<span className="text-primary">Route</span>
          </span>
          <span className="text-sm text-muted-foreground">· {consoleName}</span>
        </div>
        <div className="flex items-start gap-3">
          <Icon className="mt-0.5 size-5 shrink-0 text-warning-strong" aria-hidden />
          <div className="flex flex-col gap-1">
            <h1 id="backend-status-title" className="text-lg font-bold">
              {copy.title}
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">{detail}</p>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Mode: HTTP. Set <code className="font-mono">NEXT_PUBLIC_RESQ_MODE=demo</code> to use the synthetic demonstration instead.
        </p>
        <Link href="/" className="self-start text-sm font-semibold text-primary underline underline-offset-2">
          Back to start
        </Link>
      </section>
    </main>
  )
}
