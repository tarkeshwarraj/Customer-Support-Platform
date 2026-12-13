'use client';

import type { ProfileRow } from '@cs/shared';
import { useRef, useState, type ChangeEvent } from 'react';
import { signOut } from '@/app/login/actions';
import { Avatar } from '@/components/avatar';
import { useProfile } from '@/components/profile-provider';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export default function ProfilePage() {
  const { profile, setProfile } = useProfile();

  const [fullName, setFullName] = useState(profile.full_name ?? '');
  const [username, setUsername] = useState(profile.username ?? '');
  const [bio, setBio] = useState(profile.bio ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');

  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileNotice, setProfileNotice] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const saveAvatarUrl = async (avatarUrl: string | null) => {
    const supabase = getSupabaseBrowserClient();
    const { data, error } = await supabase
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', profile.id)
      .select('*')
      .single();

    if (error) {
      setProfileError(error.message);
      return;
    }
    if (data) setProfile(data as ProfileRow);
  };

  const onAvatarSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setProfileError(null);
    setProfileNotice(null);

    if (!file.type.startsWith('image/')) {
      setProfileError('Choose an image file (JPG, PNG, …).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setProfileError('The image must be smaller than 8 MB.');
      return;
    }

    const extension =
      (file.name.split('.').pop() ?? 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const path = `${profile.id}/avatar-${Date.now()}.${extension}`;

    setUploadingAvatar(true);
    try {
      const supabase = getSupabaseBrowserClient();
      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });

      if (uploadError) {
        setProfileError(uploadError.message);
        return;
      }

      const { data } = supabase.storage.from('avatars').getPublicUrl(path);
      await saveAvatarUrl(data.publicUrl);
      setProfileNotice('Profile photo updated.');
    } catch {
      setProfileError('Could not upload the photo. Try again.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const removeAvatar = async () => {
    setProfileNotice(null);
    setProfileError(null);
    await saveAvatarUrl(null);
    setProfileNotice('Profile photo removed.');
  };

  const saveProfile = async () => {
    setProfileError(null);
    setProfileNotice(null);

    const name = fullName.trim();
    const handle = username.trim().toLowerCase();
    const about = bio.trim();
    const phoneNumber = phone.trim();

    if (!name) {
      setProfileError('Your name cannot be empty.');
      return;
    }
    if (handle && !USERNAME_PATTERN.test(handle)) {
      setProfileError('Username must be 3-20 characters: a-z, 0-9 or _.');
      return;
    }
    if (about.length > 200) {
      setProfileError('Bio must be 200 characters or fewer.');
      return;
    }

    setSavingProfile(true);
    try {
      const supabase = getSupabaseBrowserClient();

      if (handle && handle !== (profile.username ?? '')) {
        const { data: available, error: checkError } = await supabase.rpc('is_username_available', {
          p_username: handle,
        });
        if (checkError) {
          setProfileError(checkError.message);
          return;
        }
        if (!available) {
          setProfileError('That username is already taken.');
          return;
        }
      }

      const { data, error } = await supabase
        .from('profiles')
        .update({
          full_name: name,
          username: handle || null,
          bio: about || null,
          phone: phoneNumber || null,
        })
        .eq('id', profile.id)
        .select('*')
        .single();

      if (error) {
        setProfileError(error.code === '23505' ? 'That username is already taken.' : error.message);
        return;
      }

      if (data) setProfile(data as ProfileRow);
      setProfileNotice('Profile saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setPasswordError(null);
    setPasswordNotice(null);

    if (!profile.email) {
      setPasswordError('Your account has no email address.');
      return;
    }
    if (currentPassword.length === 0) {
      setPasswordError('Enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const supabase = getSupabaseBrowserClient();

      // Re-authenticate so a borrowed unlocked browser cannot change the password.
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: profile.email,
        password: currentPassword,
      });
      if (verifyError) {
        setPasswordError('Current password is incorrect.');
        return;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setPasswordError(error.message);
        return;
      }

      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordNotice('Password updated.');
    } finally {
      setSavingPassword(false);
    }
  };

  const displayName = profile.full_name ?? profile.username ?? 'You';

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:p-6">
      <h1 className="text-2xl font-bold text-gray-900">Profile</h1>

      <section className="flex items-center gap-4 rounded-2xl border border-gray-200 bg-white p-4">
        <Avatar url={profile.avatar_url} name={displayName} size={84} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-bold text-gray-900">{displayName}</p>
          <p className="text-sm text-gray-500">
            {profile.username ? `@${profile.username}` : 'No username yet'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingAvatar}
              className="text-sm font-bold text-blue-600 hover:underline disabled:opacity-50"
            >
              {uploadingAvatar ? 'Uploading…' : 'Change photo'}
            </button>
            {profile.avatar_url ? (
              <button
                type="button"
                onClick={() => void removeAvatar()}
                disabled={uploadingAvatar}
                className="text-sm font-bold text-red-600 hover:underline disabled:opacity-50"
              >
                Remove
              </button>
            ) : null}
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => void onAvatarSelected(event)}
          />
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4">
        <h2 className="font-bold text-gray-900">About you</h2>

        <label className="block text-sm font-semibold text-gray-700">
          Full name
          <input
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="Your name"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </label>

        <label className="block text-sm font-semibold text-gray-700">
          Username
          <div className="mt-1 flex items-center rounded-lg border border-gray-300 px-3 focus-within:border-blue-500">
            <span className="text-sm text-gray-500">@</span>
            <input
              value={username}
              onChange={(event) =>
                setUsername(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))
              }
              placeholder="your_handle"
              autoCapitalize="none"
              autoCorrect="off"
              maxLength={20}
              className="w-full bg-transparent px-1 py-2 text-sm focus:outline-none"
            />
          </div>
          <span className="mt-1 block text-xs font-normal text-gray-500">
            Other clients can find you with @{username || 'username'}. 3-20 characters.
          </span>
        </label>

        <label className="block text-sm font-semibold text-gray-700">
          Bio
          <textarea
            value={bio}
            onChange={(event) => setBio(event.target.value)}
            placeholder="A short line about you"
            maxLength={200}
            rows={2}
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </label>

        <label className="block text-sm font-semibold text-gray-700">
          Phone (optional)
          <input
            value={phone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+91 90000 00000"
            inputMode="tel"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
          <span className="mt-1 block text-xs font-normal text-gray-500">
            Only used to help other clients find you. Never shown publicly.
          </span>
        </label>

        {profileError ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {profileError}
          </p>
        ) : null}
        {profileNotice ? (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {profileNotice}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void saveProfile()}
          disabled={savingProfile || !fullName.trim()}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {savingProfile ? 'Saving…' : 'Save profile'}
        </button>
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4">
        <h2 className="font-bold text-gray-900">Change password</h2>

        <label className="block text-sm font-semibold text-gray-700">
          Current password
          <input
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </label>

        <label className="block text-sm font-semibold text-gray-700">
          New password
          <input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="At least 6 characters"
            autoComplete="new-password"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </label>

        <label className="block text-sm font-semibold text-gray-700">
          Confirm new password
          <input
            type="password"
            value={confirmPassword}
            onChange={(event) => setConfirmPassword(event.target.value)}
            placeholder="Repeat the new password"
            autoComplete="new-password"
            className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
          />
        </label>

        {passwordError ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {passwordError}
          </p>
        ) : null}
        {passwordNotice ? (
          <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700">
            {passwordNotice}
          </p>
        ) : null}

        <button
          type="button"
          onClick={() => void changePassword()}
          disabled={savingPassword || !currentPassword || newPassword.length < 6}
          className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {savingPassword ? 'Updating…' : 'Update password'}
        </button>
      </section>

      <section className="space-y-2 rounded-2xl border border-gray-200 bg-white p-4">
        <h2 className="font-bold text-gray-900">Account</h2>
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="text-gray-500">Email</span>
          <span className="truncate font-semibold text-gray-900">{profile.email ?? '—'}</span>
        </div>
        <div className="flex items-center justify-between gap-4 text-sm">
          <span className="text-gray-500">Status</span>
          <span className="font-semibold text-gray-900">
            {profile.blocked_at ? 'Blocked' : 'Active'}
          </span>
        </div>
        <form action={signOut} className="pt-2">
          <button
            type="submit"
            className="w-full rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm font-semibold text-red-600 hover:bg-red-100"
          >
            Sign out
          </button>
        </form>
      </section>
    </div>
  );
}
