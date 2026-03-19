import { OrbitLoader } from '@/components/orbit-loader';

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex">
      {/* Left branded panel — deep slate with subtle gradient and accent */}
      <div className="hidden lg:flex lg:w-[480px] xl:w-[540px] relative overflow-hidden flex-col justify-between p-10 bg-gradient-to-b from-[#0f1419] via-[#131920] to-[#0d1117]">
        {/* Subtle dot pattern */}
        <div
          className="absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.15) 1px, transparent 0)',
            backgroundSize: '24px 24px',
          }}
        />
        {/* Very subtle lime glow near center (classy accent) */}
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] rounded-full opacity-[0.07] blur-[80px]"
          style={{ background: 'radial-gradient(circle, #CCFC00 0%, transparent 70%)' }}
        />

        {/* Logo top */}
        <div className="relative z-10">
          <img
            src="/gruve-logo.svg"
            alt="Gruve"
            className="h-8"
            style={{ filter: 'brightness(0) invert(1)' }}
          />
        </div>

        {/* Center: Gruveon branding + text */}
        <div className="relative z-10 flex flex-col items-center">
          <div className="mb-10">
            <OrbitLoader size="lg" />
          </div>
          <h1 className="text-4xl xl:text-5xl font-bold text-white tracking-tighter leading-tight text-center">
            Gruveon
          </h1>
          <p className="text-base text-slate-300 mt-4 text-center max-w-[320px] leading-relaxed font-medium">
            A system that moves intelligently and endures at massive scale.
          </p>
        </div>

        {/* Bottom */}
        <div className="relative z-10 flex items-center justify-between">
          <p className="text-xs text-slate-500">
            Powered by Gruve
          </p>
          <div className="flex items-center gap-2">
            {[
              { bg: 'bg-blue-500', label: 'S' },
              { bg: 'bg-emerald-500', label: 'D' },
              { bg: 'bg-amber-400', label: 'A' },
            ].map(({ bg, label }, i) => (
              <div
                key={i}
                className={`w-7 h-7 rounded-full ${bg} border-2 border-[#131920] flex items-center justify-center text-[10px] font-semibold text-white shadow-sm`}
              >
                {label}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right form area — theme-aware: standard/light = warm/white, dark = background */}
      <div className="flex-1 flex items-center justify-center px-6 py-12 bg-gradient-to-br from-[#faf9f7] via-[#f8f6f3] to-[#f5f3ef] dark:bg-background dark:from-background dark:via-background dark:to-background">
        {/* Force high-contrast: labels/headings dark on light panel, light on dark panel. Input/textarea: white text so visible on dark input backgrounds. */}
        <div className="w-full max-w-[420px] text-neutral-900 dark:text-neutral-100 [&_.text-foreground]:!text-neutral-900 [&_.text-foreground]:dark:!text-neutral-100 [&_.text-muted-foreground]:!text-neutral-600 [&_.text-muted-foreground]:dark:!text-neutral-400 [&_input]:!text-white [&_input]:placeholder:!text-neutral-300 [&_textarea]:!text-white [&_textarea]:placeholder:!text-neutral-300">
          {children}
        </div>
      </div>
    </div>
  );
}
