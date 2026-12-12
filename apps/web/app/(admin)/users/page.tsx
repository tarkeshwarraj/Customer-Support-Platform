import type { ProfileRow } from '@cs/shared';
import Link from 'next/link';
import {
  Card,
  ErrorBanner,
  PageHeader,
  RoleBadge,
  SuccessBanner,
  Td,
  Th,
} from '@/components/ui';
import { requireProfile } from '@/lib/auth';
import { createClient } from '@/lib/supabase/server';
import { changeRole, createStaffAccount, reassignClient, toggleBlock } from './actions';

export const instant = false;

type ManagerOption = { id: string; full_name: string | null; email: string | null };

function managerLabel(
  managerById: Map<string, ManagerOption>,
  managerId: string | null,
): string {
  if (!managerId) return '—';
  const manager = managerById.get(managerId);
  return manager?.full_name ?? manager?.email ?? '—';
}

const ROLE_FILTERS = ['all', 'client', 'staff', 'manager', 'admin'];
const ROLE_OPTIONS = ['client', 'staff', 'manager', 'admin'];

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ role?: string; error?: string; success?: string }>;
}) {
  const actor = await requireProfile();
  const { role: roleFilter = 'all', error, success } = await searchParams;
  const supabase = await createClient();

  let peopleQuery = supabase
    .from('profiles')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(200);

  if (roleFilter !== 'all' && ROLE_FILTERS.includes(roleFilter)) {
    peopleQuery = peopleQuery.eq('role', roleFilter);
  }

  const [{ data: people }, { data: managers }] = await Promise.all([
    peopleQuery,
    supabase
      .from('profiles')
      .select('id, full_name, email')
      .eq('role', 'manager')
      .order('full_name'),
  ]);

  const rows = (people ?? []) as ProfileRow[];
  const managerOptions = (managers ?? []) as ManagerOption[];
  const managerById = new Map(managerOptions.map((manager) => [manager.id, manager]));

  return (
    <div>
      <PageHeader
        title="Users & teams"
        subtitle="Create staff accounts, change roles, assign clients and block abusers."
      />

      <div className="mb-4 space-y-3">
        <ErrorBanner message={error} />
        <SuccessBanner message={success} />
      </div>

      <Card className="mb-6">
        <h2 className="text-lg font-semibold text-gray-900">Create a staff account</h2>
        <p className="mt-1 text-sm text-gray-500">
          The account is created pre-confirmed (no email needed). Share the password securely.
        </p>
        <form action={createStaffAccount} className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-5">
          <label className="text-sm font-medium text-gray-700">
            Full name
            <input
              name="full_name"
              required
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Email
            <input
              name="email"
              type="email"
              required
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="text-sm font-medium text-gray-700">
            Password
            <input
              name="password"
              type="text"
              minLength={6}
              required
              className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </label>
          {actor.role === 'admin' ? (
            <label className="text-sm font-medium text-gray-700">
              Role
              <select
                name="role"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="staff">Staff</option>
                <option value="manager">Manager</option>
              </select>
            </label>
          ) : null}
          {actor.role === 'admin' ? (
            <label className="text-sm font-medium text-gray-700">
              Manager (for staff)
              <select
                name="manager_id"
                className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="">—</option>
                {managerOptions.map((manager) => (
                  <option key={manager.id} value={manager.id}>
                    {manager.full_name ?? manager.email}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="flex items-end">
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
            >
              Create account
            </button>
          </div>
        </form>
      </Card>

      <div className="mb-4 flex flex-wrap gap-2">
        {ROLE_FILTERS.map((filter) => (
          <Link
            key={filter}
            href={`/users?role=${filter}`}
            className={`rounded-full px-3 py-1 text-sm font-medium capitalize ${
              roleFilter === filter
                ? 'bg-blue-600 text-white'
                : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
            }`}
          >
            {filter}
          </Link>
        ))}
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <Th>User</Th>
              <Th>Role</Th>
              <Th>Manager</Th>
              <Th>Status</Th>
              <Th>Created</Th>
              <Th>Actions</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {rows.map((person) => (
              <tr key={person.id} className="align-top">
                <Td>
                  <div className="font-medium text-gray-900">{person.full_name ?? '—'}</div>
                  <div className="text-xs text-gray-500">{person.email}</div>
                </Td>
                <Td>
                  <RoleBadge role={person.role} />
                </Td>
                <Td>{managerLabel(managerById, person.manager_id)}</Td>
                <Td>
                  {person.blocked_at ? (
                    <span className="text-xs font-semibold text-red-600">Blocked</span>
                  ) : (
                    <span className="text-xs text-green-700">Active</span>
                  )}
                </Td>
                <Td>
                  <span className="text-xs text-gray-500">
                    {new Date(person.created_at).toLocaleDateString()}
                  </span>
                </Td>
                <Td>
                  <div className="flex flex-col gap-2">
                    {actor.role === 'admin' ? (
                      <form action={changeRole} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={person.id} />
                        <select
                          name="role"
                          defaultValue={person.role}
                          className="rounded border border-gray-300 px-1.5 py-1 text-xs capitalize"
                        >
                          {ROLE_OPTIONS.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                        <button type="submit" className="text-xs font-semibold text-blue-600">
                          Save
                        </button>
                      </form>
                    ) : null}

                    {actor.role === 'admin' && person.role === 'client' ? (
                      <form action={reassignClient} className="flex items-center gap-1">
                        <input type="hidden" name="id" value={person.id} />
                        <select
                          name="manager_id"
                          defaultValue={person.manager_id ?? ''}
                          className="max-w-36 rounded border border-gray-300 px-1.5 py-1 text-xs"
                        >
                          <option value="">Unassigned</option>
                          {managerOptions.map((manager) => (
                            <option key={manager.id} value={manager.id}>
                              {manager.full_name ?? manager.email}
                            </option>
                          ))}
                        </select>
                        <button type="submit" className="text-xs font-semibold text-blue-600">
                          Move
                        </button>
                      </form>
                    ) : null}

                    {person.role === 'client' &&
                    (actor.role === 'admin' || actor.role === 'manager') ? (
                      <form action={toggleBlock}>
                        <input type="hidden" name="id" value={person.id} />
                        <input type="hidden" name="block" value={person.blocked_at ? 'false' : 'true'} />
                        <button
                          type="submit"
                          className={`text-xs font-semibold ${
                            person.blocked_at ? 'text-green-600' : 'text-red-600'
                          }`}
                        >
                          {person.blocked_at ? 'Unblock' : 'Block'}
                        </button>
                      </form>
                    ) : null}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 ? <p className="p-6 text-sm text-gray-500">No users found.</p> : null}
      </div>
    </div>
  );
}
