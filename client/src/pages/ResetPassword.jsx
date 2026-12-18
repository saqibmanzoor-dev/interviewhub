import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../services/api';
import { Button, Input } from '../components/ui';

export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!token.trim()) {
      setError('A valid password reset token from your email is required.');
      return;
    }
    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post('/auth/reset-password', {
        email: email.trim() || undefined,
        token: token.trim(),
        newPassword
      });
      toast.success('Password updated. Please sign in.');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or expired reset token.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h1 className="text-lg font-semibold text-zinc-50">Set new password</h1>
        <p className="mt-1 text-xs text-zinc-400">
          Enter the reset token from your email and choose a new password.
        </p>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <Input
            id="reset-email"
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            id="reset-token"
            label="Reset token"
            className="font-mono text-xs"
            placeholder="Paste token from email"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            required
          />
          <Input
            id="reset-password"
            label="New password"
            type="password"
            placeholder="At least 6 characters"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            required
          />
          <Button type="submit" loading={submitting} className="w-full">
            Update password
          </Button>
          <Link to="/login" className="block text-center text-xs text-zinc-500 hover:text-zinc-300">
            Back to sign in
          </Link>
        </form>
      </div>
    </div>
  );
}
