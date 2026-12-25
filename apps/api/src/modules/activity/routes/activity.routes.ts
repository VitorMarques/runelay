import { activityCallsSchema, activityRangeSchema, activityUsageSchema, toolSearchSchema } from "@runelay/shared";
import { Hono } from "hono";
import {
  describeOnboarding,
  listActivityCalls,
  listActivityUsage,
  summarizeActivity,
} from "@/modules/activity/services/activity.service";
import { requireOrganization } from "@/modules/auth/middlewares/authenticate";
import { searchTools } from "@/modules/gateway/services/search.service";
import { respond } from "@/shared/http";
import type { AppEnv } from "@/shared/types/app.types";
import { validate } from "@/shared/validator";

export const activityRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/summary", validate("query", activityRangeSchema), (c) =>
    respond(c, summarizeActivity(c.var.organizationId, c.req.valid("query").days, c.var.viewerId)),
  )
  .get("/calls", validate("query", activityCallsSchema), (c) =>
    respond(c, listActivityCalls(c.var.organizationId, c.req.valid("query"), c.var.viewerId)),
  )
  .get("/usage", validate("query", activityUsageSchema), (c) => {
    const { organizationId, viewerId, apiKeyId } = c.var;
    return respond(c, listActivityUsage({ organizationId, viewerId, apiKeyId }, c.req.valid("query")));
  });

export const onboardingRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", (c) => respond(c, describeOnboarding(c.var.organizationId)));

export const toolsRoutes = new Hono<AppEnv>()
  .use(requireOrganization)
  .get("/", validate("query", toolSearchSchema), async (c) =>
    respond(c, await searchTools(c.var.organizationId, c.req.valid("query"), c.var.viewerId)),
  );
