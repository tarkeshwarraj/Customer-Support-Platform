import { redirect } from 'next/navigation';
import { SignUpForm } from '@/components/signup-form';
import { getCurrentProfile, homeForRole } from '@/lib/auth';

// Session check is request-time only.
export const instant = false;

export default async function SignUpPage() {
  const profile = await getCurrentProfile();
  if (profile && !profile.blocked_at) redirect(homeForRole(profile.role));

  return <SignUpForm />;
}
