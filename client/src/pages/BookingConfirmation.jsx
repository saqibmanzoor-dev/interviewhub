import React, { useEffect, useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { Calendar, CheckCircle2, Clock, Video } from 'lucide-react';
import api from '../services/api';
import { Badge, Button, Card } from '../components/ui';

export default function BookingConfirmation() {
  const { code } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const manageToken = searchParams.get('token') || location.state?.manageToken || '';

  const [booking, setBooking] = useState(location.state?.interview || null);
  const [loading, setLoading] = useState(!location.state?.interview);
  const [error, setError] = useState('');

  useEffect(() => {
    if (booking) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get(`/bookings/${encodeURIComponent(code)}`, {
          params: manageToken ? { token: manageToken } : {}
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
  }, [code, manageToken, booking]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center">
        <div className="h-6 w-6 rounded-full border-2 border-zinc-800 border-t-zinc-200 animate-spin" />
      </div>
    );
  }

  if (error || !booking) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4">
        <Card className="max-w-md w-full text-center space-y-3">
          <h1 className="text-base font-semibold text-zinc-100">Booking not found</h1>
          <p className="text-xs text-zinc-400">{error || 'This booking code is invalid or no longer exists.'}</p>
          <Link to="/" className="inline-block text-xs text-zinc-300 hover:underline">
            Return home
          </Link>
        </Card>
      </div>
    );
  }

  const tokenQuery = manageToken ? `?token=${encodeURIComponent(manageToken)}` : '';

  return (
    <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4 py-12">
      <Card className="max-w-md w-full space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-50">You&apos;re scheduled</h1>
            <p className="text-xs text-zinc-400">Confirmation details have been sent to your email.</p>
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-zinc-100">{booking.title}</span>
            <Badge variant={booking.status === 'cancelled' ? 'rose' : 'emerald'}>{booking.status}</Badge>
          </div>
          <div className="flex items-center gap-2 text-zinc-400">
            <Calendar className="h-3.5 w-3.5 text-zinc-500" />
            <span>{new Date(booking.scheduledStart).toLocaleDateString()}</span>
          </div>
          <div className="flex items-center gap-2 text-zinc-400">
            <Clock className="h-3.5 w-3.5 text-zinc-500" />
            <span>
              {new Date(booking.scheduledStart).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <div className="flex items-center gap-2 text-zinc-400">
            <Video className="h-3.5 w-3.5 text-zinc-500" />
            <span className="font-mono text-zinc-200">{booking.meetingCode}</span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Link to={`/room/${booking.meetingCode}`}>
            <Button className="w-full">Enter Interview Room</Button>
          </Link>
          <div className="grid grid-cols-2 gap-2">
            <Link to={`/booking/${booking.meetingCode}/reschedule${tokenQuery}`}>
              <Button variant="secondary" size="sm" className="w-full">Reschedule</Button>
            </Link>
            <Link to={`/booking/${booking.meetingCode}/cancel${tokenQuery}`}>
              <Button variant="danger" size="sm" className="w-full">Cancel</Button>
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
