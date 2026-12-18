import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { Button, Input } from '../components/ui';

export default function VerifyOtp() {
  const { verifyRegisterOtp, resendOtp, isSubmitting } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();

  const [email, setEmail] = useState(location.state?.email || '');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [cooldown, setCooldown] = useState(60);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function handleVerify(e) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !/^\d{6}$/.test(otp.trim())) {
      setError('Enter your email and the 6-digit verification code.');
      return;
    }

    const res = await verifyRegisterOtp({ email: email.trim(), otp: otp.trim() });
    if (res.success) {
      toast.success('Email verified');
      navigate('/dashboard', { replace: true });
    } else {
      setError(res.error || 'Invalid or expired code.');
    }
  }

  async function handleResend() {
    if (cooldown > 0 || !email.trim()) return;
    const res = await resendOtp(email.trim(), 'registration');
    if (res.success) {
      toast.success('Verification code resent');
      setCooldown(60);
      setError('');
    } else {
      setError(res.error || 'Could not resend code.');
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h1 className="text-lg font-semibold text-zinc-50">Verify email</h1>
        <p className="mt-1 text-xs text-zinc-400">
          Enter the 6-digit code sent to your inbox.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {error}
          </div>
        )}

        <form onSubmit={handleVerify} className="mt-5 space-y-4">
          <Input
            id="otp-email"
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            id="otp-code"
            label="6-digit code"
            inputMode="numeric"
            maxLength={6}
            placeholder="000000"
            className="font-mono tracking-[0.4em] text-center text-base"
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
            required
          />
          <Button type="submit" loading={isSubmitting} className="w-full">
            Verify &amp; Continue
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs text-zinc-500">
          <button
            type="button"
            disabled={cooldown > 0}
            onClick={handleResend}
            className="text-zinc-300 hover:underline disabled:opacity-40 disabled:no-underline"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
          </button>
          <Link to="/register" className="hover:text-zinc-300">
            Back to sign up
          </Link>
        </div>
      </div>
    </div>
  );
}
