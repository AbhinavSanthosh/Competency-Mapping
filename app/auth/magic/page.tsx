'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Loader2, XCircle } from 'lucide-react';

import { CapsLogo } from '@/components/brand/CapsBrand';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BRAND, INK, MUTED } from '@/lib/config';
import { postJson, saveSession } from '@/lib/auth/client';

type State = 'loading' | 'error';

// Module-level guard: React Strict Mode mounts effects twice in dev, and a
// one-time token must be consumed exactly once per page load.
const inFlight = new Map<string, Promise<{ res: Response; data: any }>>();

function consumeOnce(token: string) {
  const existing = inFlight.get(token);
  if (existing) return existing;
  const request = postJson<any>('/auth/consume-link', { token });
  inFlight.set(token, request);
  return request;
}

export default function MagicLinkPage() {
  const router = useRouter();
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    let cancelled = false;

    async function consume() {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('token');
      if (!token) {
        setState('error');
        return;
      }
      try {
        const { res, data } = await consumeOnce(token);
        if (cancelled) return;
        if (!res.ok || !data?.Token) {
          setState('error');
          return;
        }
        saveSession(data.User);
        router.replace('/riasec');
      } catch {
        if (!cancelled) setState('error');
      }
    }

    consume();
    return () => {
      cancelled = true;
    };
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#F2E5D8] to-white px-5 py-12">
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center">
          <CapsLogo className="h-12 w-auto" priority />
        </div>

        <Card className="border-0 shadow-xl shadow-slate-200/60">
          <CardContent className="p-8 text-center">
            {state === 'loading' ? (
              <div className="space-y-4">
                <Loader2 className="mx-auto h-8 w-8 animate-spin" style={{ color: BRAND }} />
                <h1 className="text-xl font-semibold" style={{ color: INK }}>Signing you in...</h1>
                <p className="text-sm" style={{ color: MUTED }}>One moment while we verify your link.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-red-50">
                  <XCircle className="h-6 w-6 text-red-500" />
                </div>
                <h1 className="text-xl font-semibold" style={{ color: INK }}>This link is invalid or expired</h1>
                <p className="text-sm" style={{ color: MUTED }}>
                  Login links can only be used once. Request a fresh one from the login page.
                </p>
                <Button asChild className="w-full text-white" style={{ backgroundColor: BRAND }}>
                  <Link href="/auth/login">Back to login</Link>
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
