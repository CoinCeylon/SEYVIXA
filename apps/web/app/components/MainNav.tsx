'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NAV_ITEMS } from '../../lib/journey';

export default function MainNav() {
  const pathname = usePathname() ?? '';
  return (
    <nav aria-label="Main" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium">
      {NAV_ITEMS.map(item => {
        const active = pathname === item.href || pathname.startsWith(item.href + '/');
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center rounded-md px-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 ${
              active ? 'bg-indigo-50 font-semibold text-indigo-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
