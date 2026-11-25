import type { Prisma, PrismaClient } from "@prisma/client";

/** Pause after a real lock statement; preserve native transaction options. */
export function postgresQueryBarrier(
  client: PrismaClient,
  matches: (sql: string) => boolean,
  contends?: (sql: string) => boolean,
) {
  let notify!: () => void;
  let release!: () => void;
  let admitted = false;
  let pid = 0;
  const entered = new Promise<void>((resolve) => {
    notify = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let notifyContender!: () => void;
  const contending = new Promise<void>((resolve) => {
    notifyContender = resolve;
  });
  const original = client.$transaction.bind(client);
  const run = original as unknown as (
    input: unknown,
    options?: unknown,
  ) => Promise<unknown>;
  client.$transaction = (async (input: unknown, options?: unknown) => {
    if (typeof input !== "function") return run(input, options);
    return run(async (tx: Prisma.TransactionClient) => {
      const proxy = new Proxy(tx, {
        get(target, key) {
          const operation = Reflect.get(target, key, target);
          if (key !== "$queryRaw" && key !== "$executeRaw") return operation;
          return async (...args: unknown[]) => {
            const raw = args[0];
            const sql = Array.isArray(raw)
              ? raw.join("?")
              : String((raw as { sql?: string })?.sql ?? raw);
            if (admitted && contends?.(sql)) notifyContender();
            const result = await Reflect.apply(operation, target, args);
            if (!admitted && matches(sql)) {
              admitted = true;
              const [backend] = await tx.$queryRaw<
                { pid: number }[]
              >`SELECT pg_backend_pid() AS pid`;
              pid = backend.pid;
              notify();
              await gate;
            }
            return result;
          };
        },
      });
      return (input as (client: Prisma.TransactionClient) => Promise<unknown>)(
        proxy,
      );
    }, options);
  }) as typeof client.$transaction;
  return {
    entered,
    contending,
    release,
    get pid() {
      return pid;
    },
    restore: () => {
      client.$transaction = original;
    },
  };
}
