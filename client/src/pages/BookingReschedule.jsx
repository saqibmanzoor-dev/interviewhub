import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../services/api';
import { Button, Card, Input, Textarea } from '../components/ui';

export default function BookingReschedule() {
  const { code } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const token = searchParams.get('token') || '';

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [newStart, setNewStart] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get(`/bookings/${encodeURIComponent(code)}`, {
          params: token ? { token } : {}
        });
        if (active) setBooking(res.data?.data || null);
      } catch (err) {
        if (active) setError(err.response?.data?.message || 'Booking not found.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [code, token]);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!newStart) return;
    setSubmitting(true);
    setError('');
    try {
      await api.post(`/bookings/${encodeURIComponent(code)}/reschedule`, {
        newSlotStart: new Date(newStart).toISOString(),
        reason: reason.trim(),
        token: token || undefined
      });
      toast.success('Interview rescheduled');
      navigate(`/booking/${encodeURIComponent(code)}/confirmation${token ? `?token=${encodeURIComponent(token)}` : ''}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to reschedule.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4 py-12">
      <Card className="max-w-md w-full space-y-4">
        <h1 className="text-base font-semibold text-zinc-50">Reschedule interview</h1>
        {loading ? (
          <p className="text-xs text-zinc-500">Loading booking…</p>
        ) : !booking ? (
          <p className="text-xs text-rose-400">{error || 'Booking not found.'}</p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <p className="text-xs text-zinc-400">
              Current session: <strong className="text-zinc-200">{booking.title}</strong> ({new Date(booking.scheduledStart).toLocaleString()})
            </p>
            {error && (
              <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {error}
              </div>
            )}
            <Input
              label="New date & time (local)"
              type="datetime-local"
              value={newStart}
              onChange={(e) => setNewStart(e.target.value)}
              required
            />
            <Textarea
              label="Reason (optional)"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex items-center justify-between pt-2">
              <Link to={`/booking/${code}/confirmation${token ? `?token=${encodeURIComponent(token)}` : ''}`} className="text-xs text-zinc-400 hover:text-zinc-200">
                Back
              </Link>
              <Button type="submit" loading={submitting}>Confirm New Time</Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
