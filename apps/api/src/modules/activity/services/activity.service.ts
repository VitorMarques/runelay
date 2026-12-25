import {
  type ActivityUsageInput,
  type ActivityUsageView,
  type OnboardingView,
  ok,
  type Page,
  type Result,
} from "@runelay/shared";
import { ONBOARDING_STEPS } from "@/modules/activity/constants/activity.constants";
import { findOnboardingProgress } from "@/modules/activity/repositories/activity.repository";
import { listUsageRows } from "@/modules/activity/repositories/usage.repository";
import type { UsageScope } from "@/modules/activity/types/activity.types";
import { can } from "@/modules/organizations/services/permission.service";

export { listActivityCalls, summarizeActivity } from "@/modules/activity/repositories/activity.repository";

export const listActivityUsage = (
  principal: Omit<UsageScope, "seesEveryone">,
  input: ActivityUsageInput,
): Result<Page<ActivityUsageView>> => {
  const seesEveryone = can(principal.organizationId, principal.viewerId, "members.manage");
  if (seesEveryone.error) return seesEveryone;
  return listUsageRows({ ...principal, seesEveryone: seesEveryone.data }, input);
};

export const describeOnboarding = (organizationId: string): Result<OnboardingView> => {
  const progress = findOnboardingProgress(organizationId);
  if (progress.error) return progress;
  const steps = ONBOARDING_STEPS.map((step) => ({ ...step, done: progress.data?.[step.id] === 1 }));
  return ok({ steps, completed: progress.data?.completed ?? 0, total: steps.length });
};
