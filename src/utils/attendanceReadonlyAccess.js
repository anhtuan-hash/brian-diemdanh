import { isAdminRole } from './roles.js';

export const ATTENDANCE_READ_ONLY_PERMISSION_IDS = Object.freeze([
  'attendance:calendar', 'attendance:history',
]);

// Explicit per-account settings and legacy grants retain their original semantics.
export function isDefaultAttendanceReadOnly(user) {
  if (!user?.id || user.approved !== true || isAdminRole(user.role) || !['teacher','department_head'].includes(user.role) || user.attendancePermissionsManaged) return false;
  const allowed = Array.isArray(user.permissions?.allowed) ? user.permissions.allowed : [];
  return !allowed.some(id => id === 'route:attendance' || (typeof id === 'string' && id.startsWith('attendance:') && !ATTENDANCE_READ_ONLY_PERMISSION_IDS.includes(id)));
}

export function withAttendanceReadOnlyAccess(user) {
  if (!user?.id || user.attendancePermissionsManaged) return user;
  const sourcePermissions = user.permissions && typeof user.permissions === 'object'
    ? user.permissions : { mode: 'all', allowed: [] };
  const sourceAllowed = Array.isArray(sourcePermissions.allowed)
    ? sourcePermissions.allowed.filter(id => typeof id === 'string' && id.trim()) : [];
  return {
    ...user,
    attendanceDefaultReadOnly: isDefaultAttendanceReadOnly(user),
    permissions: { ...sourcePermissions, allowed: [...new Set([...sourceAllowed, ...ATTENDANCE_READ_ONLY_PERMISSION_IDS])] },
  };
}
