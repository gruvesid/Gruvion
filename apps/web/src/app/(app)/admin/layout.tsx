'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { redirect } from 'next/navigation';
import { LayoutDashboard, Users, FileText, Settings, Clock, ClipboardList } from 'lucide-react';
import { cn } from '@/lib/utils';

const adminNav = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/trial-requests', label: 'Trial Requests', icon: ClipboardList },
  { href: '/admin/users', label: 'Users', icon: Users },
  { href: '/admin/users/pending', label: 'Pending Approvals', icon: Clock },
  { href: '/admin/documents', label: 'Documents', icon: FileText },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const pathname = usePathname();

  if (session?.user?.role !== 'admin') {
    redirect('/dashboard');
  }

  return (
    <div className="flex h-full">
      {/* Admin Sub-sidebar */}
      <aside className="w-56 border-r bg-muted/30 p-4">
        <h2 className="font-semibold text-sm text-muted-foreground uppercase tracking-wider mb-4 px-2">
          Admin Panel
        </h2>
        <nav className="space-y-1">
          {adminNav.map((item) => {
            const isActive = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-2 px-2 py-2 rounded-md text-sm transition-colors',
                  isActive
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                )}
              >
                <item.icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </aside>

      {/* Admin Content */}
      <div className="flex-1 overflow-auto">{children}</div>
    </div>
  );
}
