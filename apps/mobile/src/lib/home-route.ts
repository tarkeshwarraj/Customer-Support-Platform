import type { Role } from '@cs/shared';

/** Landing route after login, by role. */
export function homeRouteForRole(role: Role): '/chats' | '/inbox' {
  return role === 'client' ? '/chats' : '/inbox';
}
