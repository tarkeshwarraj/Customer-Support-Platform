export const ROLES = ['admin', 'manager', 'staff', 'client'] as const;
export type Role = (typeof ROLES)[number];

/** Roles that belong to the support side of the product. */
export const isStaffLike = (role: Role): boolean => role !== 'client';

/**
 * Mirrors (but never replaces) the Postgres RLS rules.
 * The database is the source of truth; this is for UI decisions.
 */
export const permissions = {
  /** Only admin/manager may block or deactivate clients. Staff never can. */
  canBlockClients: (role: Role) => role === 'admin' || role === 'manager',
  /** Admin/manager/staff can broadcast; scope depends on role. */
  canBroadcast: (role: Role) => role !== 'client',
  /** Invite staff/managers/create accounts. */
  canInviteUsers: (role: Role) => role === 'admin' || role === 'manager',
  /** Reassign clients, manage team members. */
  canManageTeam: (role: Role) => role === 'admin' || role === 'manager',
  /** SMTP, system settings, roles, audit log. */
  canConfigureSystem: (role: Role) => role === 'admin',
  /** Claim a conversation from the team inbox. */
  canClaimConversations: (role: Role) => role !== 'client',
  /** See every team's data. */
  canViewAllTeams: (role: Role) => role === 'admin',
} as const;
