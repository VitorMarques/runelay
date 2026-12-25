import { UNRESTRICTED_ROLES } from "@/modules/organizations/constants/role.constants";

const UNRESTRICTED = UNRESTRICTED_ROLES.map((role) => `'${role}'`).join(", ");

export const effectiveRoleIds = (folder: string) =>
  `COALESCE((SELECT root.role_ids FROM memory_folders root
     WHERE root.organization_id = ${folder}.organization_id AND root.id = ${folder}.parent_id), ${folder}.role_ids)`;

export const folderVisibleTo = (folder: string, viewer = "?") =>
  `(${effectiveRoleIds(folder)} IS NULL OR EXISTS (SELECT 1 FROM member seat
     WHERE seat.organizationId = ${folder}.organization_id AND seat.userId = ${viewer}
       AND (seat.role IN (${UNRESTRICTED}) OR seat.role IN (SELECT value FROM json_each(${effectiveRoleIds(folder)})))))`;

export const inHiddenFolder = (item: string, viewer = "?") =>
  `EXISTS (SELECT 1 FROM memory_folders filed
     WHERE filed.organization_id = ${item}.organization_id AND filed.id = ${item}.folder_id
       AND NOT ${folderVisibleTo("filed", viewer)})`;

export const memoryVisibleTo = (memory: string, viewer = "?") =>
  `EXISTS (SELECT 1 FROM (SELECT ${viewer} AS id) reader
     WHERE CASE WHEN ${memory}.owner_user_id IS NULL THEN NOT ${inHiddenFolder(memory, "reader.id")}
       ELSE ${memory}.owner_user_id = reader.id END)`;
