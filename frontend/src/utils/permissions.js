export const ROLES = Object.freeze({
  ADMIN: "admin",
  RM: "rm",
  RE: "re",
});

export const ACTIONS = Object.freeze({
  VIEW: "view",
  CREATE: "create",
  EDIT: "edit",
  DELETE: "delete",
  ASSIGN: "assign",
  APPROVE: "approve",
  SEND: "send",
  RESTORE: "restore",
  PURGE: "purge",
});

// "delete" for RM / RE = send a delete request to Admin (the item is only marked "Deletion pending");
// only Admin actually moves things to Trash. Enforced in the database (public.delete_or_request).
const RM_RESOURCES = {
  leads: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.ASSIGN, ACTIONS.SEND, ACTIONS.DELETE],
  schedule: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT],
  customers: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  estimates: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.SEND],
  projects: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  receipts: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  vendors: [ACTIONS.VIEW],
  vendor_bills: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  vendor_payments: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  expenses: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  project_documents: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  agreements: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.SEND, ACTIONS.DELETE],
  digital_approvals: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.SEND, ACTIONS.DELETE],
  notifications: [ACTIONS.VIEW],
  reports: [ACTIONS.VIEW],
};

const RE_RESOURCES = {
  leads: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.ASSIGN, ACTIONS.SEND, ACTIONS.DELETE],
  schedule: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT],
  customers: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE],
  estimates: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.EDIT, ACTIONS.DELETE, ACTIONS.SEND],
  projects: [ACTIONS.VIEW],
  receipts: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.DELETE],
  vendors: [ACTIONS.VIEW],
  vendor_bills: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.DELETE],
  vendor_payments: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.DELETE],
  expenses: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.DELETE],
  project_documents: [ACTIONS.VIEW, ACTIONS.CREATE, ACTIONS.DELETE],
  agreements: [ACTIONS.VIEW],
  digital_approvals: [ACTIONS.VIEW],
  notifications: [ACTIONS.VIEW],
  reports: [ACTIONS.VIEW],
};

const MATRIX = Object.freeze({ rm: RM_RESOURCES, re: RE_RESOURCES });

export function normalizeRole(role) {
  if (!role) return null;
  const value = String(role).trim().toLowerCase();
  if (value === "admin") return ROLES.ADMIN;
  if (value === "rm" || value === "manager") return ROLES.RM;
  if (value === "re" || value === "executive") return ROLES.RE;
  return value;
}

export function can(role, resource, action) {
  const normalizedRole = normalizeRole(role);
  if (!resource || !action) return false;
  if (normalizedRole === ROLES.ADMIN) return true;
  return Boolean(MATRIX[normalizedRole]?.[resource]?.includes(action));
}

export function canAny(role, checks = []) {
  return checks.some(({ resource, action }) => can(role, resource, action));
}

export function canAll(role, checks = []) {
  return checks.every(({ resource, action }) => can(role, resource, action));
}

export const permissionMatrix = MATRIX;
