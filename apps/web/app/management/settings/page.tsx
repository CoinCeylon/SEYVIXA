import React from 'react';
import { NotConnectedPage } from '../../components/ui/Primitives';

export default function SettingsManagementPage() {
  return (
    <NotConnectedPage
      title="Settings"
      section="Management"
      description="Organization-level workspace settings and role management endpoints are not yet connected to the backend API. Theme preferences (light/dark) and sidebar layout can be controlled directly from the top bar and sidebar."
    />
  );
}
