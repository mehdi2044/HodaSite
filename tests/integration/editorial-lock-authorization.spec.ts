import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/db", async (importOriginal) => {
  const { isolatedTestDatabaseUrl } =
    await import("../helpers/isolated-database");
  const url = isolatedTestDatabaseUrl(
    process.env.EDITORIAL_TEST_DATABASE_URL,
    process.env.TEST_DATABASE_URL,
    "Editorial lock authorization",
  );
  if (!url) return importOriginal<typeof import("@/lib/db")>();
  const { PrismaClient } = await import("@prisma/client");
  return { db: new PrismaClient({ datasources: { db: { url } } }) };
});
import { db } from "@/lib/db";
import { ForbiddenError } from "@/modules/access";
import {
  archiveEditorial,
  publishEditorial,
  saveEditorialDraft,
} from "@/modules/editorial/publication";
import { seedEditorialFixtures } from "../fixtures/editorial";
import { timeline } from "../helpers/database-timeline";

describe.runIf(Boolean(process.env.TEST_DATABASE_URL))(
  "Editorial authorization after a real PostgreSQL entry-lock wait",
  () => {
    let owner: string;
    const entries: string[] = [];
    beforeAll(async () => {
      await seedEditorialFixtures(db);
      owner = (
        await db.user.findFirstOrThrow({
          where: { roles: { some: { role: { key: "owner" } } } },
        })
      ).id;
    });
    afterAll(async () => {
      await db.weeklyLookFeature.deleteMany({
        where: { entryId: { in: entries } },
      });
      await db.curatedLookItem.deleteMany({
        where: { revision: { entryId: { in: entries } } },
      });
      await db.editorialRevision.deleteMany({
        where: { entryId: { in: entries } },
      });
      await db.editorialEntry.deleteMany({ where: { id: { in: entries } } });
      await db.$disconnect();
    });
    it.each(
      (["draft", "publish", "archive"] as const).flatMap((operation) =>
        (["deny", "deactivate"] as const).map(
          (revoke) => [operation, revoke] as const,
        ),
      ),
    )(
      "rejects %s after %s commits while the actor waits",
      async (operation, revoke) => {
        const source = await db.editorialRevision.findFirstOrThrow({
          where: { entry: { id: "fixture-editorial-easy-days" } },
          orderBy: { number: "desc" },
        });
        const slug = `lock-auth-${randomUUID()}`;
        const entry = await saveEditorialDraft(owner, {
          version: 0,
          slugs: { fa: slug, tr: slug, en: slug },
          body: source.body,
        });
        entries.push(entry.id);
        const revision = await db.editorialRevision.findFirstOrThrow({
          where: { entryId: entry.id },
        });
        const permission =
          operation === "draft" ? "content.page.write" : "content.page.publish";
        const actor = await db.user.create({
          data: {
            email: `${randomUUID()}@example.com`,
            name: "Editorial lock test",
            passwordHash: "not-a-login-fixture",
            overrides: { create: { permission, allow: true } },
          },
          include: { overrides: true },
        });
        const snapshot = async () => ({
          entry: await db.editorialEntry.findUniqueOrThrow({
            where: { id: entry.id },
          }),
          revisions: await db.editorialRevision.findMany({
            where: { entryId: entry.id },
            orderBy: { id: "asc" },
          }),
          items: await db.curatedLookItem.findMany({
            where: { revision: { entryId: entry.id } },
            orderBy: { id: "asc" },
          }),
          audits: await db.auditLog.findMany({
            where: { entityId: entry.id },
            orderBy: { id: "asc" },
          }),
        });
        const before = await snapshot();
        let notify!: () => void, release!: () => void;
        let holderPid = 0;
        const locked = new Promise<void>((resolve) => {
          notify = resolve;
        });
        const gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        // Session B holds the entry and commits revocation immediately before unlock.
        const holder = db.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "EditorialEntry" WHERE id=${entry.id} FOR UPDATE`;
          const [row] = await tx.$queryRaw<
            { pid: number }[]
          >`SELECT pg_backend_pid() AS pid`;
          holderPid = row.pid;
          notify();
          await gate;
          if (revoke === "deactivate")
            await tx.user.update({
              where: { id: actor.id },
              data: { isActive: false },
            });
          else
            await tx.userPermissionOverride.update({
              where: { id: actor.overrides[0].id },
              data: { allow: false },
            });
          timeline("editorial.revocation.before.commit", {
            operation,
            revoke,
            holderPid,
          });
        });
        const holderResult = Promise.allSettled([holder]);
        let mutationResult:
          Promise<PromiseSettledResult<unknown>[]> | undefined;
        try {
          await Promise.race([
            locked,
            holder.then(() => {
              throw Error("Entry holder missed barrier");
            }),
          ]);
          // Session A passes the original precheck, then genuinely waits for FOR UPDATE.
          const mutation =
            operation === "draft"
              ? saveEditorialDraft(actor.id, {
                  id: entry.id,
                  version: entry.version,
                  body: revision.body,
                })
              : operation === "publish"
                ? publishEditorial(actor.id, {
                    id: entry.id,
                    version: entry.version,
                    revisionId: revision.id,
                  })
                : archiveEditorial(actor.id, entry.id, entry.version);
          mutationResult = Promise.allSettled([mutation]);
          await expect
            .poll(async () => {
              const [row] = await db.$queryRaw<
                { waiting: boolean }[]
              >`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND query LIKE '%EditorialEntry%FOR UPDATE%' AND ${holderPid}=ANY(pg_blocking_pids(pid))) AS waiting`;
              return row.waiting;
            })
            .toBe(true);
          timeline("editorial.actual.lock.wait", {
            operation,
            revoke,
            holderPid,
          });
          release();
          const [holding] = await holderResult;
          expect(holding.status).toBe("fulfilled");
          const [outcome] = await mutationResult;
          timeline("editorial.mutation.outcome", {
            operation,
            revoke,
            status: outcome.status,
          });
          expect(outcome.status).toBe("rejected");
          if (outcome.status === "rejected")
            expect(outcome.reason).toBeInstanceOf(ForbiddenError);
          expect(await snapshot()).toEqual(before);
        } finally {
          release();
          await holderResult;
          if (mutationResult) await mutationResult;
        }
      },
    );
  },
);
