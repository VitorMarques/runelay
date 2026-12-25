import type { z } from "zod";
import type {
  createMemoryFolderSchema,
  createRestrictedMemoryFolderSchema,
  memoryFolderColorSchema,
  updateMemoryFolderAccessSchema,
  updateMemoryFolderSchema,
} from "./memory-folder.schema";

export type MemoryFolderColor = z.infer<typeof memoryFolderColorSchema>;
export type CreateMemoryFolderInput = z.infer<typeof createMemoryFolderSchema>;
export type CreateRestrictedMemoryFolderInput = z.infer<typeof createRestrictedMemoryFolderSchema>;
export type UpdateMemoryFolderInput = z.infer<typeof updateMemoryFolderSchema>;
export type UpdateMemoryFolderAccessInput = z.infer<typeof updateMemoryFolderAccessSchema>;

export interface MemoryFolderView {
  id: string;
  name: string;
  color: MemoryFolderColor;
  parentId: string | null;
  position: number;
  roleIds: string[] | null;
  memoryCount: number;
}
