export const MEMORY_PATH = "/v1/memories/";

export const FIXED_MEMORY_PATHS = ["graph", "health", "import", "bulk/folder", "bulk/visibility", "bulk/delete"].map(
  (route) => `${MEMORY_PATH}${route}`,
);
