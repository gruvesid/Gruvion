'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession, signOut } from 'next-auth/react';
import { Toaster } from 'sonner';
import {
  LayoutDashboard,
  Cloud,
  Brain,
  Database,
  BarChart3,
  Sparkles,
  Settings,
  Shield,
  LogOut,
  PanelLeftClose,
  PanelLeft,
  PanelRightOpen,
  Menu,
  BookOpen,
  User,
  Zap,
  Orbit,
  Activity,
  LayoutGrid,
  Plug,
  Blocks,
  Workflow,
  Bot,
  HardDrive,
} from 'lucide-react';
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { hasFeature, trialDaysRemaining } from '@/lib/features';
import { useApi } from '@/hooks/useApi';
import { GuidedTourTrigger, clearTourCompleted } from '@/components/guided-tour';
import { OrbitGuide } from '@/components/orbit-guide';
import { useTheme, type Theme } from '@/providers/theme-provider';

const navItems = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, feature: null as string | null },
  { href: '/orgs/connect', label: 'Connect Org', icon: Cloud, feature: 'connect_org', hidden: true },
  { href: '/shift', label: 'Shift', icon: Zap, feature: null as string | null },
  { href: '/wisdom', label: 'Sense', icon: Sparkles, feature: 'wisdom_ai' },
  { href: '/orbit', label: 'Orbit', icon: Orbit, feature: null as string | null },
  { href: '/pulse', label: 'Pulse', icon: Activity, feature: null as string | null },
  { href: '/pulse/command-center', label: 'Command Center', icon: LayoutGrid, feature: null as string | null },
  { href: '/build', label: 'Build', icon: Blocks, feature: null as string | null },
  { href: '/workflows', label: 'Workflows', icon: Workflow, feature: null as string | null },
  { href: '/connectors', label: 'Connectors', icon: Plug, feature: null },
  { href: '/llm', label: 'LLM Connector', icon: Bot, feature: null as string | null },
  { href: '/vector', label: 'Vector Connector', icon: HardDrive, feature: null as string | null },
  { href: '/llm-usage', label: 'LLM Usage', icon: BarChart3, feature: 'llm_usage' },
  { href: '/settings', label: 'Settings', icon: Settings, feature: null },
];

const adminItems = [
  { href: '/admin', label: 'Admin Panel', icon: Shield },
];

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const { userData } = useApi();
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { setTheme } = useTheme();

  // Apply theme saved in user preferences when userData loads
  useEffect(() => {
    const serverTheme = userData?.preferences?.theme as Theme | undefined;
    if (serverTheme) setTheme(serverTheme);
  }, [userData?.preferences?.theme]);

  // Use fresh DB data when available, fall back to session while loading
  const currentPlan = userData?.plan ?? session?.user?.plan ?? 'free';
  const currentFeatures = userData?.features ?? session?.user?.features ?? {};
  const currentTrialEndsAt = userData?.trialEndsAt ?? session?.user?.trialEndsAt ?? null;
  const isAdmin = (userData?.role ?? session?.user?.role) === 'admin';

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  // Open Gruveon Guide from anywhere (e.g. Settings or sidebar)
  useEffect(() => {
    const onOpen = () => setGuideOpen(true);
    window.addEventListener('orbit-open-guide', onOpen);
    return () => window.removeEventListener('orbit-open-guide', onOpen);
  }, []);

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <GuidedTourTrigger />
      <OrbitGuide open={guideOpen} onOpenChange={setGuideOpen} />

      {/* Mobile backdrop — close sidebar when tapping outside */}
      <div
        aria-hidden
        className={cn(
          'fixed inset-0 z-40 bg-black/50 lg:hidden transition-opacity',
          mobileMenuOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
        onClick={() => setMobileMenuOpen(false)}
      />

      {/* Sidebar — overlay on mobile, inline on lg+ */}
      <aside
        data-tour="sidebar"
        className={cn(
          'flex flex-col bg-black border-r border-white/5 transition-all duration-300 shrink-0',
          'fixed lg:relative inset-y-0 left-0 z-50',
          'w-64',
          collapsed && 'lg:w-16',
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        {/* Logo + collapse (desktop) / close (mobile) */}
        <div className="flex items-center justify-between h-11 px-3 border-b border-white/10">
          {!collapsed && (
            <Link href="/dashboard" className="font-bold text-base text-white tracking-tight">
              Gruveon
            </Link>
          )}
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0 text-white/80 hover:bg-white/10 hover:text-white"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
            >
              <PanelRightOpen className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(!collapsed)}
              className="hidden lg:flex shrink-0 text-white/80 hover:bg-white/10 hover:text-white"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeft className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </Button>
          </div>
        </div>

        {/* Main nav — full lime bg for exact active, left bar + lime text for child route */}
        <nav className="flex-1 p-2 space-y-0.5">
          {navItems
            .filter(
              (item) =>
                !(item as { hidden?: boolean }).hidden &&
                (!item.feature || hasFeature({ plan: currentPlan, trialEndsAt: currentTrialEndsAt, features: currentFeatures }, item.feature as any))
            )
            .map((item) => {
            const isExactActive = pathname === item.href;
            // Connect Org: treat /orgs/[orgId] and /orgs/[orgId]/... as child (so selector shows on org detail page)
            const isChildActive =
              !isExactActive &&
              (pathname.startsWith(item.href + '/') ||
                (item.href === '/orgs/connect' && pathname.startsWith('/orgs/') && pathname !== '/orgs/connect'));
            // Shift: treat org detail routes /orgs/[id] and /orgs/[id]/... as child so Shift stays selected
            const isShiftChildActive =
              item.href === '/shift' &&
              pathname.startsWith('/orgs/') &&
              !pathname.startsWith('/orgs/connect');
            const isActive = isExactActive || isChildActive || isShiftChildActive;
            return (
              <Link
                key={item.href}
                href={item.href}
                data-tour={`sidebar-${item.label.toLowerCase().replace(/\s+/g, '-')}`}
                className={cn(
                  'flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-sm transition-all duration-150 border-l-[3px] border-transparent',
                  isActive
                    ? 'border-orbit-lime text-orbit-lime font-medium bg-transparent hover:bg-white/5'
                    : 'text-white/70 hover:bg-white/10 hover:text-white'
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span>{item.label}</span>}
              </Link>
            );
          })}

          {isAdmin && (
            <>
              <div className={cn('my-2 border-t border-white/10', collapsed && 'mx-2')} />
              {adminItems.map((item) => {
                const isExactActive = pathname === item.href;
                const isChildActive = pathname.startsWith(item.href + '/');
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      'flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-sm transition-all duration-150 border-l-[3px] border-transparent',
                      isExactActive || isChildActive
                        ? 'border-orbit-lime text-orbit-lime font-medium bg-transparent hover:bg-white/5'
                        : 'text-white/70 hover:bg-white/10 hover:text-white'
                    )}
                  >
                    <item.icon className="h-4 w-4 shrink-0" />
                    {!collapsed && <span>{item.label}</span>}
                  </Link>
                );
              })}
            </>
          )}
        </nav>

        {/* Bottom section — Gruveon Guide + User (PartyRock-style) */}
        <div className="border-t border-white/10 space-y-0.5 p-1.5">
          {!collapsed && (
            <button
              type="button"
              onClick={() => setGuideOpen(true)}
              className="flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-sm text-orbit-lime hover:bg-white/10 hover:text-white transition-all duration-150 border-l-[3px] border-transparent"
            >
              <BookOpen className="h-4 w-4 shrink-0" />
              <span>Gruveon Guide</span>
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button data-tour="user-menu" className="flex items-center gap-2.5 w-full px-2.5 py-1.5 rounded-md text-white/70 hover:bg-white/10 hover:text-white transition-all duration-150">
                <User className="h-4 w-4 shrink-0" />
                {!collapsed && (
                  <div className="text-left overflow-hidden">
                    <p className="text-sm font-medium truncate text-white">
                      {session?.user?.name || 'User'}
                    </p>
                    {currentPlan === 'trial' && currentTrialEndsAt && (() => {
                      const days = trialDaysRemaining(currentTrialEndsAt);
                      return days !== null && days >= 0 ? (
                        <p className="text-xs text-amber-400/90">Trial {days} days</p>
                      ) : null;
                    })()}
                  </div>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel>My Account</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => setGuideOpen(true)}>
                <BookOpen className="mr-2 h-4 w-4" />
                Gruveon Guide
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link href="/settings">
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </Link>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  clearTourCompleted();
                  signOut({ callbackUrl: '/login' });
                }}
              >
                <LogOut className="mr-2 h-4 w-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        {/* Mobile: top bar with menu button + Trial badge */}
        <div className="flex lg:hidden h-12 shrink-0 items-center gap-3 border-b border-border bg-background px-4">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setMobileMenuOpen(true)}
            className="shrink-0 -ml-1 min-h-[44px] min-w-[44px]"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </Button>
          <span className="font-semibold text-foreground truncate">Gruveon</span>
          {currentPlan === 'trial' && currentTrialEndsAt && (() => {
            const days = trialDaysRemaining(currentTrialEndsAt);
            return days !== null && days >= 0 ? (
              <span className="text-xs font-medium px-2 py-0.5 rounded bg-amber-500/20 text-amber-600 dark:text-amber-400">
                Trial {days} days
              </span>
            ) : null;
          })()}
        </div>
        <main data-tour="main" className="flex-1 overflow-auto bg-background">{children}</main>
      </div>
      <Toaster position="bottom-right" richColors closeButton duration={5000} />
    </div>
  );
}
