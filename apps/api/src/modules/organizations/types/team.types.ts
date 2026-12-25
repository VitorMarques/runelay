import type { InvitationPreviewView, InvitationView, OrganizationRole } from "@runelay/shared";

export type InvitationRow = Omit<InvitationView, "link">;

export interface InviteLookupRow extends InvitationPreviewView {
  organizationId: string;
  createdBy: string;
  active: 0 | 1;
}

export interface NewInvite {
  id: string;
  tokenHash: string;
  organizationId: string;
  role: OrganizationRole;
  createdBy: string;
  expiresAt: string;
  label: string | null;
  email: string | null;
}

export interface TeamActor {
  userId: string;
}
