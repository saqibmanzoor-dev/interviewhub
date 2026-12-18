import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import api from '../services/api';
import { useAuthStore } from '../store/authStore';
import { Button, Card, Input, PageHeader, Select, Textarea } from '../components/ui';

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

export default function Settings() {
  const { user, setUser } = useAuthStore();
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    name: '',
    title: '',
    bio: '',
    timezone: 'UTC',
    bookingSlug: '',
    emailReminders: true,
    emailInvitations: true
  });

  useEffect(() => {
    if (!user) return;
    setForm({
      name: user.name || '',
      title: user.title || '',
      bio: user.bio || '',
      timezone: user.timezone || 'UTC',
      bookingSlug: user.bookingSlug || '',
      emailReminders: user.notificationPreferences?.emailReminders ?? true,
      emailInvitations: user.notificationPreferences?.emailInvitations ?? true
    });
  }, [user]);

  async function handleSubmit(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.patch('/users/me', {
        name: form.name.trim(),
        title: form.title.trim(),
        bio: form.bio.trim(),
        timezone: form.timezone,
        bookingSlug: form.bookingSlug.trim(),
        notificationPreferences: {
          emailReminders: form.emailReminders,
          emailInvitations: form.emailInvitations
        }
      });
      if (res.data?.data) {
        setUser(res.data.data);
      }
      toast.success('Profile settings saved');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader
        title="Settings"
        description="Update your profile, timezone, booking handle, and email preferences."
      />

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-zinc-100">Profile</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              id="set-name"
              label="Full name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
            <Input
              id="set-title"
              label="Role title"
              placeholder="Staff Engineer"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <Textarea
            id="set-bio"
            label="Short bio"
            rows={3}
            placeholder="Shown on your public booking page."
            value={form.bio}
            onChange={(e) => setForm({ ...form, bio: e.target.value })}
          />

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              id="set-tz"
              label="Timezone"
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>{tz}</option>
              ))}
            </Select>
            <Input
              id="set-slug"
              label="Public booking handle"
              placeholder="alex-rivera"
              hint={form.bookingSlug ? `/schedule/${form.bookingSlug}/<event-slug>` : undefined}
              value={form.bookingSlug}
              onChange={(e) => setForm({ ...form, bookingSlug: e.target.value })}
            />
          </div>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Email Notifications</h2>
          <label className="flex items-center justify-between gap-4 py-1.5 cursor-pointer">
            <div>
              <p className="text-sm text-zinc-200">Interview invitations</p>
              <p className="text-xs text-zinc-500">Receive calendar invites when sessions are booked.</p>
            </div>
            <input
              type="checkbox"
              checked={form.emailInvitations}
              onChange={(e) => setForm({ ...form, emailInvitations: e.target.checked })}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>
          <label className="flex items-center justify-between gap-4 border-t border-zinc-800/70 pt-3 cursor-pointer">
            <div>
              <p className="text-sm text-zinc-200">Session reminders</p>
              <p className="text-xs text-zinc-500">Receive 60-minute and 15-minute reminders before start.</p>
            </div>
            <input
              type="checkbox"
              checked={form.emailReminders}
              onChange={(e) => setForm({ ...form, emailReminders: e.target.checked })}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" loading={saving}>Save Changes</Button>
        </div>
      </form>
    </div>
  );
}
