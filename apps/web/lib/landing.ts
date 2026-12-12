// Resolves the SEYVIXA marketing landing page URL for both local dev and hosted Render deployment.
const DEFAULT_HOSTED_LANDING_URL = 'https://seyvixa-landing.onrender.com';
const DEFAULT_LOCAL_LANDING_URL = 'http://localhost:5173';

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
