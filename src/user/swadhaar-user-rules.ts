import { HttpStatus } from '@nestjs/common';

/**
 * Swadhaar user rules (B10, Task 26): mandatory fields on create, and the names the
 * location custom fields have in public."Fields". Kept free of database access so it
 * can be unit tested; the database checks live in PostgresUserService.
 */

/** public."Fields".name of the location custom fields (options in public.states / city / block). */
export const LOCATION_FIELD_NAMES = {
  STATE: 'states',
  DISTRICT: 'city',
  BRANCH: 'block',
  /** Old free-text "Other" branch (sql/021). Read as before; new values are refused. */
  BRANCH_OTHER: 'branch_other',
} as const;

/** public."Roles".roleType of a user's own job role (Trainer, District Incharge, ARM). */
export const ORGANISATION_ROLE_TYPE = 'organisation';
/** public."Roles".roleType of platform admin roles. */
export const ADMIN_ROLE_TYPE = 'admin';

/**
 * A request field that is missing or not acceptable. `field` is the request property
 * the client sent (or should have sent); it is returned as params.field in the error
 * response, and errmsg always starts with it.
 */
export interface UserFieldIssue {
  status: HttpStatus;
  error: string;
  field: string;
  message: string;
}

export const FIELD_ERROR = {
  MISSING: 'MISSING_FIELD',
  INVALID: 'INVALID_FIELD',
} as const;

export const missingField = (field: string): UserFieldIssue => ({
  status: HttpStatus.BAD_REQUEST,
  error: FIELD_ERROR.MISSING,
  field,
  message: `${field} is required`,
});

export const invalidField = (field: string, message: string): UserFieldIssue => ({
  status: HttpStatus.BAD_REQUEST,
  error: FIELD_ERROR.INVALID,
  field,
  message,
});

/** Mandatory-field order on create: the first one missing is reported. */
export const MANDATORY_CREATE_FIELDS = [
  'firstName',
  'mobile',
  'state',
  'employeeId',
  'organisationCode',
  'organisationRole',
] as const;

export interface CreateFieldPresence {
  firstName?: unknown;
  mobile?: unknown;
  /** True when a state was sent, as the `states` custom field or the `state` property. */
  hasState: boolean;
  employeeId?: unknown;
  organisationCode?: unknown;
  /** roleType of each role in tenantCohortRoleMapping (empty when no role was sent). */
  roleTypes: string[];
}

export const hasText = (value: unknown): boolean => {
  if (value === undefined || value === null) return false;
  if (Array.isArray(value)) return value.some((v) => hasText(v));
  return String(value).trim() !== '';
};

/**
 * Task 26: the first mandatory field missing from a create request, or null.
 * Everyone needs a name and a role. A user with an organisation role (Trainer, District
 * Incharge, ARM) also needs mobile, state, Employee ID and Organisation Code; the
 * Organisation Name is taken from the code, so it is not asked for. Admin-type roles
 * (Roles.roleType = 'admin') are platform accounts, not employees, so they skip those.
 * Email is not required.
 */
export const findMissingCreateField = (input: CreateFieldPresence): string | null => {
  if (!hasText(input.firstName)) return 'firstName';
  if (input.roleTypes.length === 0) return 'organisationRole';
  const isAdminOnly = input.roleTypes.every((t) => t === ADMIN_ROLE_TYPE);
  if (isAdminOnly) return null;
  if (!hasText(input.mobile)) return 'mobile';
  if (!input.hasState) return 'state';
  if (!hasText(input.employeeId)) return 'employeeId';
  if (!hasText(input.organisationCode)) return 'organisationCode';
  if (!input.roleTypes.includes(ORGANISATION_ROLE_TYPE)) return 'organisationRole';
  return null;
};

/** First value of a custom field value: drop-downs send ['27'], text fields send '27'. */
export const firstFieldValue = (value: unknown): string | null => {
  const v = Array.isArray(value) ? value[0] : value;
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
