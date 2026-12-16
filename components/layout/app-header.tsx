'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Brain, LogOut } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { BRAND, INK } from '@/lib/config';
import { firstName, logout, SessionUser } from '@/lib/auth/client';

interface AppHeaderProps {
  user?: SessionUser | null;
}

export function AppHeader({ user }: AppHeaderProps) {
  const router = useRouter();

  const handleLogout = async () => {
    await logout();
    router.replace('/auth/login');
  };

  const name = user ? firstName(user.name) : '';
  const initial = name ? name[0].toUpperCase() : '';

  return (
    <header className="border-b border-slate-200/70 bg-white">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-5">
        <Link href="/riasec" className="flex items-center gap-2.5">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-xl"
            style={{ backgroundColor: `${BRAND}17` }}
          >
            <Brain className="h-5 w-5" style={{ color: BRAND }} />
          </div>
          <span className="text-[17px] font-semibold tracking-tight" style={{ color: INK }}>
            MindLMS
          </span>
        </Link>
        <div className="flex items-center gap-3">
          {user && (
            <div className="hidden items-center gap-2.5 sm:flex">
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold"
                style={{ backgroundColor: `${BRAND}14`, color: BRAND }}
              >
                {initial}
              </span>
              <span className="text-sm font-medium" style={{ color: INK }}>
                {name}
              </span>
            </div>
          )}
          <Button
            variant="outline"
            size="sm"
            className="rounded-lg border-slate-200"
            onClick={handleLogout}
          >
            <LogOut className="mr-2 h-4 w-4" />
            Log out
          </Button>
        </div>
      </div>
    </header>
  );
}
