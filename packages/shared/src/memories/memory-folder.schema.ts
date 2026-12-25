import { z } from "zod";

export const memoryFolderColorSchema = z.enum([
  "yellow",
  "blue",
  "green",
  "pink",
  "purple",
  "orange",
  "teal",
  "red",
  "gray",
]);

export const MEMORY_FOLDER_COLORS = memoryFolderColorSchema.options;

export const MEMORY_FOLDER_NONE = "none";

export const memoryFolderIdSchema = z.string().trim().min(1).max(64);

export const memoryFolderNameSchema = z.string().trim().min(1).max(60);

const folderPositionSchema = z.number().int().min(0).max(100_000);

export const createMemoryFolderSchema = z.object({
  name: memoryFolderNameSchema,
  color: memoryFolderColorSchema,
  parentId: memoryFolderIdSchema.nullable().optional(),
  position: folderPositionSchema.optional(),
});

export const MEMORY_FOLDER_DEFAULT_COLOR = "blue";

export const memoryFolderToolSchema = createMemoryFolderSchema.extend({
  color: memoryFolderColorSchema.default(MEMORY_FOLDER_DEFAULT_COLOR),
});

export const updateMemoryFolderSchema = z
  .object({
    name: memoryFolderNameSchema,
    color: memoryFolderColorSchema,
    parentId: memoryFolderIdSchema.nullable(),
    position: folderPositionSchema,
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, "Envie ao menos um campo");

const folderRoleIdsSchema = z.array(z.string().trim().min(1).max(64));

export const createRestrictedMemoryFolderSchema = createMemoryFolderSchema.extend({ roleIds: folderRoleIdsSchema });

export const updateMemoryFolderAccessSchema = z.object({ roleIds: folderRoleIdsSchema.nullable() });

export const MEMORY_BULK_LIMIT = 200;
