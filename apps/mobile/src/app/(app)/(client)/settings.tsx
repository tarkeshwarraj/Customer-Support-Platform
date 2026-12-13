import * as ImagePicker from 'expo-image-picker';
import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Avatar } from '@/components/avatar';
import { colors, ErrorText, PrimaryButton } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/auth-provider';

const USERNAME_PATTERN = /^[a-z0-9_]{3,20}$/;

export default function ClientProfileScreen() {
  const { session, profile, refreshProfile, signOut } = useAuth();

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [bio, setBio] = useState('');
  const [phone, setPhone] = useState('');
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

  // Fill the form once per account; avatar refreshes must not wipe unsaved edits.
  const filledForUser = useRef<string | null>(null);
  useEffect(() => {
    if (!profile || filledForUser.current === profile.id) return;
    filledForUser.current = profile.id;
    setFullName(profile.full_name ?? '');
    setUsername(profile.username ?? '');
    setBio(profile.bio ?? '');
    setPhone(profile.phone ?? '');
  }, [profile]);

  const saveAvatarUrl = async (avatarUrl: string | null) => {
    if (!profile) return;
    const { error } = await supabase
      .from('profiles')
      .update({ avatar_url: avatarUrl })
      .eq('id', profile.id);
    if (error) setProfileError(error.message);
    else await refreshProfile();
  };

  const pickAvatar = async () => {
    if (!session || !profile) return;
    setProfileError(null);
    setProfileNotice(null);

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      setProfileError('Photo library permission is required to change your picture.');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.6,
    });
    if (result.canceled || !result.assets[0]) return;

    const asset = result.assets[0];
    const contentType = asset.mimeType ?? 'image/jpeg';
    const extension = (contentType.split('/')[1] ?? 'jpg').replace('jpeg', 'jpg');
    const path = `${session.user.id}/avatar-${Date.now()}.${extension}`;

    setUploadingAvatar(true);
    try {
      const response = await fetch(asset.uri);
      const arrayBuffer = await response.arrayBuffer();

      const { error: uploadError } = await supabase.storage
        .from('avatars')
        .upload(path, arrayBuffer, { contentType, upsert: false });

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

  const removeAvatar = () => {
    Alert.alert('Remove photo?', 'Your profile will show your initial instead.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setProfileNotice(null);
          await saveAvatarUrl(null);
          setProfileNotice('Profile photo removed.');
        },
      },
    ]);
  };

  const saveProfile = async () => {
    if (!profile) return;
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

      const { error } = await supabase
        .from('profiles')
        .update({
          full_name: name,
          username: handle || null,
          bio: about || null,
          phone: phoneNumber || null,
        })
        .eq('id', profile.id);

      if (error) {
        setProfileError(
          error.code === '23505' ? 'That username is already taken.' : error.message,
        );
        return;
      }

      await refreshProfile();
      setProfileNotice('Profile saved.');
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setPasswordError(null);
    setPasswordNotice(null);

    if (!profile?.email) {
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
      // Re-authenticate so a borrowed unlocked phone cannot change the password.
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

  const confirmSignOut = () => {
    Alert.alert('Sign out?', 'You can sign back in any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  const displayName = profile?.full_name ?? profile?.username ?? 'You';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Profile</Text>

        <View style={styles.avatarCard}>
          <Pressable onPress={pickAvatar} disabled={uploadingAvatar}>
            <Avatar url={profile?.avatar_url} name={displayName} size={84} />
          </Pressable>
          <View style={styles.avatarInfo}>
            <Text style={styles.avatarName}>{displayName}</Text>
            <Text style={styles.avatarMeta}>
              {profile?.username ? `@${profile.username}` : 'No username yet'}
            </Text>
            <View style={styles.avatarActions}>
              <Pressable onPress={pickAvatar} disabled={uploadingAvatar}>
                <Text style={styles.link}>{uploadingAvatar ? 'Uploading...' : 'Change photo'}</Text>
              </Pressable>
              {profile?.avatar_url ? (
                <Pressable onPress={removeAvatar} disabled={uploadingAvatar}>
                  <Text style={styles.linkDanger}>Remove</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>About you</Text>

          <FieldLabel label="Full name" />
          <TextInput
            style={styles.input}
            value={fullName}
            onChangeText={setFullName}
            placeholder="Your name"
            placeholderTextColor={colors.muted}
          />

          <FieldLabel label="Username" />
          <View style={styles.usernameWrap}>
            <Text style={styles.usernamePrefix}>@</Text>
            <TextInput
              style={styles.usernameInput}
              value={username}
              onChangeText={(value) => setUsername(value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
              placeholder="your_handle"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
            />
          </View>
          <Text style={styles.help}>
            Other clients can find you with @{username || 'username'}. 3-20 characters.
          </Text>

          <FieldLabel label="Bio" />
          <TextInput
            style={[styles.input, styles.multiline]}
            value={bio}
            onChangeText={setBio}
            placeholder="A short line about you"
            placeholderTextColor={colors.muted}
            multiline
            maxLength={200}
          />

          <FieldLabel label="Phone (optional)" />
          <TextInput
            style={styles.input}
            value={phone}
            onChangeText={setPhone}
            placeholder="+91 90000 00000"
            placeholderTextColor={colors.muted}
            keyboardType="phone-pad"
          />
          <Text style={styles.help}>Only used to help other clients find you. Never shown publicly.</Text>

          <ErrorText>{profileError}</ErrorText>
          {profileNotice ? <Text style={styles.notice}>{profileNotice}</Text> : null}

          <PrimaryButton
            title="Save profile"
            onPress={saveProfile}
            loading={savingProfile}
            disabled={!fullName.trim()}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Change password</Text>

          <FieldLabel label="Current password" />
          <TextInput
            style={styles.input}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            placeholder="••••••••"
            placeholderTextColor={colors.muted}
          />

          <FieldLabel label="New password" />
          <TextInput
            style={styles.input}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="At least 6 characters"
            placeholderTextColor={colors.muted}
          />

          <FieldLabel label="Confirm new password" />
          <TextInput
            style={styles.input}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            placeholder="Repeat the new password"
            placeholderTextColor={colors.muted}
          />

          <ErrorText>{passwordError}</ErrorText>
          {passwordNotice ? <Text style={styles.notice}>{passwordNotice}</Text> : null}

          <PrimaryButton
            title="Update password"
            onPress={changePassword}
            loading={savingPassword}
            disabled={!currentPassword || newPassword.length < 6}
          />
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Account</Text>
          <Row label="Email" value={profile?.email ?? '—'} />
          <Row label="Status" value={profile?.blocked_at ? 'Blocked' : 'Active'} />
          <Pressable onPress={confirmSignOut} style={styles.signOut}>
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>

        <Text style={styles.footer}>
          Signed in as {profile?.email ?? session?.user.email ?? '—'}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function FieldLabel({ label }: { label: string }) {
  return <Text style={styles.label}>{label}</Text>;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    padding: 16,
    gap: 14,
    paddingBottom: 48,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.text,
  },
  avatarCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  avatarInfo: {
    flex: 1,
    gap: 2,
  },
  avatarName: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.text,
  },
  avatarMeta: {
    fontSize: 13,
    color: colors.muted,
  },
  avatarActions: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 8,
  },
  link: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  linkDanger: {
    color: colors.danger,
    fontSize: 14,
    fontWeight: '700',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.text,
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
    marginTop: 8,
    marginBottom: 5,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  multiline: {
    minHeight: 72,
    textAlignVertical: 'top',
  },
  usernameWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  usernamePrefix: {
    color: colors.muted,
    fontSize: 15,
    marginRight: 2,
  },
  usernameInput: {
    flex: 1,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  help: {
    fontSize: 12,
    color: colors.muted,
    marginTop: 5,
  },
  notice: {
    color: colors.success,
    fontSize: 13,
    marginBottom: 8,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    gap: 12,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.muted,
  },
  infoValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  signOut: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#FECACA',
    backgroundColor: '#FEF2F2',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  signOutText: {
    color: colors.danger,
    fontSize: 15,
    fontWeight: '700',
  },
  footer: {
    textAlign: 'center',
    fontSize: 12,
    color: colors.muted,
  },
});
