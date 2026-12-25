import type {
  GithubSkillCandidate,
  Page,
  SkillFileView,
  SkillInstallView,
  SkillListItemView,
  SkillView,
  UpdateSkillInput,
  UploadSkillInput,
  Visibility,
} from "@runelay/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

const PAGE_SIZE = 30;

export const skillsQuery = (query: string, visibility?: Visibility) =>
  infiniteQueryOptions({
    queryKey: ["skills", "list", { query, visibility }],
    queryFn: ({ pageParam }) =>
      api.get<Page<SkillListItemView>>(
        `/skills?${new URLSearchParams({
          ...(query ? { query } : {}),
          ...(visibility ? { visibility } : {}),
          cursor: String(pageParam),
          limit: String(PAGE_SIZE),
        })}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (page) => page.nextCursor,
  });

export const skillQuery = (slug: string) =>
  queryOptions({
    queryKey: ["skills", "detail", slug],
    queryFn: () => api.get<SkillView>(`/skills/${encodeURIComponent(slug)}`),
  });

export const skillFileQuery = (slug: string, path: string) =>
  queryOptions({
    queryKey: ["skills", "file", slug, path],
    queryFn: () => api.get<SkillFileView>(`/skills/${encodeURIComponent(slug)}/files?${new URLSearchParams({ path })}`),
  });

export const updateSkill = (slug: string, input: UpdateSkillInput) =>
  api.patch<SkillView>(`/skills/${encodeURIComponent(slug)}`, input);

export const discoverGithubSkills = (source: string) =>
  api.post<GithubSkillCandidate[]>("/skills/github/discover", { source });

interface InstallGithubSkillsInput {
  source: string;
  skills: string[];
  visibility: Visibility;
}

export const installGithubSkills = (input: InstallGithubSkillsInput) =>
  api.post<SkillInstallView>("/skills/github/install-many", input);

export const uploadSkill = (input: UploadSkillInput, visibility: Visibility) =>
  api.post<SkillView>(visibility === "private" ? "/skills/upload/private" : "/skills/upload", input);
