import type { z } from "zod";
import type { ErrorCode } from "../result/result.types";
import type { Visibility } from "../visibility/visibility.types";
import type {
  createSkillSchema,
  exportSkillsSchema,
  importedSkillSchema,
  importSkillsSchema,
  installGithubSkillsSchema,
  listSkillsSchema,
  skillFileSchema,
  skillWriteSchema,
  updateSkillSchema,
  uploadSkillSchema,
} from "./skill.schema";

export type CreateSkillInput = z.infer<typeof createSkillSchema>;
export type UploadSkillInput = z.infer<typeof uploadSkillSchema>;
export type UpdateSkillInput = z.infer<typeof updateSkillSchema>;
export type ListSkillsInput = z.infer<typeof listSkillsSchema>;
export type ImportSkillsInput = z.infer<typeof importSkillsSchema>;
export type ExportSkillsInput = z.infer<typeof exportSkillsSchema>;
export type SkillFileInput = z.infer<typeof skillFileSchema>;
export type ImportedSkillInput = z.infer<typeof importedSkillSchema>;
export type InstallGithubSkillsInput = z.infer<typeof installGithubSkillsSchema>;
export type SkillWriteInput = z.infer<typeof skillWriteSchema>;

export interface SkillListItemView {
  slug: string;
  name: string;
  description: string;
  enabled: boolean;
  fileCount: number;
  visibility: Visibility;
  updatedAt: string;
}

export interface SkillFileRefView {
  path: string;
  size: number;
}

export interface SkillView extends SkillListItemView {
  body: string;
  files: SkillFileRefView[];
  createdAt: string;
}

export interface SkillFileView {
  path: string;
  content: string;
}

export interface SkillExportView extends Omit<SkillView, "files"> {
  files: SkillFileView[];
}

export interface GithubSkillCandidate {
  name: string;
  path: string;
}

export interface SkillInstallFailure {
  path: string;
  code: ErrorCode;
  message: string;
}

export interface SkillInstallView {
  installed: string[];
  failed: SkillInstallFailure[];
}
