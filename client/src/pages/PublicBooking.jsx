import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock, Globe, Video } from 'lucide-react';
import { toast } from 'sonner';
import api from '../services/api';
import { Button, Card, Input, Textarea } from '../components/ui';

function toLocalYmd(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export default function PublicBooking() {
  const { slug, username } = useParams();
  const navigate = useNavigate();

  const [eventType, setEventType] = useState(null);
  const [loadingPage, setLoadingPage] = useState(true);
  const [notFoundError, setNotFoundError] = useState('');

  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate());
  });

  const [slots, setSlots] = useState([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState(null);
  const [viewerTz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

  const [candidateName, setCandidateName] = useState('');
  const [candidateEmail, setCandidateEmail] = useState('');
  const [attendeeNotes, setAttendeeNotes] = useState('');
  const [booking, setBooking] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadEvent() {
      setLoadingPage(true);
      setNotFoundError('');
      try {
        const endpoint = username
          ? `/event-types/public/${encodeURIComponent(username)}/${encodeURIComponent(slug)}`
          : `/event-types/public/${encodeURIComponent(slug)}`;
        const res = await api.get(endpoint);
        if (active) setEventType(res.data?.data || null);
      } catch (err) {
        if (active) setNotFoundError(err.response?.data?.message || 'Booking page not found.');
      } finally {
        if (active) setLoadingPage(false);
      }
    }
    loadEvent();
    return () => { active = false; };
  }, [slug, username]);

  useEffect(() => {
    if (!eventType?._id || !selectedDate) return;
    let active = true;
    async function loadSlots() {
      setLoadingSlots(true);
      setSelectedSlot(null);
      try {
        const dateStr = toLocalYmd(selectedDate);
        const res = await api.get('/availability/slots', {
          params: { eventTypeId: eventType._id, date: dateStr, timezone: viewerTz }
        });
        if (active) setSlots(res.data?.data?.slots || []);
      } catch {
        if (active) setSlots([]);
      } finally {
        if (active) setLoadingSlots(false);
      }
    }
    loadSlots();
    return () => { active = false; };
  }, [eventType?._id, selectedDate, viewerTz]);

  async function handleConfirmBooking(e) {
    e.preventDefault();
    if (!selectedSlot || !candidateName.trim() || !candidateEmail.trim()) return;
    setBooking(true);
    try {
      const res = await api.post('/bookings/public', {
        eventTypeId: eventType._id,
        slotStart: selectedSlot.start,
        candidateName: candidateName.trim(),
        candidateEmail: candidateEmail.trim(),
        attendeeNotes: attendeeNotes.trim()
      });
      const { meetingCode, manageToken } = res.data?.data || {};
      toast.success('Interview booked!');
      navigate(
        `/booking/${encodeURIComponent(meetingCode)}/confirmation${manageToken ? `?token=${encodeURIComponent(manageToken)}` : ''}`,
        { state: res.data?.data }
      );
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not complete booking.');
    } finally {
      setBooking(false);
    }
  }

  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  if (loadingPage) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center">
        <div className="h-6 w-6 rounded-full border-2 border-zinc-800 border-t-zinc-200 animate-spin" />
      </div>
    );
  }

  if (notFoundError || !eventType) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center px-4">
        <Card className="max-w-md w-full text-center">
          <h1 className="text-base font-semibold text-zinc-100">Booking page unavailable</h1>
          <p className="mt-1 text-xs text-zinc-400">{notFoundError || 'This link may be inactive.'}</p>
          <Link to="/" className="mt-4 inline-block text-xs text-zinc-300 hover:underline">
            Return home
          </Link>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#09090b] text-zinc-100 py-12 px-4">
      <div className="mx-auto max-w-4xl">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-zinc-100">
            <span className="flex h-5 w-5 items-center justify-center rounded bg-zinc-50 text-[10px] font-bold text-zinc-950">
              IH
            </span>
            InterviewHub
          </Link>
          <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
            <Globe className="h-3.5 w-3.5" />
            {viewerTz}
          </span>
        </div>

        <Card padding="p-0" className="grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left Meta Panel */}
          <div className="border-b md:border-b-0 md:border-r border-zinc-800 p-6 md:col-span-4 space-y-4">
            <div>
              <p className="text-xs font-medium text-zinc-400">{eventType.userId?.name || 'Interviewer'}</p>
              <h1 className="mt-1 text-xl font-semibold text-zinc-50">{eventType.title}</h1>
              {eventType.description && (
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">{eventType.description}</p>
              )}
            </div>
            <div className="space-y-2 border-t border-zinc-800 pt-4 text-xs text-zinc-400">
              <div className="flex items-center gap-2">
                <Clock className="h-3.5 w-3.5 text-zinc-500" />
                <span>{eventType.duration} minutes</span>
              </div>
              <div className="flex items-center gap-2">
                <Video className="h-3.5 w-3.5 text-zinc-500" />
                <span>InterviewHub Video + Live IDE</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar className="h-3.5 w-3.5 text-zinc-500" />
                <span>Host TZ: {eventType.userId?.timezone || 'UTC'}</span>
              </div>
            </div>
          </div>

          {/* Right Picker / Form */}
          <div className="p-6 md:col-span-8">
            {selectedSlot ? (
              <form onSubmit={handleConfirmBooking} className="space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
                  <div>
                    <p className="text-xs text-zinc-400">Selected time</p>
                    <p className="text-sm font-medium text-zinc-100">
                      {new Date(selectedSlot.start).toLocaleString([], {
                        weekday: 'short',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                      })}
                    </p>
                  </div>
                  <Button variant="ghost" size="xs" onClick={() => setSelectedSlot(null)}>
                    Change time
                  </Button>
                </div>

                <Input
                  label="Your name"
                  placeholder="Alex Chen"
                  value={candidateName}
                  onChange={(e) => setCandidateName(e.target.value)}
                  required
                />
                <Input
                  label="Your email"
                  type="email"
                  placeholder="alex@example.com"
                  value={candidateEmail}
                  onChange={(e) => setCandidateEmail(e.target.value)}
                  required
                />
                <Textarea
                  label="Notes for interviewer (optional)"
                  rows={2}
                  value={attendeeNotes}
                  onChange={(e) => setAttendeeNotes(e.target.value)}
                />
                <Button type="submit" loading={booking} className="w-full">
                  Confirm Booking
                </Button>
              </form>
            ) : (
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
                {/* Calendar */}
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-sm font-medium text-zinc-200">
                      {viewMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => setViewMonth(new Date(year, month - 1, 1))}
                        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMonth(new Date(year, month + 1, 1))}
                        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-zinc-500 mb-1">
                    {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => (
                      <span key={d} className="py-1">{d}</span>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {Array.from({ length: firstDayOfWeek }).map((_, i) => (
                      <span key={`empty-${i}`} />
                    ))}
                    {Array.from({ length: daysInMonth }, (_, i) => {
                      const d = new Date(year, month, i + 1);
                      const isPast = d < todayStart;
                      const isSelected = toLocalYmd(d) === toLocalYmd(selectedDate);
                      return (
                        <button
                          key={i}
                          type="button"
                          disabled={isPast}
                          onClick={() => setSelectedDate(d)}
                          className={`h-8 rounded-md text-xs font-medium tabular-nums transition-colors ${
                            isSelected
                              ? 'bg-zinc-50 text-zinc-950'
                              : isPast
                                ? 'text-zinc-700 cursor-not-allowed'
                                : 'text-zinc-300 hover:bg-zinc-900'
                          }`}
                        >
                          {i + 1}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Available Slots */}
                <div className="border-t sm:border-t-0 sm:border-l border-zinc-800 pt-4 sm:pt-0 sm:pl-5">
                  <p className="text-xs font-medium text-zinc-300 mb-3">
                    {selectedDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}
                  </p>
                  {loadingSlots ? (
                    <div className="space-y-2">
                      <div className="h-9 rounded-lg bg-zinc-900 animate-pulse" />
                      <div className="h-9 rounded-lg bg-zinc-900 animate-pulse" />
                    </div>
                  ) : slots.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-6 text-center">
                      No available slots on this date.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                      {slots.map((slot) => (
                        <button
                          key={slot.start}
                          type="button"
                          onClick={() => setSelectedSlot(slot)}
                          className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs font-mono text-zinc-200 hover:border-zinc-500 hover:bg-zinc-900 transition-colors"
                        >
                          {new Date(slot.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
