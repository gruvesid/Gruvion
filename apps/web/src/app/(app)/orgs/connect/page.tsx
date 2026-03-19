'use client';

import { useSearchParams } from 'next/navigation';
import { ConnectOrgForm } from '@/components/connect-org-form';

export default function ConnectOrgPage() {
  const searchParams = useSearchParams();
  const isEmbed =
    typeof window !== 'undefined' &&
    (window !== window.top || searchParams.get('embed') === '1');

  return <ConnectOrgForm embed={isEmbed} />;
}
