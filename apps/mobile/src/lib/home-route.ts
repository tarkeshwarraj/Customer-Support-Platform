import type { Role } from '@cs/shared';

/** Landing route after login, by role. */
export function homeRouteForRole(role: Role): '/chat' | '/inbox' {
  return role === 'client' ? '/chat' : '/inbox';
}
