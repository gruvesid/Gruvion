'use client';

/**
 * OrbitLoader — branded loading animation (uses theme primary = standard lime)
 *
 * Sizes:
 *  - "lg"  → full animation with all rings + particles (full-page loading)
 *  - "md"  → smaller animation with 2 rings + particles (section loading)
 *  - "sm"  → compact single ring + center dot (inline / card loading)
 */

interface OrbitLoaderProps {
  size?: 'sm' | 'md' | 'lg';
  text?: string;
}

const primary = 'hsl(var(--primary))';
const primaryGlow = 'hsl(var(--primary) / 0.2)';
const primarySoft = 'hsl(var(--primary) / 0.15)';
const primarySofter = 'hsl(var(--primary) / 0.1)';
const primarySubtle = 'hsl(var(--primary) / 0.08)';
const centerBg = 'hsl(var(--orbit-teal))';

export function OrbitLoader({ size = 'lg', text }: OrbitLoaderProps) {
  if (size === 'sm') {
    return (
      <div className="flex flex-col items-center justify-center gap-3">
        <div className="relative w-[48px] h-[48px]">
          <div
            className="orbit-ring-1 absolute top-1/2 left-1/2 w-[44px] h-[44px] rounded-full"
            style={{ border: `2px solid ${primarySoft}`, borderTopColor: primary, borderRightColor: primary, boxShadow: `0 0 10px ${primaryGlow}` }}
          />
          <div className="orbit-center absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[20px] h-[20px] rounded-full" style={{ backgroundColor: centerBg }} />
        </div>
        {text && <p className="text-xs text-muted-foreground">{text}</p>}
      </div>
    );
  }

  if (size === 'md') {
    return (
      <div className="flex flex-col items-center justify-center gap-4">
        <div className="relative w-[100px] h-[100px]">
          <div className="orbit-pulse-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36px] h-[36px] rounded-full border-2 opacity-0" style={{ borderColor: primary }} />
          <div className="orbit-pulse-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[36px] h-[36px] rounded-full border-2 opacity-0" style={{ borderColor: primary, animationDelay: '0.7s' }} />

          <div
            className="orbit-ring-2 absolute top-1/2 left-1/2 w-[80px] h-[80px] rounded-full"
            style={{ border: `2px solid ${primarySofter}`, borderBottomColor: primary, borderLeftColor: primary, boxShadow: `0 0 14px ${primarySoft}` }}
          />
          <div
            className="orbit-ring-1 absolute top-1/2 left-1/2 w-[62px] h-[62px] rounded-full"
            style={{ border: `2px solid ${primarySoft}`, borderTopColor: primary, borderRightColor: primary, boxShadow: `0 0 10px ${primaryGlow}` }}
          />

          {[0, 1, 2].map((i) => (
            <div
              key={`p${i}`}
              className="orbit-particle-a absolute top-1/2 left-1/2 w-[4px] h-[4px] rounded-full"
              style={{ backgroundColor: primary, animationDelay: `${i * 1}s`, boxShadow: `0 0 10px ${primary}, 0 0 16px ${primaryGlow}` }}
            />
          ))}

          <div className="orbit-center absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[32px] h-[32px] rounded-full flex items-center justify-center" style={{ backgroundColor: centerBg }}>
            <img src="/gruve-logo.svg" alt="" className="h-[11px] invert" />
          </div>
        </div>
        {text && <p className="text-sm text-muted-foreground">{text}</p>}
      </div>
    );
  }

  // size === 'lg'
  return (
    <div className="flex flex-col items-center justify-center gap-5">
      <div className="relative w-[150px] h-[150px]">
        <div className="orbit-pulse-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[56px] h-[56px] rounded-full border-2 opacity-0" style={{ borderColor: primary, boxShadow: `0 0 20px ${primaryGlow}` }} />
        <div className="orbit-pulse-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[56px] h-[56px] rounded-full border-2 opacity-0" style={{ borderColor: primary, animationDelay: '0.6s' }} />
        <div className="orbit-pulse-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[56px] h-[56px] rounded-full border-2 opacity-0" style={{ borderColor: primary, animationDelay: '1.2s' }} />

        <div
          className="orbit-ring-4 absolute top-1/2 left-1/2 w-[132px] h-[132px] rounded-full"
          style={{ border: `1px solid ${primarySubtle}`, borderRightColor: primary, boxShadow: `0 0 25px ${primarySoft}` }}
        />
        <div
          className="orbit-ring-2 absolute top-1/2 left-1/2 w-[114px] h-[114px] rounded-full"
          style={{ border: `2px solid ${primarySofter}`, borderBottomColor: primary, borderLeftColor: primary, boxShadow: `0 0 20px ${primaryGlow}` }}
        />
        <div
          className="orbit-ring-1 absolute top-1/2 left-1/2 w-[94px] h-[94px] rounded-full"
          style={{ border: `2px solid ${primarySoft}`, borderTopColor: primary, borderRightColor: primary, boxShadow: `0 0 15px ${primaryGlow}` }}
        />
        <div
          className="orbit-ring-3 absolute top-1/2 left-1/2 w-[76px] h-[76px] rounded-full"
          style={{ border: `2px solid ${primaryGlow}`, borderTopColor: primary, boxShadow: `0 0 12px ${primaryGlow}` }}
        />

        {[0, 1, 2].map((i) => (
          <div
            key={`a${i}`}
            className="orbit-particle-a absolute top-1/2 left-1/2 w-[5px] h-[5px] rounded-full"
            style={{ backgroundColor: primary, animationDelay: `${i * 1}s`, boxShadow: `0 0 12px ${primary}, 0 0 20px ${primaryGlow}` }}
          />
        ))}
        {[0, 1, 2].map((i) => (
          <div
            key={`b${i}`}
            className="orbit-particle-b absolute top-1/2 left-1/2 w-[4px] h-[4px] rounded-full"
            style={{ backgroundColor: primary, animationDelay: `${i * 1.3}s`, boxShadow: `0 0 12px ${primary}, 0 0 20px ${primaryGlow}` }}
          />
        ))}
        {[0, 1, 2].map((i) => (
          <div
            key={`c${i}`}
            className="orbit-particle-c absolute top-1/2 left-1/2 w-[3px] h-[3px] rounded-full"
            style={{ backgroundColor: primary, animationDelay: `${i * 1.6}s`, boxShadow: `0 0 10px ${primary}, 0 0 18px ${primaryGlow}` }}
          />
        ))}

        <div className="orbit-center absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[52px] h-[52px] rounded-full flex items-center justify-center" style={{ backgroundColor: centerBg }}>
          <img src="/gruve-logo.svg" alt="" className="h-[18px] invert" />
        </div>
      </div>
      {text && <p className="text-sm text-muted-foreground">{text}</p>}
    </div>
  );
}
