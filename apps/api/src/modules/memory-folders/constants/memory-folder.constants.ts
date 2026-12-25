import { effectiveRoleIds, folderVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import { visibleTo } from "@/shared/utils/visibility";

export const FOLDER_COLUMNS = "f.id, f.name, f.color, f.parent_id AS parentId, f.position";

export const FOLDER_ROW_COLUMNS = `${FOLDER_COLUMNS}, ${effectiveRoleIds("f")} IS NOT NULL AS restricted`;

export const FOLDER_VIEW_SELECT = `SELECT ${FOLDER_COLUMNS}, ${effectiveRoleIds("f")} AS roleIds,
  (SELECT COUNT(*) FROM memories m
   WHERE m.organization_id = f.organization_id AND m.folder_id = f.id AND ${visibleTo("m")}) AS memoryCount
  FROM memory_folders f`;

export const FOLDER_LIST_SQL = `${FOLDER_VIEW_SELECT} WHERE f.organization_id = ? AND ${folderVisibleTo("f")}
  ORDER BY f.position, f.name COLLATE NOCASE`;

export const FOLDER_NESTING_MESSAGE = "A pasta mãe precisa ser uma pasta da raiz: só existe um nível de subpasta.";

export const FOLDER_WITH_CHILDREN_MESSAGE = "Uma pasta com subpastas não pode ficar dentro de outra.";

export const FOLDER_SELF_PARENT_MESSAGE = "Uma pasta não pode ficar dentro dela mesma.";

export const FOLDER_ACCESS_ROOT_MESSAGE = "Só uma pasta da raiz tem acesso próprio: a subpasta segue a pasta mãe.";

export const FOLDER_ACCESS_ROLES_MESSAGE =
  "Escolha só Membro, Só leitura ou cargos personalizados deste time: Dono e Admin sempre têm acesso.";

export const FOLDER_ACCESS_OWN_ROLE_MESSAGE =
  "Inclua o seu próprio cargo: você não pode perder o acesso à pasta que está restringindo.";

export const FOLDER_RESTRICTED_DELETE_MESSAGE =
  "Esta pasta é restrita a alguns cargos. Abra a pasta para o time todo antes de apagar.";

export const FOLDER_RESTRICTED_MOVE_MESSAGE =
  "Esta pasta é restrita a alguns cargos. Abra a pasta para o time todo antes de colocá-la dentro de outra.";

export const FOLDER_MOVE_OUT_FORBIDDEN_MESSAGE =
  "Só quem gerencia cargos, pelo painel, pode levar uma subpasta de uma pasta restrita para outra pasta.";

export const FOLDER_MOVE_IN_FORBIDDEN_MESSAGE =
  "Só quem gerencia cargos, pelo painel, pode colocar uma pasta dentro de uma pasta restrita.";

export const folderTakenMessage = (name: string) => `Já existe uma pasta "${name}" neste nível.`;

export const folderMissingMessage = (ref: string, names: string[]) =>
  names.length
    ? `Pasta "${ref}" não existe. Pastas disponíveis: ${names.join(", ")}.`
    : `Pasta "${ref}" não existe e este time ainda não tem pastas.`;

export const folderScope = (alias: string) =>
  `(${alias}.folder_id = ? OR ${alias}.folder_id IN (SELECT id FROM memory_folders
     WHERE organization_id = ${alias}.organization_id AND parent_id = ?))`;
