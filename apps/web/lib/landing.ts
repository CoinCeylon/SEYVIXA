'use client';

import { useEffect, useState } from 'react';

// Resolves the SEYVIXA marketing landing page URL for both local dev and hosted Render deployment.
const DEFAULT_HOSTED_LANDING_URL = 'https://seyvixa-landing.onrender.com';
const DEFAULT_LOCAL_LANDING_URL = 'http://localhost:5173';

function getConfiguredLandingUrl(): string {
  const configured = process.env.NEXT_PUBLIC_LANDING_URL?.trim();
  return configured ? configured.replace(/\/+$/, '') : DEFAULT_HOSTED_LANDING_URL;
}

export function getLandingUrl(): string {
  const configured = process.env.NEXT_PUBLIC_LANDING_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (typeof window !== 'undefined') {
    const host = window.location.hostname;
    if (host === 'localhost' || host === '127.0.0.1') {
      return DEFAULT_LOCAL_LANDING_URL;
    }
  }
  return DEFAULT_HOSTED_LANDING_URL;
}

/**
 * Hydration-safe React hook for rendering links back to the landing page.
 * Matches SSR output on initial render, then updates to localhost:5173 in local dev.
 */
export function useLandingUrl(): string {
  const [url, setUrl] = useState<string>(getConfiguredLandingUrl);
  useEffect(() => {
    setUrl(getLandingUrl());
  }, []);
  return url;
}
