import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, Clock, Copy, ExternalLink, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  Textarea
} from '../components/ui';

const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Europe/London',
  'Europe/Berlin',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney'
];

const EMPTY_EVENT_FORM = {
  title: '',
  slug: '',
  description: '',
  duration: 45,
  bufferBefore: 10,
  bufferAfter: 10,
  minimumNoticeHours: 4,
  slotIntervalMinutes: 30,
  dailyLimit: 6,
  challengeId: ''
};

export default function Scheduling() {
  const { user } = useAuthStore();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'event-types';

  const [loading, setLoading] = useState(true);
  const [eventTypes, setEventTypes] = useState([]);
  const [challenges, setChallenges] = useState([]);
  const [availability, setAvailability] = useState(null);
  const [timeOffList, setTimeOffList] = useState([]);

  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [eventForm, setEventForm] = useState(EMPTY_EVENT_FORM);
  const [savingEvent, setSavingEvent] = useState(false);

  const [savingAvail, setSavingAvail] = useState(false);
  const [timeOffForm, setTimeOffForm] = useState({ title: '', startDate: '', endDate: '' });
  const [addingTimeOff, setAddingTimeOff] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [etRes, chRes, avRes, toRes] = await Promise.allSettled([
        api.get('/event-types'),
        api.get('/challenges'),
        api.get('/availability/me'),
        api.get('/availability/time-off')
      ]);
      if (etRes.status === 'fulfilled') setEventTypes(etRes.value.data?.data || []);
      if (chRes.status === 'fulfilled') setChallenges(chRes.value.data?.data || []);
      if (avRes.status === 'fulfilled') setAvailability(avRes.value.data?.data || null);
      if (toRes.status === 'fulfilled') setTimeOffList(toRes.value.data?.data || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  function getBookingUrl(et) {
    if (user?.bookingSlug) {
      return `${window.location.origin}/schedule/${user.bookingSlug}/${et.slug}`;
    }
    return `${window.location.origin}/book/${et.slug}`;
  }

  function openCreateEvent() {
    setEditingId(null);
    setEventForm(EMPTY_EVENT_FORM);
    setEventModalOpen(true);
  }

  function openEditEvent(et) {
    setEditingId(et._id);
    setEventForm({
      title: et.title || '',
      slug: et.slug || '',
      description: et.description || '',
      duration: et.duration ?? 45,
      bufferBefore: et.bufferBefore ?? 10,
      bufferAfter: et.bufferAfter ?? 10,
      minimumNoticeHours: et.minimumNoticeHours ?? 4,
      slotIntervalMinutes: et.slotIntervalMinutes ?? 30,
      dailyLimit: et.dailyLimit ?? 6,
      challengeId: et.challengeId?._id || et.challengeId || ''
    });
    setEventModalOpen(true);
  }

  async function handleSaveEvent(e) {
    e.preventDefault();
    setSavingEvent(true);
    try {
      const payload = {
        ...eventForm,
        duration: Number(eventForm.duration),
        bufferBefore: Number(eventForm.bufferBefore),
        bufferAfter: Number(eventForm.bufferAfter),
        minimumNoticeHours: Number(eventForm.minimumNoticeHours),
        slotIntervalMinutes: Number(eventForm.slotIntervalMinutes),
        dailyLimit: Number(eventForm.dailyLimit),
        challengeId: eventForm.challengeId || null
      };

      if (editingId) {
        const res = await api.put(`/event-types/${editingId}`, payload);
        setEventTypes((prev) => prev.map((et) => (et._id === editingId ? res.data.data : et)));
        toast.success('Event type updated');
      } else {
        const res = await api.post('/event-types', payload);
        setEventTypes((prev) => [res.data.data, ...prev]);
        toast.success('Event type created');
      }
      setEventModalOpen(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save event type.');
    } finally {
      setSavingEvent(false);
    }
  }

  async function handleDeleteEvent(id) {
    try {
      await api.delete(`/event-types/${id}`);
      setEventTypes((prev) => prev.filter((et) => et._id !== id));
      toast.success('Event type deleted');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not delete event type.');
    }
  }

  function toggleDay(day) {
    setAvailability((prev) => {
      if (!prev) return prev;
      const cur = prev.weeklySchedule?.[day] || { enabled: false, intervals: [] };
      const nextEnabled = !cur.enabled;
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [day]: {
            enabled: nextEnabled,
            intervals: nextEnabled && (!cur.intervals || cur.intervals.length === 0)
              ? [{ start: '09:00', end: '17:00' }]
              : cur.intervals
          }
        }
      };
    });
  }

  function updateInterval(day, field, value) {
    setAvailability((prev) => {
      if (!prev) return prev;
      const cur = prev.weeklySchedule?.[day] || { enabled: true, intervals: [{ start: '09:00', end: '17:00' }] };
      const first = cur.intervals?.[0] || { start: '09:00', end: '17:00' };
      return {
        ...prev,
        weeklySchedule: {
          ...prev.weeklySchedule,
          [day]: {
            ...cur,
            intervals: [{ ...first, [field]: value }]
          }
        }
      };
    });
  }

  async function handleSaveAvailability() {
    if (!availability) return;
    setSavingAvail(true);
    try {
      const res = await api.put('/availability/me', {
        timezone: availability.timezone,
        weeklySchedule: availability.weeklySchedule
      });
      setAvailability(res.data.data);
      toast.success('Availability saved');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save availability.');
    } finally {
      setSavingAvail(false);
    }
  }

  async function handleAddTimeOff(e) {
    e.preventDefault();
    if (!timeOffForm.startDate || !timeOffForm.endDate) return;
    setAddingTimeOff(true);
    try {
      const res = await api.post('/availability/time-off', timeOffForm);
      setTimeOffList((prev) => [...prev, res.data.data]);
      setTimeOffForm({ title: '', startDate: '', endDate: '' });
      toast.success('Time off added');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to add time off.');
    } finally {
      setAddingTimeOff(false);
    }
  }

  async function handleDeleteTimeOff(id) {
    try {
      await api.delete(`/availability/time-off/${id}`);
      setTimeOffList((prev) => prev.filter((item) => item._id !== id));
      toast.success('Time off removed');
    } catch {
      toast.error('Failed to remove time off.');
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Scheduling"
        description="Configure your public booking links, weekly hours, and time off."
        actions={
          activeTab === 'event-types' ? (
            <Button onClick={openCreateEvent}>
              <Plus className="h-4 w-4" />
              New Event Type
            </Button>
          ) : activeTab === 'availability' ? (
            <Button onClick={handleSaveAvailability} loading={savingAvail}>
              Save Hours
            </Button>
          ) : null
        }
      />

      <Tabs
        active={activeTab}
        onChange={(id) => setSearchParams({ tab: id }, { replace: true })}
        tabs={[
          { id: 'event-types', label: `Event Types (${eventTypes.length})` },
          { id: 'availability', label: 'Weekly Hours' },
          { id: 'time-off', label: `Time Off (${timeOffList.length})` }
        ]}
      />

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
      ) : activeTab === 'event-types' ? (
        eventTypes.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No event types yet"
            description="Create a shareable booking type (e.g., 45-min Live Coding Screen)."
            action={<Button size="sm" onClick={openCreateEvent}>Create Event Type</Button>}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {eventTypes.map((et) => {
              const url = getBookingUrl(et);
              return (
                <Card key={et._id} className="flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-semibold text-zinc-100">{et.title}</h3>
                        <p className="mt-0.5 font-mono text-[11px] text-zinc-500">/{et.slug}</p>
                      </div>
                      <Badge variant={et.isActive !== false ? 'emerald' : 'neutral'}>
                        {et.duration} min
                      </Badge>
                    </div>
                    {et.description && (
                      <p className="mt-2 text-xs text-zinc-400 line-clamp-2">{et.description}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-zinc-500">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        Buffers: {et.bufferBefore ?? 0}m / {et.bufferAfter ?? 0}m
                      </span>
                      <span>· Limit: {et.dailyLimit ?? 0}/day</span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between border-t border-zinc-800/80 pt-3">
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="secondary"
                        size="xs"
                        onClick={() => {
                          navigator.clipboard.writeText(url);
                          toast.success('Booking URL copied');
                        }}
                      >
                        <Copy className="h-3 w-3" />
                        Copy link
                      </Button>
                      <a href={url} target="_blank" rel="noreferrer">
                        <Button variant="ghost" size="xs">
                          <ExternalLink className="h-3 w-3" />
                          Open
                        </Button>
                      </a>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="xs" onClick={() => openEditEvent(et)}>
                        <Pencil className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => handleDeleteEvent(et._id)}>
                        <Trash2 className="h-3 w-3 text-rose-400" />
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : activeTab === 'availability' ? (
        <Card className="space-y-5">
          <div className="max-w-xs">
            <Select
              id="avail-tz"
              label="Interviewer timezone (IANA)"
              value={availability?.timezone || 'UTC'}
              onChange={(e) => setAvailability((prev) => ({ ...prev, timezone: e.target.value }))}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </Select>
          </div>

          <div className="divide-y divide-zinc-800/70 border-t border-zinc-800/80">
            {DAYS.map((day) => {
              const cfg = availability?.weeklySchedule?.[day] || { enabled: false, intervals: [] };
              const interval = cfg.intervals?.[0] || { start: '09:00', end: '17:00' };
              return (
                <div key={day} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <label className="flex items-center gap-3 cursor-pointer select-none w-36">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg.enabled)}
                      onChange={() => toggleDay(day)}
                      className="rounded border-zinc-700 bg-zinc-950"
                    />
                    <span className="text-sm font-medium capitalize text-zinc-200">{day}</span>
                  </label>

                  {cfg.enabled ? (
                    <div className="flex items-center gap-2">
                      <input
                        type="time"
                        value={interval.start}
                        onChange={(e) => updateInterval(day, 'start', e.target.value)}
                        className="h-8 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 font-mono text-xs text-zinc-100"
                      />
                      <span className="text-xs text-zinc-500">to</span>
                      <input
                        type="time"
                        value={interval.end}
                        onChange={(e) => updateInterval(day, 'end', e.target.value)}
                        className="h-8 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 font-mono text-xs text-zinc-100"
                      />
                    </div>
                  ) : (
                    <span className="text-xs text-zinc-500">Unavailable</span>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Card>
            <h3 className="text-sm font-semibold text-zinc-100">Add Time Off</h3>
            <p className="mt-0.5 text-xs text-zinc-500">Block date ranges from public booking.</p>
            <form onSubmit={handleAddTimeOff} className="mt-4 space-y-3">
              <Input
                label="Label"
                placeholder="Vacation / Conference"
                value={timeOffForm.title}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, title: e.target.value })}
              />
              <Input
                label="Start date"
                type="date"
                value={timeOffForm.startDate}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, startDate: e.target.value })}
                required
              />
              <Input
                label="End date"
                type="date"
                value={timeOffForm.endDate}
                onChange={(e) => setTimeOffForm({ ...timeOffForm, endDate: e.target.value })}
                required
              />
              <Button type="submit" loading={addingTimeOff} className="w-full">
                Block Dates
              </Button>
            </form>
          </Card>

          <Card className="lg:col-span-2" padding="p-0">
            <div className="border-b border-zinc-800/80 px-5 py-4">
              <h3 className="text-sm font-semibold text-zinc-100">Blocked Dates</h3>
            </div>
            {timeOffList.length === 0 ? (
              <p className="p-6 text-center text-xs text-zinc-500">No time off scheduled.</p>
            ) : (
              <div className="divide-y divide-zinc-800/70">
                {timeOffList.map((to) => (
                  <div key={to._id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-zinc-200">{to.title}</p>
                      <p className="text-xs font-mono text-zinc-500">
                        {new Date(to.startDate).toLocaleDateString()} — {new Date(to.endDate).toLocaleDateString()}
                      </p>
                    </div>
                    <Button variant="ghost" size="xs" onClick={() => handleDeleteTimeOff(to._id)}>
                      <Trash2 className="h-3.5 w-3.5 text-rose-400" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Event Type Create/Edit Modal */}
      <Modal
        open={eventModalOpen}
        onClose={() => setEventModalOpen(false)}
        title={editingId ? 'Edit Event Type' : 'Create Event Type'}
      >
        <form onSubmit={handleSaveEvent} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Title"
              placeholder="Frontend Live Coding"
              value={eventForm.title}
              onChange={(e) => setEventForm({ ...eventForm, title: e.target.value })}
              required
            />
            <Input
              label="URL slug"
              placeholder="frontend-live-coding"
              value={eventForm.slug}
              onChange={(e) => setEventForm({ ...eventForm, slug: e.target.value })}
            />
          </div>
          <Textarea
            label="Description"
            rows={2}
            value={eventForm.description}
            onChange={(e) => setEventForm({ ...eventForm, description: e.target.value })}
          />
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Duration (min)"
              type="number"
              min={5}
              max={480}
              value={eventForm.duration}
              onChange={(e) => setEventForm({ ...eventForm, duration: e.target.value })}
            />
            <Input
              label="Buffer before"
              type="number"
              min={0}
              max={240}
              value={eventForm.bufferBefore}
              onChange={(e) => setEventForm({ ...eventForm, bufferBefore: e.target.value })}
            />
            <Input
              label="Buffer after"
              type="number"
              min={0}
              max={240}
              value={eventForm.bufferAfter}
              onChange={(e) => setEventForm({ ...eventForm, bufferAfter: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Notice (hrs)"
              type="number"
              min={0}
              value={eventForm.minimumNoticeHours}
              onChange={(e) => setEventForm({ ...eventForm, minimumNoticeHours: e.target.value })}
            />
            <Input
              label="Interval (min)"
              type="number"
              min={5}
              value={eventForm.slotIntervalMinutes}
              onChange={(e) => setEventForm({ ...eventForm, slotIntervalMinutes: e.target.value })}
            />
            <Input
              label="Daily limit"
              type="number"
              min={0}
              value={eventForm.dailyLimit}
              onChange={(e) => setEventForm({ ...eventForm, dailyLimit: e.target.value })}
            />
          </div>
          <Select
            label="Attached coding challenge"
            value={eventForm.challengeId}
            onChange={(e) => setEventForm({ ...eventForm, challengeId: e.target.value })}
          >
            <option value="">None (Freeform IDE)</option>
            {challenges.map((c) => (
              <option key={c._id} value={c._id}>
                {c.title} ({c.difficulty})
              </option>
            ))}
          </Select>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEventModalOpen(false)}>Cancel</Button>
            <Button type="submit" loading={savingEvent}>Save</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
