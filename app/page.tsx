import { Logo } from '@/components/resq/logo'
import { BrandSection } from '@/components/system/brand-section'
import { ComponentsSection } from '@/components/system/components-section'
import { ColourSection, FoundationsSection, TypeSection } from '@/components/system/foundation-sections'
import { AccessibilitySection, InterfacesSection } from '@/components/system/guideline-sections'
import { NavigationSection } from '@/components/system/navigation-section'
import { PatternsSection } from '@/components/system/patterns-section'
import { SystemHeader } from '@/components/system/system-header'

export default function DesignSystemPage() {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <SystemHeader />
      <main id="main" className="mx-auto flex max-w-7xl flex-col gap-24 px-4 py-12 md:px-6 md:py-16">
        <div className="flex max-w-3xl flex-col gap-4">
          <span className="font-mono text-xs font-medium tracking-widest text-muted-foreground uppercase">
            Design system · v1.0 · Citizen · Dispatcher · Hospital
          </span>
          <h1 className="text-4xl font-extrabold tracking-tight text-balance md:text-5xl">
            Every second between the accident and the hospital, designed.
          </h1>
          <p className="text-lg leading-relaxed text-pretty text-muted-foreground">
            The shared tokens, components and rules behind every ResQRoute interface. Built for speed, clarity and
            reliability when it matters most.
          </p>
        </div>
        <BrandSection />
        <ColourSection />
        <TypeSection />
        <FoundationsSection />
        <ComponentsSection />
        <PatternsSection />
        <NavigationSection />
        <InterfacesSection />
        <AccessibilitySection />
      </main>
      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 md:px-6">
          <Logo />
          <span className="text-sm text-muted-foreground">ResQRoute Design System 1.0</span>
        </div>
      </footer>
    </div>
  )
}
