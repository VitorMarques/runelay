import type {
  CreatedInvitationView,
  CreateInvitationInput,
  CreateRoleInput,
  InvitationPreviewView,
  MemberView,
  MeView,
  RoleView,
  TeamEntryStatus,
  TeamEntryView,
  UpdateMemberRoleInput,
  UpdateRoleInput,
} from "@runelay/shared";
import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export interface TeamFilter {
  query: string;
  status: TeamEntryStatus;
}

export const TEAM_QUERY_KEY = ["team"] as const;

export const teamQuery = ({ query, status }: TeamFilter) =>
  queryOptions({
    queryKey: [...TEAM_QUERY_KEY, { query, status }],
    queryFn: () =>
      api.get<TeamEntryView[]>(
        `/organizations/members?${new URLSearchParams({ ...(query ? { query } : {}), status })}`,
      ),
  });

export const rolesQuery = queryOptions({
  queryKey: ["roles"],
  queryFn: () => api.get<RoleView[]>("/organizations/roles"),
});

export const invitationPreviewQuery = (token: string) =>
  queryOptions({
    queryKey: ["invitation-preview", token],
    queryFn: () => api.get<InvitationPreviewView>(`/invitations/${encodeURIComponent(token)}`),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

export const updateMemberRole = (memberId: string, input: UpdateMemberRoleInput) =>
  api.patch<MemberView>(`/organizations/members/${encodeURIComponent(memberId)}`, input);

export const removeMember = (memberId: string) =>
  api.delete<{ removed: true }>(`/organizations/members/${encodeURIComponent(memberId)}`);

export const createInvitation = (input: CreateInvitationInput) =>
  api.post<CreatedInvitationView>("/organizations/invitations", input);

export const deleteInvitation = (id: string) =>
  api.delete<{ revoked: true }>(`/organizations/invitations/${encodeURIComponent(id)}`);

export const acceptInvitation = (token: string) => api.post<MeView>(`/invitations/${encodeURIComponent(token)}/accept`);

export const createRole = (input: CreateRoleInput) => api.post<RoleView>("/organizations/roles", input);

export const updateRole = (id: string, input: UpdateRoleInput) =>
  api.patch<RoleView>(`/organizations/roles/${encodeURIComponent(id)}`, input);

export const deleteRole = (id: string) =>
  api.delete<{ deleted: true }>(`/organizations/roles/${encodeURIComponent(id)}`);
