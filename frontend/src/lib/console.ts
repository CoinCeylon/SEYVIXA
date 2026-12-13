// Links from the landing page into the Procurement console (apps/web, Next.js).
// The console runs on its own origin, so these are plain anchors, not router links.
// Override with VITE_CONSOLE_URL in frontend/.env.local if the console runs elsewhere.
const CONSOLE_ORIGIN: string =
  (import.meta.env.VITE_CONSOLE_URL as string | undefined) ?? 'http://localhost:3000';

export function consoleUrl(
  path: '/workspace' | '/trust' | '/settlement' | '/login' | '/login?mode=signup',
): string {
  return `${CONSOLE_ORIGIN.replace(/\/$/, '')}${path}`;
}
