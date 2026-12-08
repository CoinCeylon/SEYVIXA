import React from 'react';
import { NotConnectedPage } from '../../components/ui/Primitives';

export default function IntegrationsManagementPage() {
  return (
    <NotConnectedPage
      title="Integrations"
      section="Management"
      description="External connector management (Serper, Blockfrost, Midnight Preview, LLM providers) is currently configured via server-side environment variables and is not exposed for browser mutation."
    />
  );
}
