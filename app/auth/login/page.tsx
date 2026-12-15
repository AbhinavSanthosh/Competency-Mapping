'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Brain, Eye, EyeOff, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { BRAND, INK, MUTED } from '@/lib/config';
import { getToken, postJson, saveSession } from '@/lib/auth/client';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [linkLoading, setLinkLoading] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [next, setNext] = useState('/dashboard');

  useEffect(() => {
    if (getToken()) router.replace('/dashboard');
    const params = new URLSearchParams(window.location.search);
    const target = params.get('next');
    if (target && target.startsWith('/')) setNext(target);
  }, [router]);

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const handleLogin = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(null);
    if (!emailValid || !password) {
      toast.error('Enter your email and password');
      return;
    }
    setLoading(true);
    try {
      const { res, data } = await postJson<any>('/auth/login-email', {
        email: email.trim(),
        password,
      });
      if (!res.ok || !data?.Token) {
        toast.error(data?.Msg || 'Invalid email or password');
        return;
      }
      saveSession(data.Token, data.User);
      router.replace(next);
    } catch (err: any) {
      toast.error(err?.message || 'Network error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const sendLink = async (kind: 'magic' | 'forgot') => {
    if (!emailValid) {
      toast.error('Enter your email first');
      return;
    }
    const setBusy = kind === 'magic' ? setLinkLoading : setForgotLoading;
    setBusy(true);
    setNotice(null);
    try {
      const { data } = await postJson<any>(kind === 'magic' ? '/auth/magic-link' : '/auth/forgot', {
        email: email.trim(),
      });
      setNotice(data?.Msg || 'If your email is registered, we sent you a link.');
    } catch (err: any) {
      toast.error(err?.message || 'Network error. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-5 py-12" style={{ backgroundColor: '#F7F9FC' }}>
      <div className="w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl" style={{ backgroundColor: `${BRAND}1A` }}>
            <Brain className="h-6 w-6" style={{ color: BRAND }} />
          </div>
          <span className="text-xl font-semibold" style={{ color: INK }}>MindLMS</span>
        </div>

        <Card className="border-0 shadow-xl shadow-slate-200/60">
          <CardContent className="p-8">
            <div className="mb-6 space-y-2">
              <h1 className="text-2xl font-semibold" style={{ color: INK }}>Welcome back</h1>
              <p className="text-sm" style={{ color: MUTED }}>Log in to view your results.</p>
            </div>

            {notice && (
              <Alert className="mb-5 border-emerald-200 bg-emerald-50 text-emerald-800">
                <AlertDescription>{notice}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleLogin} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@school.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password">Password</Label>
                  <button
                    type="button"
                    onClick={() => sendLink('forgot')}
                    disabled={forgotLoading}
                    className="text-xs font-medium hover:underline disabled:opacity-60"
                    style={{ color: BRAND }}
                  >
                    {forgotLoading ? 'Sending...' : 'Forgot password?'}
                  </button>
                </div>
                <div className="relative">
                  <Input
                    id="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute inset-y-0 right-0 flex items-center px-3"
                    style={{ color: MUTED }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <Button
                type="submit"
                disabled={loading}
                className="h-11 w-full text-white hover:opacity-90"
                style={{ backgroundColor: BRAND }}
              >
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Logging in...
                  </>
                ) : (
                  'Log in'
                )}
              </Button>
            </form>

            <div className="my-5 flex items-center gap-3 text-xs" style={{ color: MUTED }}>
              <span className="h-px flex-1 bg-border" />
              or
              <span className="h-px flex-1 bg-border" />
            </div>

            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              disabled={linkLoading}
              onClick={() => sendLink('magic')}
            >
              {linkLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Sending...
                </>
              ) : (
                'Email me a login link'
              )}
            </Button>

            <p className="mt-6 text-center text-sm" style={{ color: MUTED }}>
              New here?{' '}
              <Link href="/auth/signup" className="font-medium hover:underline" style={{ color: BRAND }}>
                Create an account
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
