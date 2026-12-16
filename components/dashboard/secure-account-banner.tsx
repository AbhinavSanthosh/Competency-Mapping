'use client';

import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { BRAND } from '@/lib/config';
import { getMe, postJson, SessionUser } from '@/lib/auth/client';

const DISMISS_KEY = 'secureAccountBannerDismissed';

export function SecureAccountBanner() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [dismissed, setDismissed] = useState(true);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setDismissed(localStorage.getItem(DISMISS_KEY) === '1');
    getMe().then((me) => setUser(me));
  }, []);

  const dismiss = () => {
    localStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  const resend = async () => {
    setSending(true);
    try {
      const { data } = await postJson<any>('/auth/resend-password', {});
      toast.success(data?.Msg || 'We sent you a link to set your password');
    } catch (err: any) {
      toast.error(err?.message || 'Could not send the link');
    } finally {
      setSending(false);
    }
  };

  if (dismissed || !user || user.hasPassword !== false) return null;

  return (
    <div
      className="flex flex-col gap-3 rounded-lg px-4 py-3 text-sm text-white sm:flex-row sm:items-center sm:justify-between"
      style={{ backgroundColor: BRAND }}
    >
      <div className="flex items-center gap-2">
        <KeyRound className="h-4 w-4 shrink-0" />
        <span>Secure your account by setting a password so you can log in anytime.</span>
      </div>
      <div className="flex items-center gap-2 self-start sm:self-auto">
        <Button
          size="sm"
          variant="secondary"
          className="h-8 bg-white text-[#2E58A6] hover:bg-white/90"
          disabled={sending}
          onClick={resend}
        >
          {sending ? 'Sending...' : 'Set password'}
        </Button>
        <button onClick={dismiss} className="rounded p-1 hover:bg-white/10" aria-label="Dismiss">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
