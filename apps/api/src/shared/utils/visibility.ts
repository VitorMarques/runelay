import { fail, ok, type Result, type TeamPermission, type Visibility } from "@runelay/shared";
import {
  PRIVATE_OWNER_REQUIRED_MESSAGE,
  PRIVATE_SHARED_FORBIDDEN_MESSAGE,
} from "@/modules/organizations/constants/team.constants";
import { can } from "@/modules/organizations/services/permission.service";

export const visibleTo = (alias: string) => `(${alias}.owner_user_id IS NULL OR ${alias}.owner_user_id = ?)`;

export const visibilityColumn = (alias: string) =>
  `CASE WHEN ${alias}.owner_user_id IS NULL THEN 'shared' ELSE 'private' END AS visibility`;

export const ownerFor = (visibility: Visibility | undefined, viewerId: string | null) => {
  if (visibility === undefined) return undefined;
  return visibility === "private" ? viewerId : null;
};

export const allowVisibility = async (
  visibility: Visibility | undefined,
  viewerId: string | null,
): Promise<Result<null>> => {
  if (visibility !== "private") return ok(null);
  return viewerId ? ok(null) : fail("FORBIDDEN", PRIVATE_OWNER_REQUIRED_MESSAGE);
};

export const allowPrivateImport = (items: { visibility?: Visibility }[], viewerId: string | null): Result<null> => {
  if (viewerId || items.every(({ visibility }) => visibility !== "private")) return ok(null);
  return fail("FORBIDDEN", PRIVATE_OWNER_REQUIRED_MESSAGE);
};

export const canPrivatizeShared = (
  organizationId: string,
  viewerId: string | null,
  permission: TeamPermission,
): Result<boolean> => (viewerId ? can(organizationId, viewerId, permission) : ok(false));

export const allowPrivatize = (
  organizationId: string,
  viewerId: string | null,
  permission: TeamPermission,
  visibility: Visibility | undefined,
  current: () => Result<{ visibility: Visibility }>,
): Result<null> => {
  if (visibility !== "private") return ok(null);
  const item = current();
  if (item.error) return item;
  if (item.data.visibility === "private") return ok(null);
  const allowed = canPrivatizeShared(organizationId, viewerId, permission);
  if (allowed.error) return allowed;
  return allowed.data ? ok(null) : fail("FORBIDDEN", PRIVATE_SHARED_FORBIDDEN_MESSAGE);
};
