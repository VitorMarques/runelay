import { betterAuth } from "better-auth";
import { testUtils } from "better-auth/plugins";
import { db } from "@/db/connection";
import { auth } from "@/modules/auth/lib/better-auth";
import { countUsers } from "@/modules/auth/repositories/user.repository";
import { uniqueEmail } from "./auth-helpers";
import { signUp, type TestAccount } from "./helpers";

const { options } = auth;
const fixtureAuth = betterAuth({ ...options, plugins: [...options.plugins, testUtils()] });

export const createAccount = async (name = "Tester"): Promise<TestAccount> => {
  if (countUsers() === 0) return signUp(name);
  const { test } = await fixtureAuth.$context;
  const email = uniqueEmail("fixture");
  const { id: userId } = await test.saveUser(test.createUser({ email, name, emailVerified: false }));
  const headers = await test.getAuthHeaders({ userId });
  db.query("UPDATE session SET ipAddress = '127.0.0.1' WHERE userId = ?").run(userId);
  const cookie = headers.get("cookie");
  const membership = db
    .query<{ organizationId: string }, [string]>("SELECT organizationId FROM member WHERE userId = ? LIMIT 1")
    .get(userId);
  if (!cookie || !membership) throw new Error("account fixture incomplete");
  return { userId, organizationId: membership.organizationId, email, cookie };
};
