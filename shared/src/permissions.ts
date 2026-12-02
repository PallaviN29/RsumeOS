import type { PermissionFlags, Role } from './types.js';

export function getPermissionFlags(role: Role): PermissionFlags {
  switch (role) {
    case 'owner':
      return {
        canEditLayout: true,
        canEditData: true,
        canPublish: true,
        canInvite: true,
        canDelete: true,
      };
    case 'editor':
      return {
        canEditLayout: true,
        canEditData: true,
        canPublish: true,
        canInvite: false,
        canDelete: true,
      };
    case 'viewer':
    default:
      return {
        canEditLayout: false,
        canEditData: false,
        canPublish: false,
        canInvite: false,
        canDelete: false,
      };
  }
}

export function getRequiredPermissionForPath(path: string, type: string): {
  allowedForViewer: boolean;
  requiredFlag: keyof PermissionFlags | null;
  requiredRoleLabel: string;
} {
  // Local UI / navigation / calculator / selection state can be explored by any user (even viewers)
  if (
    path.startsWith('navigation.') ||
    path.startsWith('ui.') ||
    path.startsWith('selection.') ||
    path.startsWith('calculator.')
  ) {
    return { allowedForViewer: true, requiredFlag: null, requiredRoleLabel: 'viewer' };
  }

  if (path.startsWith('pendingActions.')) {
    // Check specific action or publish
    return { allowedForViewer: false, requiredFlag: 'canPublish', requiredRoleLabel: 'editor' };
  }

  if (path.startsWith('drafts.inviteFormDraft') || path.startsWith('permissions.')) {
    return { allowedForViewer: false, requiredFlag: 'canInvite', requiredRoleLabel: 'owner' };
  }

  if (type === 'delete' || path.endsWith('.deleted')) {
    return { allowedForViewer: false, requiredFlag: 'canDelete', requiredRoleLabel: 'editor' };
  }

  if (path.startsWith('dashboardMeta.published')) {
    return { allowedForViewer: false, requiredFlag: 'canPublish', requiredRoleLabel: 'editor' };
  }

  if (
    path.startsWith('widgets.') ||
    path.startsWith('dashboardMeta.') ||
    path.startsWith('workflow.') ||
    path.startsWith('drafts.')
  ) {
    return { allowedForViewer: false, requiredFlag: 'canEditLayout', requiredRoleLabel: 'editor' };
  }

  return { allowedForViewer: true, requiredFlag: null, requiredRoleLabel: 'viewer' };
}

export function isOperationPermitted(role: Role, path: string, type: string): {
  permitted: boolean;
  reason?: string;
  requiredRole: string;
} {
  const flags = getPermissionFlags(role);
  const req = getRequiredPermissionForPath(path, type);
  if (req.allowedForViewer || !req.requiredFlag) {
    return { permitted: true, requiredRole: req.requiredRoleLabel };
  }
  if (flags[req.requiredFlag]) {
    return { permitted: true, requiredRole: req.requiredRoleLabel };
  }
  return {
    permitted: false,
    requiredRole: req.requiredRoleLabel,
    reason: `Role "${role}" lacks "${req.requiredFlag}" permission (requires ${req.requiredRoleLabel}) for path "${path}"`,
  };
}
