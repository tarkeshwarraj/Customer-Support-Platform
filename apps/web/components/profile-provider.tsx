'use client';

import type { ProfileRow } from '@cs/shared';
import { createContext, useContext, useState, type ReactNode } from 'react';

type ProfileContextValue = {
  profile: ProfileRow;
  setProfile: (profile: ProfileRow) => void;
};

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({
  profile: initial,
  children,
}: {
  profile: ProfileRow;
  children: ReactNode;
}) {
  const [profile, setProfile] = useState(initial);

  return (
    <ProfileContext.Provider value={{ profile, setProfile }}>
      {children}
    </ProfileContext.Provider>
  );
}

export function useProfile(): ProfileContextValue {
  const context = useContext(ProfileContext);
  if (!context) throw new Error('useProfile must be used inside ProfileProvider');
  return context;
}
