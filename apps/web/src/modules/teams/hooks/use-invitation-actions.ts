import type { CreatedInvitationView, CreateInvitationInput, InvitationView, TeamEntryView } from "@runelay/shared";
import { useMutation } from "@tanstack/react-query";
import { translate, translateError } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { createInvitation, deleteInvitation, rolesQuery } from "@/modules/teams/api/teams.api";
import { INVITATION_TTL_MS } from "@/modules/teams/constants/teams.constants";
import { createStableKeys } from "@/modules/teams/utils/stable-keys";
import { useTeamCache } from "./use-team-cache";

const INVITE_KEYS = createStableKeys();

export const teamEntryKey = (entry: TeamEntryView) => `${entry.kind}:${INVITE_KEYS.keyOf(entry.id)}`;

export const isDraftInvite = (id: string) => id.startsWith("draft-");

const withInvite = (entries: TeamEntryView[], invite: InvitationView): TeamEntryView[] => {
  const firstInvite = entries.findIndex((entry) => entry.kind === "invite");
  const at = firstInvite === -1 ? entries.length : firstInvite;
  return [...entries.slice(0, at), { kind: "invite", ...invite }, ...entries.slice(at)];
};

export const useCreateInvitation = (onCreated: (invitation: CreatedInvitationView) => void) => {
  const { queryClient, patchTeam, restoreTeam, refreshTeam } = useTeamCache();

  return useMutation({
    mutationFn: (input: CreateInvitationInput) => createInvitation(input),
    onMutate: async ({ role, label, email }) => {
      const now = Date.now();
      const draft: InvitationView = {
        id: `draft-${crypto.randomUUID()}`,
        label: label?.trim() || email || null,
        email: email ?? null,
        role,
        roleName: queryClient.getQueryData(rolesQuery.queryKey)?.find((item) => item.id === role)?.name ?? role,
        link: "",
        expiresAt: new Date(now + INVITATION_TTL_MS).toISOString(),
        createdAt: new Date(now).toISOString(),
      };
      const snapshot = await patchTeam((entries, { query, status }) =>
        status === "member" || query ? entries : withInvite(entries, draft),
      );
      return { snapshot, draftId: draft.id };
    },
    onSuccess: (invitation, _input, { draftId }) => {
      INVITE_KEYS.alias(invitation.id, draftId);
      patchTeam((entries) =>
        entries.map((entry) =>
          entry.kind === "invite" && entry.id === draftId ? { kind: "invite", ...invitation, link: "" } : entry,
        ),
      );
      onCreated({ ...invitation, link: new URL(invitation.link, window.location.origin).href });
      toast(translate("teams.invitations.created"));
    },
    onError: (error, _input, context) => {
      restoreTeam(context?.snapshot);
      toast(translateError(error), "error");
    },
    onSettled: refreshTeam,
  });
};

export const useRevokeInvitation = (invitation: InvitationView) => {
  const { patchTeam, restoreTeam } = useTeamCache();

  return useMutation({
    mutationFn: () => deleteInvitation(invitation.id),
    onMutate: () =>
      patchTeam((entries) => entries.filter((entry) => !(entry.kind === "invite" && entry.id === invitation.id))),
    onSuccess: () => toast(translate("teams.invitations.revoked")),
    onError: (error, _input, snapshot) => {
      restoreTeam(snapshot);
      toast(translateError(error), "error");
    },
  });
};
