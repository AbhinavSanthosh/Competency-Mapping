'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CheckCircle2, Loader2, ShieldCheck, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { CapsLogo } from '@/components/brand/CapsBrand';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { BRAND, INK, MUTED } from '@/lib/config';
import { getMe, postJson, saveSession } from '@/lib/auth/client';

type Form = {
  fullName: string;
  email: string;
  phone: string;
  className: string;
  consent: boolean;
};

const emptyForm: Form = {
  fullName: '',
  email: '',
  phone: '',
  className: '',
  consent: false,
};

function validateField(field: keyof Form, form: Form): string {
  switch (field) {
    case 'fullName':
      return form.fullName.trim().length >= 2 ? '' : 'Enter your full name';
    case 'email':
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) ? '' : 'Enter a valid email address';
    case 'phone':
      return /^[6-9]\d{9}$/.test(form.phone.trim()) ? '' : 'Enter a valid 10-digit mobile number';
    case 'className':
      return form.className.trim().length >= 2 ? '' : 'Enter your class or course';
    case 'consent':
      return form.consent ? '' : 'Please accept to continue';
    default:
      return '';
  }
}

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState<Form>(emptyForm);
  const [errors, setErrors] = useState<Partial<Record<keyof Form, string>>>({});
  const [touched, setTouched] = useState<Partial<Record<keyof Form, boolean>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [existing, setExisting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [next, setNext] = useState('/riasec');

  useEffect(() => {
    let cancelled = false;
    const target = new URLSearchParams(window.location.search).get('next');
    const safeTarget =
      target && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')
        ? target
        : '/riasec';
    setNext(safeTarget);
    getMe().then((me) => {
      if (!cancelled && me) router.replace(safeTarget);
    });
    return () => {
      cancelled = true;
    };
  }, [router]);

  const setField = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === 'email') {
      setExisting(false);
      setNotice(null);
    }
    if (touched[key]) {
      setErrors((prev) => ({ ...prev, [key]: validateField(key, { ...form, [key]: value }) }));
    }
  };

  const blur = (key: keyof Form) => {
    setTouched((prev) => ({ ...prev, [key]: true }));
    setErrors((prev) => ({ ...prev, [key]: validateField(key, form) }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setNotice(null);
    setExisting(false);

    const nextErrors = (Object.keys(form) as (keyof Form)[]).reduce((acc, key) => {
      const message = validateField(key, form);
      if (message) acc[key] = message;
      return acc;
    }, {} as Partial<Record<keyof Form, string>>);

    setErrors(nextErrors);
    setTouched({ fullName: true, email: true, phone: true, className: true, consent: true });

    if (Object.keys(nextErrors).length) {
      toast.error('Please fix the highlighted fields');
      return;
    }

    setSubmitting(true);
    try {
      const email = form.email.trim().toLowerCase();
      const check = await postJson<{ Status?: boolean; Exists?: boolean }>('/auth/check-email', { email });
      if (check.res.ok && check.data?.Exists) {
        setExisting(true);
        return;
      }

      const { res, data } = await postJson<any>('/auth/signup', {
        fullName: form.fullName.trim(),
        email,
        phone: `+91${form.phone.trim()}`,
        className: form.className,
        consent: form.consent,
      });

      if (!res.ok) {
        toast.error(data?.Msg || 'Could not create your account. Please try again.');
        return;
      }

      // New accounts get an httpOnly session cookie; existing accounts just
      // receive a login link. Both responses look identical to JavaScript.
      const me = await getMe();
      if (me) {
        saveSession(me);
        toast.success('You are in. Starting your test...');
        router.replace(next);
        return;
      }

      setNotice(data?.Msg || 'Check your email for the next step.');
    } catch (err: any) {
      toast.error(err?.message || 'Network error. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const loginParams = new URLSearchParams();
  if (form.email.trim()) loginParams.set('email', form.email.trim().toLowerCase());
  if (next !== '/riasec') loginParams.set('next', next);
  const loginQuery = loginParams.toString();
  const loginHref = loginQuery ? `/auth/login?${loginQuery}` : '/auth/login';

  return (
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between p-12 text-white"
        style={{ background: `linear-gradient(160deg, ${INK} 0%, #123a75 55%, ${BRAND} 100%)` }}
      >
        <div className="inline-flex w-fit items-center rounded-xl bg-white px-4 py-3 shadow-sm">
          <CapsLogo className="h-9 w-auto" priority />
        </div>

        <div className="max-w-md space-y-6">
          <h1 className="text-4xl font-semibold leading-tight">Understand how you think.</h1>
          <p className="text-white/75">
            A short, science-backed assessment designed for students. Learn your strengths,
            spot what to work on, and get a clear report in minutes.
          </p>
          <ul className="space-y-4 text-sm text-white/85">
            <li className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
              Start the test straight away, no verification delay.
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
              Your report is private and linked only to your account.
            </li>
            <li className="flex items-start gap-3">
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0" />
              Get your detailed report by email as well.
            </li>
          </ul>
        </div>

        <p className="text-xs text-white/50">
          CAPS. Built for students.
        </p>
      </aside>

      <main className="flex min-h-screen items-center justify-center px-5 py-12">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center lg:hidden">
            <CapsLogo className="h-10 w-auto" priority />
          </div>

          <Card className="border-0 shadow-none lg:shadow-xl lg:shadow-slate-200/60">
            <CardContent className="p-0 lg:p-8">
              <div className="mb-6 space-y-2">
                <h2 className="text-2xl font-semibold" style={{ color: INK }}>Create your account</h2>
                <p className="text-sm" style={{ color: MUTED }}>
                  It takes less than a minute. Your test starts right after.
                </p>
              </div>

              {existing && (
                <Alert className="mb-5 border-amber-200 bg-amber-50 text-amber-900">
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                    <span>This email is already registered. Please log in instead.</span>
                    <Button
                      asChild
                      size="sm"
                      className="h-8 text-white hover:opacity-90"
                      style={{ backgroundColor: BRAND }}
                    >
                      <Link href={loginHref}>Log in</Link>
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              {notice && (
                <Alert className="mb-5 border-emerald-200 bg-emerald-50 text-emerald-800">
                  <AlertDescription>{notice}</AlertDescription>
                </Alert>
              )}

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <div className="space-y-1.5">
                  <Label htmlFor="fullName">Full name</Label>
                  <Input
                    id="fullName"
                    autoComplete="name"
                    placeholder="e.g. Ananya Sharma"
                    value={form.fullName}
                    onChange={(e) => setField('fullName', e.target.value)}
                    onBlur={() => blur('fullName')}
                    aria-invalid={Boolean(errors.fullName)}
                    className={errors.fullName ? 'border-red-400 focus-visible:ring-red-300' : ''}
                  />
                  {errors.fullName && <p className="text-xs text-red-500">{errors.fullName}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@school.com"
                    value={form.email}
                    onChange={(e) => setField('email', e.target.value)}
                    onBlur={() => blur('email')}
                    aria-invalid={Boolean(errors.email)}
                    className={errors.email ? 'border-red-400 focus-visible:ring-red-300' : ''}
                  />
                  {errors.email && <p className="text-xs text-red-500">{errors.email}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="phone">Mobile number</Label>
                  <div className="flex">
                    <span className="inline-flex items-center rounded-l-md border border-r-0 border-input bg-muted px-3 text-sm" style={{ color: MUTED }}>
                      +91
                    </span>
                    <Input
                      id="phone"
                      inputMode="numeric"
                      autoComplete="tel-national"
                      placeholder="9876543210"
                      maxLength={10}
                      value={form.phone}
                      onChange={(e) => setField('phone', e.target.value.replace(/\D/g, '').slice(0, 10))}
                      onBlur={() => blur('phone')}
                      aria-invalid={Boolean(errors.phone)}
                      className={`rounded-l-none ${errors.phone ? 'border-red-400 focus-visible:ring-red-300' : ''}`}
                    />
                  </div>
                  {errors.phone && <p className="text-xs text-red-500">{errors.phone}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="className">Class / course</Label>
                  <Input
                    id="className"
                    placeholder="e.g. B.Tech CSE, 3rd year"
                    maxLength={60}
                    value={form.className}
                    onChange={(e) => setField('className', e.target.value)}
                    onBlur={() => blur('className')}
                    aria-invalid={Boolean(errors.className)}
                    className={errors.className ? 'border-red-400 focus-visible:ring-red-300' : ''}
                  />
                  {errors.className && <p className="text-xs text-red-500">{errors.className}</p>}
                </div>

                <label className="flex items-start gap-3 pt-1 text-sm" style={{ color: MUTED }}>
                  <input
                    type="checkbox"
                    checked={form.consent}
                    onChange={(e) => setField('consent', e.target.checked)}
                    onBlur={() => blur('consent')}
                    className="mt-0.5 h-4 w-4 rounded border-input accent-[#2E58A6]"
                  />
                  <span>
                    I agree to be contacted about my results and understand this assessment is for
                    guidance, not a diagnosis.
                  </span>
                </label>
                {errors.consent && <p className="-mt-2 text-xs text-red-500">{errors.consent}</p>}

                <Button
                  type="submit"
                  disabled={submitting}
                  className="h-11 w-full text-white hover:opacity-90"
                  style={{ backgroundColor: BRAND }}
                >
                  {submitting ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Creating account...
                    </>
                  ) : (
                    'Start Test'
                  )}
                </Button>
              </form>

              <p className="mt-6 text-center text-sm" style={{ color: MUTED }}>
                Already have an account?{' '}
                <Link href={loginHref} className="font-medium hover:underline" style={{ color: BRAND }}>
                  Log in
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
