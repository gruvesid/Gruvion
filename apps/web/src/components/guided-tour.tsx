'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { usePathname } from 'next/navigation';
import { Button } from '@/components/ui/button';

const STORAGE_KEY = 'orbit_guided_tour_completed';

export function getTourCompleted(): boolean {
  if (typeof window === 'undefined') return true;
  return localStorage.getItem(STORAGE_KEY) === '1';
}

export function setTourCompleted(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(STORAGE_KEY, '1');
}

export function clearTourCompleted(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEY);
}

type TourStep = {
  id: string;
  title: string;
  description: string;
  /** Highlight this data-tour element */
  target?: string;
  /** When set, show "Click X to go here" and auto-advance when pathname matches */
  requiredPath?: string;
  /** Optional: path where this step’s target is visible (for page-specific highlights) */
  pathForTarget?: string;
};

const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Gruveon',
    description:
      'This short tour points to each item in the sidebar. Click Next to go through them one by one.',
  },
  {
    id: 'sidebar-dashboard',
    target: 'sidebar-dashboard',
    title: 'Dashboard',
    description: 'Your home. View connected orgs, quick stats, and open any org for Agent Chat, Code Converter, or Deployment Plans.',
  },
  {
    id: 'sidebar-connect-org',
    target: 'sidebar-connect-org',
    title: 'Connect Org',
    description: 'Connect a Salesforce org and set your migration target (e.g. Dynamics 365).',
  },
  {
    id: 'sidebar-connect-llm',
    target: 'sidebar-connect-llm',
    title: 'Connect LLM',
    description: 'Configure LLM connections used by the app.',
  },
  {
    id: 'sidebar-llm-usage',
    target: 'sidebar-llm-usage',
    title: 'LLM Usage',
    description: 'View LLM usage and analytics.',
  },
  {
    id: 'sidebar-wisdom',
    target: 'sidebar-sense',
    title: 'Sense',
    description: 'Access Sense — making sense of your business data.',
  },
  {
    id: 'sidebar-settings',
    target: 'sidebar-settings',
    title: 'Settings',
    description: 'App settings. You can restart this tour from here anytime.',
  },
  {
    id: 'user-menu',
    target: 'user-menu',
    title: 'Your account',
    description: 'Your profile. Open this to go to Settings or sign out. To see this tour again, use **Show tour again** in Settings.',
  },
  {
    id: 'done',
    title: "You're all set",
    description:
      "You've seen the sidebar menu. We won't show this tour again unless you click **Show tour again** in Settings.",
  },
];

/** Start the tour (e.g. from Settings "Show tour again"). */
export function startGuidedTour(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('orbit-start-tour'));
}

export function GuidedTourTrigger() {
  const { data: session, status } = useSession();
  const pathname = usePathname();
  const [tourActive, setTourActive] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const hasTriggered = useRef(false);
  const prevPathnameRef = useRef(pathname);

  const goNext = useCallback(() => {
    setStepIndex((i) => {
      if (i >= TOUR_STEPS.length - 1) {
        setTourActive(false);
        return i;
      }
      return i + 1;
    });
  }, []);

  // Auto-advance only when user *navigates* to requiredPath (not when they clicked Back and are already there)
  useEffect(() => {
    if (!tourActive) return;
    const step = TOUR_STEPS[stepIndex];
    if (!step?.requiredPath) return;
    const normalized = pathname.replace(/\/$/, '') || '/';
    const required = step.requiredPath.replace(/\/$/, '') || '/';
    const matches =
      normalized === required || (required !== '/' && normalized.startsWith(required + '/'));
    const prevPath = prevPathnameRef.current.replace(/\/$/, '') || '/';
    const prevMatched =
      prevPath === required || (required !== '/' && prevPath.startsWith(required + '/'));
    prevPathnameRef.current = pathname;
    if (matches && !prevMatched) {
      const t = setTimeout(goNext, 600);
      return () => clearTimeout(t);
    }
  }, [tourActive, stepIndex, pathname, goNext]);

  // Start tour when authenticated and not completed
  useEffect(() => {
    if (status === 'authenticated' && session?.user && !getTourCompleted() && !hasTriggered.current) {
      hasTriggered.current = true;
      const t = setTimeout(() => setTourActive(true), 900);
      return () => clearTimeout(t);
    }
  }, [status, session?.user]);

  // Manual start from Settings
  useEffect(() => {
    const onStart = () => {
      clearTourCompleted();
      setTourActive(true);
      setStepIndex(0);
    };
    window.addEventListener('orbit-start-tour', onStart);
    return () => window.removeEventListener('orbit-start-tour', onStart);
  }, []);

  if (!tourActive) return null;

  const step = TOUR_STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;

  // Resolve target: only highlight if we're on the right path for pathForTarget steps
  let targetEl: Element | null = null;
  if (step.target) {
    if (step.pathForTarget) {
      const normalized = pathname.replace(/\/$/, '') || '/';
      const need = step.pathForTarget.replace(/\/$/, '') || '/';
      if (normalized === need || (need !== '/' && normalized.startsWith(need + '/'))) {
        targetEl = document.querySelector(`[data-tour="${step.target}"]`);
      }
    } else {
      targetEl = document.querySelector(`[data-tour="${step.target}"]`);
    }
  }

  const handleNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isLast) {
      setTourActive(false);
      return;
    }
    setStepIndex((i) => i + 1);
  };

  const handlePrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isFirst) return;
    setStepIndex((i) => i - 1);
  };

  const handleSkip = (e: React.MouseEvent) => {
    e.stopPropagation();
    setTourCompleted();
    setTourActive(false);
  };

  // Prevent any click on the overlay from closing the tour (only Skip closes)
  const stopProp = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <>
      <div
        className="fixed inset-0 z-[9998] bg-black/55"
        aria-hidden
        onClick={stopProp}
        onKeyDown={stopProp as any}
      />
      {targetEl ? (
        <HighlightBox element={targetEl} />
      ) : (
        <div className="fixed inset-0 z-[9999] pointer-events-none" aria-hidden />
      )}
      <div
        className="fixed z-[10000] bg-card border border-border rounded-lg shadow-xl max-w-sm p-4 pointer-events-auto"
        style={getPopoverPosition(targetEl, step, stepIndex)}
        onClick={stopProp}
      >
        <h3 className="font-semibold text-sm mb-1">{step.title}</h3>
        <p className="text-sm text-muted-foreground mb-4 whitespace-pre-line">{step.description}</p>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs text-muted-foreground">
            {stepIndex + 1} of {TOUR_STEPS.length}
          </span>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={handleSkip}>
              Skip tour
            </Button>
            {!isFirst && (
              <Button variant="outline" size="sm" onClick={handlePrev}>
                Back
              </Button>
            )}
            <Button size="sm" onClick={handleNext}>
              {isLast ? 'Finish' : 'Next'}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}

function getPopoverPosition(
  targetEl: Element | null,
  step: TourStep,
  stepIndex: number
): React.CSSProperties {
  if (!targetEl) {
    return { top: '50%', left: '50%', transform: 'translate(-50%, -50%)', right: 'auto', bottom: 'auto' };
  }
  const rect = targetEl.getBoundingClientRect();
  const gap = 12;
  const vPadding = 24;
  const isSidebarStep = step.target?.startsWith('sidebar-') || step.target === 'user-menu';
  if (isSidebarStep) {
    return {
      top: Math.max(vPadding, Math.min(rect.top + rect.height / 2 - 60, (typeof window !== 'undefined' ? window.innerHeight : 600) - 180)),
      left: rect.right + gap,
      right: 'auto',
      bottom: 'auto',
      transform: 'translateY(-50%)',
    };
  }
  return {
    top: rect.top + rect.height + gap,
    left: Math.max(vPadding, Math.min(rect.left, (typeof window !== 'undefined' ? window.innerWidth : 800) - 340)),
    right: 'auto',
    bottom: 'auto',
  };
}

function HighlightBox({ element }: { element: Element }) {
  const [style, setStyle] = useState({ top: 0, left: 0, width: 0, height: 0 });

  useEffect(() => {
    const update = () => {
      const rect = element.getBoundingClientRect();
      setStyle({
        top: rect.top - 4,
        left: rect.left - 4,
        width: rect.width + 8,
        height: rect.height + 8,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    window.addEventListener('scroll', update, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update, true);
    };
  }, [element]);

  return (
    <div
      className="fixed z-[9999] pointer-events-none rounded-md border-2 border-orbit-lime box-border transition-all duration-200"
      style={style}
      aria-hidden
    />
  );
}
