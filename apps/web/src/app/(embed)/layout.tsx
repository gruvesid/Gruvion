'use client';

/**
 * Minimal layout for embed routes (e.g. Connect org in modal).
 * No sidebar or app chrome — only the page content for a clean iframe.
 */
export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen w-full bg-background">
      {children}
    </div>
  );
}
