import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import api from '../services/api';
import { Button, Card, Textarea } from '../components/ui';

export default function BookingCancel() {
  const { code } = useParams();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      try {
        const res = await api.get(`/bookings/${encodeURIComponent(code)}`, {
          params: token ? { token } : {}
        });
        if (active) {
          setBooking(res.data?.data || null);
          if (res.data?.data?.status === 'cancelled') setCancelled(true);
        }
      } catch (err) {
        if (active) setError(err.response?.data?.message || 'Booking not found.');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, [code, token]);

  async function handleCancel(e) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await api.post(`/bookings/${encodeURIComponent(code)}/cancel`, {
        reason: reason.trim(),
        token: token || undefined
      });
      setCancelled(true);
      toast.success('Booking cancelled');
    } catch (err) {
      setError(err.response?.data?.message || 'Unable to cancel booking.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4 py-12">
      <Card className="max-w-md w-full space-y-4">
        <h1 className="text-base font-semibold text-zinc-50">Cancel interview</h1>
        {loading ? (
          <p className="text-xs text-zinc-500">Loading booking…</p>
        ) : !booking ? (
          <p className="text-xs text-rose-400">{error || 'Booking not found.'}</p>
        ) : cancelled ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-300">
              This interview has been cancelled and the time slot has been released.
            </div>
            <Link to="/" className="inline-block text-xs text-zinc-300 hover:underline">
              Return home
            </Link>
          </div>
        ) : (
          <form onSubmit={handleCancel} className="space-y-4">
            <p className="text-xs text-zinc-400">
              Are you sure you want to cancel <strong className="text-zinc-200">{booking.title}</strong> scheduled for{' '}
              {new Date(booking.scheduledStart).toLocaleString()}?
            </p>
            {error && (
              <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
                {error}
              </div>
            )}
            <Textarea
              label="Reason (optional)"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="flex items-center justify-between pt-2">
              <Link to={`/booking/${code}/confirmation${token ? `?token=${encodeURIComponent(token)}` : ''}`} className="text-xs text-zinc-400 hover:text-zinc-200">
                Keep booking
              </Link>
              <Button type="submit" variant="danger" loading={submitting}>
                Confirm Cancellation
              </Button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
