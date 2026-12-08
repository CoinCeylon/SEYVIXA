import React from 'react';
import { NotConnectedPage } from '../../components/ui/Primitives';

export default function ReportsManagementPage() {
  return (
    <NotConnectedPage
      title="Reports & Analytics"
      section="Management"
      description="Cross-procurement reporting and exportable compliance analytics are not yet backed by a dedicated server API endpoint. Per-procurement decision logs and settlement evidence can be exported from the Trust Centre and Settlement Centre."
    />
  );
}
