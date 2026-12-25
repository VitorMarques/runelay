import {
  type CreateSkillInput,
  createSkillSchema,
  fail,
  type ImportSkillsInput,
  type Result,
  type SkillFileInput,
  type SkillView,
  type SkillWriteInput,
  type UpdateSkillInput,
  type Visibility,
} from "@runelay/shared";
import { splitFrontmatter } from "@runelay/shared/frontmatter";
import {
  findSkill,
  insertSkill,
  skillExists,
  skillFileQuota,
  updateSkillRow,
  upsertSkillFile,
  upsertSkills,
} from "@/modules/skills/repositories/skill.repository";
import { importSizeQuota } from "@/shared/quota";
import { allowPrivateImport, allowPrivatize, ownerFor } from "@/shared/utils/visibility";

export {
  deleteSkillRow as deleteSkill,
  exportSkills,
  findSkill,
  findSkillFile,
  listSkills,
} from "@/modules/skills/repositories/skill.repository";

export const createSkill = (
  organizationId: string,
  input: CreateSkillInput,
  viewerId: string | null = null,
): Result<SkillView> => {
  const created = insertSkill(organizationId, input, ownerFor(input.visibility, viewerId) ?? null);
  return created.error ? created : findSkill(organizationId, input.slug, viewerId);
};

export const installSkillDocument = (
  organizationId: string,
  {
    filename,
    content,
    slug: requestedSlug,
    files,
    visibility,
  }: {
    filename: string;
    content: string;
    slug?: string;
    files?: SkillFileInput[];
    visibility?: Visibility;
  },
  viewerId: string | null = null,
): Result<SkillView> => {
  const { meta, body } = splitFrontmatter(content);
  const name = typeof meta.name === "string" && meta.name.trim() ? meta.name.trim() : filename;
  const slug = (requestedSlug ?? name)
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const parsed = createSkillSchema.safeParse({
    slug,
    name,
    description: typeof meta.description === "string" ? meta.description : "",
    body: body.trim(),
    files,
    visibility,
  });
  if (!parsed.success) return fail("INVALID_INPUT", "The document does not produce a valid Runelay skill.");
  return createSkill(organizationId, parsed.data, viewerId);
};

export const updateSkill = (
  organizationId: string,
  slug: string,
  input: UpdateSkillInput,
  viewerId: string | null = null,
): Result<SkillView> => {
  const allowed = allowPrivatize(organizationId, viewerId, "skills.delete", input.visibility, () =>
    findSkill(organizationId, slug, viewerId),
  );
  if (allowed.error) return allowed;
  const updated = updateSkillRow(organizationId, slug, input, viewerId);
  return updated.error ? updated : findSkill(organizationId, slug, viewerId);
};

export const writeSkill = (
  organizationId: string,
  { slug, ...fields }: SkillWriteInput,
  viewerId: string | null = null,
): Result<SkillView> => {
  const exists = skillExists(organizationId, slug, viewerId);
  if (exists.error) return exists;
  if (exists.data) return updateSkill(organizationId, slug, fields, viewerId);
  return createSkill(
    organizationId,
    {
      slug,
      name: fields.name ?? slug,
      description: fields.description ?? "",
      body: fields.body,
      enabled: true,
      files: [],
      visibility: fields.visibility,
    },
    viewerId,
  );
};

export const writeSkillFile = (
  organizationId: string,
  slug: string,
  file: SkillFileInput,
  viewerId: string | null = null,
): Result<SkillView> => {
  const written = upsertSkillFile(organizationId, slug, file, viewerId);
  return written.error ? written : findSkill(organizationId, slug, viewerId);
};

export const importSkills = (organizationId: string, { skills }: ImportSkillsInput, viewerId: string | null = null) => {
  const size = importSizeQuota(skills.length);
  if (size.error) return size;
  const allowed = allowPrivateImport(skills, viewerId);
  if (allowed.error) return allowed;
  const adding = skills.reduce((total, { files }) => total + files.length, 0);
  const quota = skillFileQuota(
    organizationId,
    adding,
    skills.map(({ slug }) => slug),
  );
  return quota.error ? quota : upsertSkills(organizationId, skills, viewerId);
};
