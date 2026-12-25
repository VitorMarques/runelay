import { memoryVisibleTo } from "@/modules/memory-folders/utils/folder-access";
import { visibilityColumn } from "@/shared/utils/visibility";

export const MEMORY_LIST_COLUMNS = `m.slug, m.name, m.description, m.type, m.pinned, m.folder_id AS folderId,
  m.updated_at AS updatedAt,
  ${visibilityColumn("m")},
  (SELECT COUNT(*) FROM memory_links l WHERE l.organization_id = m.organization_id AND l.from_slug = m.slug) AS linkCount,
  (SELECT COUNT(*) FROM memory_links l INDEXED BY memory_links_to
    JOIN memories f ON f.organization_id = l.organization_id AND f.slug = l.from_slug
    WHERE l.organization_id = m.organization_id AND l.to_slug = m.slug
      AND ${memoryVisibleTo("f")}) AS backlinkCount`;

export const MEMORY_GRAPH_EDGES = `edges AS (
  SELECT l.from_slug AS source, l.to_slug AS target FROM memory_links l
  JOIN memories s ON s.organization_id = l.organization_id AND s.slug = l.from_slug
  JOIN memories t ON t.organization_id = l.organization_id AND t.slug = l.to_slug
  WHERE l.organization_id = ? AND ${memoryVisibleTo("s")} AND ${memoryVisibleTo("t")})`;

export const MEMORY_REF_COLUMNS = "m.slug, m.name, m.updated_at AS updatedAt";

export const SIMILAR_LIMIT = 3;

export const SIMILAR_BODY_TERMS = 12;

export const SIMILAR_TOKEN = /[\p{L}\p{N}_]{4,}/gu;

export const SIMILAR_HINT =
  "Similar memories already exist: if one of them covers this subject, update it with write_memory instead of keeping a duplicate.";

export const FOLDER_AMBIGUOUS_MESSAGE = "Envie folder (nome) ou folderId, não os dois.";

export const MEMORY_SHARE_FOLDER_MESSAGE =
  "A pasta desta memória não foi encontrada. Escolha outra pasta antes de compartilhar.";

export const MEMORY_MOVE_HIDES_MESSAGE =
  "Esta mudança de pasta tira a memória de parte do time: só quem pode apagar memórias faz isso.";

export const MEMORY_MOVE_OPENS_MESSAGE =
  "Esta mudança de pasta mostra a memória a mais cargos: só quem gerencia cargos, pelo painel, faz isso.";

export const MEMORY_PIN_FORBIDDEN_MESSAGE = "Seu cargo não permite fixar memórias.";

export const MEMORY_PIN_API_KEY_MESSAGE =
  "Chaves de API não fixam nem desafixam memórias: use o painel, para que um agente não plante instruções para os outros.";

export const MEMORY_SEARCH_MATCH_DELETE_LIMIT = 5;
