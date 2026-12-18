import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuthStore } from '../store/authStore';
import { Button, Input, Select } from '../components/ui';

export default function Register() {
  const { register, requestRegisterOtp, isSubmitting } = useAuthStore();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('candidate');
  const [title, setTitle] = useState('');
  const [useOtp, setUseOtp] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    if (!name.trim() || !email.trim() || password.length < 6) {
      setError('Enter your name, a valid email, and a password of at least 6 characters.');
      return;
    }

    const payload = {
      name: name.trim(),
      email: email.trim(),
      password,
      role,
      title: title.trim()
    };

    if (useOtp) {
      const res = await requestRegisterOtp(payload);
      if (res.success) {
        toast.success(res.message || 'Verification code sent');
        navigate('/verify-otp', { state: { email: payload.email } });
      } else {
        setError(res.error || 'Could not send verification code.');
      }
      return;
    }

    const res = await register(payload);
    if (res.success) {
      toast.success('Account created');
      navigate('/dashboard', { replace: true });
    } else {
      setError(res.error || 'Registration failed.');
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex flex-col items-center justify-center px-4 py-12">
      <Link to="/" className="mb-8 flex items-center gap-2.5 text-sm font-semibold text-zinc-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-zinc-50 text-xs font-bold text-zinc-950">
          IH
        </span>
        <span>InterviewHub</span>
      </Link>

      <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-[#111113] p-6">
        <h1 className="text-lg font-semibold text-zinc-50">Create account</h1>
        <p className="mt-1 text-xs text-zinc-400">
          Start scheduling or joining technical interviews.
        </p>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <Input
            id="reg-name"
            label="Full name"
            placeholder="Alex Rivera"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            id="reg-email"
            label="Email"
            type="email"
            autoComplete="email"
            placeholder="alex@company.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
          <Input
            id="reg-password"
            label="Password"
            type="password"
            autoComplete="new-password"
            placeholder="At least 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <Select id="reg-role" label="Account role" value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="candidate">Candidate</option>
            <option value="interviewer">Interviewer</option>
            <option value="recruiter">Recruiter</option>
          </Select>
          {role !== 'candidate' && (
            <Input
              id="reg-title"
              label="Role title (optional)"
              placeholder="Staff Software Engineer"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          )}

          <label className="flex items-center gap-2 pt-1 text-xs text-zinc-400 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useOtp}
              onChange={(e) => setUseOtp(e.target.checked)}
              className="rounded border-zinc-700 bg-zinc-950"
            />
            Verify email with 6-digit OTP code
          </label>

          <Button type="submit" loading={isSubmitting} className="w-full">
            {useOtp ? 'Send Verification Code' : 'Create account'}
          </Button>
        </form>
      </div>

      <p className="mt-6 text-xs text-zinc-500">
        Already have an account?{' '}
        <Link to="/login" className="text-zinc-200 hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}
