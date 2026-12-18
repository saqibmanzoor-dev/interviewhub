import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { Button, Input } from '../components/ui';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      setSubmitted(true);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to process request.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h1 className="text-lg font-semibold text-zinc-50">Reset password</h1>
        <p className="mt-1 text-xs text-zinc-400">
          We&apos;ll send a secure reset link to your email if an account exists.
        </p>

        {submitted ? (
          <div className="mt-5 space-y-4">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-400">
              If an account exists for <strong>{email}</strong>, password reset instructions have been sent.
            </div>
            <Link to="/login" className="block text-center text-xs text-zinc-300 hover:underline">
              Return to sign in
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {error}
              </div>
            )}
            <Input
              id="forgot-email"
              label="Email"
              type="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Button type="submit" loading={submitting} className="w-full">
              Send reset link
            </Button>
            <Link to="/login" className="block text-center text-xs text-zinc-500 hover:text-zinc-300">
              Back to sign in
            </Link>
          </form>
        )}
      </div>
    </div>
  );
}
