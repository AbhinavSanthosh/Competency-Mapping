'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Brain, Check, Eye, EyeOff, Loader2, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { BRAND, INK, MUTED } from '@/lib/config';
import { postJson, saveSession } from '@/lib/auth/client';

const rules = [
  { key: 'length', label: 'At least 8 characters', test: (v: string) => v.length >= 8 },
  { key: 'upper', label: 'An uppercase letter', test: (v: string) => /[A-Z]/.test(v) },
  { key: 'lower', label: 'A lowercase letter', test: (v: string) => /[a-z]/.test(v) },
  { key: 'number', label: 'A number', test: (v: string) => /\d/.test(v) },
  { key: 'symbol', label: 'A symbol', test: (v: string) => /[^A-Za-z0-9]/.test(v) },
];

export default function SetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const value = params.get('token');
    if (!value) setExpired(true);
    else setToken(value);
  }, []);

  const passed = useMemo(() => rules.filter((rule) => rule.test(password)).length, [password]);
  const strength = ['Too weak', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong'][passed];
  const strengthColor = passed <= 2 ? 'bg-red-500' : passed === 3 ? 'bg-amber-500' : 'bg-emerald-500';
  const canSubmit = passed >= 3 && password === confirm && password.length > 0;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!token) return;
    if (passed < 3) {
      toast.error('Choose a stronger password');
      return;
    }
    if (password !== confirm) {
      toast.error('Passwords do not match');
      return;
    }

    setSubmitting(true);
    try {
      const { res, data } = await postJson<any>('/auth/set-password', {
        token,
        password,
        confirmPassword: confirm,
      });
      if (!res.ok || !data?.Token) {
        if (data?.Code === 'INVALID_TOKEN') {
          setExpired(true);
        } else {
          toast.error(data?.Msg || 'Could not set your password. Please try again.');
        }
        return;
      }
      saveSession(data.Token, data.User);
      setSuccess(true);
      toast.success('Password set. You are logged in.');
      setTimeout(() => router.replace('/dashboard'), 1500);
    } catch (err: any) {
      toast.error(err?.message || 'Network error. Please try again.');
    } finally {
      setSubmitting(false);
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
            {expired ? (
              <div className="space-y-4 text-center">
                <h1 className="text-xl font-semibold" style={{ color: INK }}>This link has expired</h1>
                <p className="text-sm" style={{ color: MUTED }}>
                  Password links can only be used once and expire after a short time.
                </p>
                <Button asChild className="w-full text-white" style={{ backgroundColor: BRAND }}>
                  <Link href="/auth/login">Return to login</Link>
                </Button>
                <p className="text-xs" style={{ color: MUTED }}>
                  You can request a new link from the login page.
                </p>
              </div>
            ) : success ? (
              <div className="space-y-3 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100">
                  <Check className="h-6 w-6 text-emerald-600" />
                </div>
                <h1 className="text-xl font-semibold" style={{ color: INK }}>Password set</h1>
                <p className="text-sm" style={{ color: MUTED }}>Taking you to your dashboard...</p>
              </div>
            ) : (
              <>
                <div className="mb-6 space-y-2">
                  <h1 className="text-2xl font-semibold" style={{ color: INK }}>Create a password</h1>
                  <p className="text-sm" style={{ color: MUTED }}>
                    Use it to log in next time. Your test results stay private.
                  </p>
                </div>

                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <Label htmlFor="password">New password</Label>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Create a password"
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

                  <div className="space-y-2">
                    <div className="flex gap-1">
                      {[0, 1, 2, 3, 4].map((index) => (
                        <span
                          key={index}
                          className={`h-1.5 flex-1 rounded-full ${index < passed ? strengthColor : 'bg-slate-200'}`}
                        />
                      ))}
                    </div>
                    <p className="text-xs" style={{ color: MUTED }}>Strength: {strength}</p>
                    <ul className="space-y-1">
                      {rules.map((rule) => {
                        const ok = rule.test(password);
                        return (
                          <li key={rule.key} className="flex items-center gap-2 text-xs" style={{ color: ok ? '#047857' : MUTED }}>
                            {ok ? <Check className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" />}
                            {rule.label}
                          </li>
                        );
                      })}
                    </ul>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="confirm">Confirm password</Label>
                    <Input
                      id="confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter your password"
                      value={confirm}
                      onChange={(e) => setConfirm(e.target.value)}
                    />
                    {confirm && password !== confirm && (
                      <p className="text-xs text-red-500">Passwords do not match</p>
                    )}
                  </div>

                  <Button
                    type="submit"
                    disabled={submitting || !canSubmit}
                    className="h-11 w-full text-white hover:opacity-90"
                    style={{ backgroundColor: BRAND }}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      'Save password'
                    )}
                  </Button>
                </form>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
