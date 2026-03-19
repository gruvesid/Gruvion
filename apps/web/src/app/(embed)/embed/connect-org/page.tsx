'use client';

import { ConnectOrgForm } from '@/components/connect-org-form';

/**
 * Connect org form in a minimal layout (no sidebar).
 * Used when opening Connect org from the Shift modal iframe.
 * URL: /embed/connect-org (optional ?reconnect=orgId)
 */
export default function EmbedConnectOrgPage() {
  return <ConnectOrgForm embed />;
}
