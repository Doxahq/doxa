import { describe, expect, test } from "vitest";
import { ImportSlots } from "../../../src/services/docs-import/import-slots";

function job() {
  let finish!: () => void;
  let fail!: (error: Error) => void;
  const done = new Promise<void>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  return { done, finish, fail };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("ImportSlots", () => {
  test("runs two at once and the others in order", async () => {
    const slots = new ImportSlots(2);
    const jobs = [job(), job(), job(), job()];
    const started: number[] = [];
    const runs = jobs.map((entry, index) =>
      slots.run(String(index), () => {
        started.push(index);
        return entry.done;
      }),
    );
    await settle();
    expect(started).toEqual([0, 1]);

    jobs[1]?.finish();
    await settle();
    expect(started).toEqual([0, 1, 2]);

    jobs[0]?.finish();
    jobs[2]?.finish();
    jobs[3]?.finish();
    await Promise.all(runs);
    expect(started).toEqual([0, 1, 2, 3]);
  });

  test("an urgent job goes before the jobs that wait", async () => {
    const slots = new ImportSlots(1);
    const first = job();
    const started: string[] = [];
    const start = (id: string, isUrgent?: boolean) => slots.run(id, async () => void started.push(id), isUrgent);
    const running = slots.run("running", () => first.done);
    const runs = [start("preview 1"), start("preview 2"), start("project 1", true), start("project 2", true)];
    first.finish();
    await Promise.all([running, ...runs]);
    expect(started).toEqual(["project 1", "project 2", "preview 1", "preview 2"]);
  });

  test("a failed job gives its slot back", async () => {
    const slots = new ImportSlots(1);
    const first = job();
    const failed = slots.run("a", () => first.done);
    const next = slots.run("b", async () => undefined);
    first.fail(new Error("stopped"));
    await expect(failed).rejects.toThrow("stopped");
    await expect(next).resolves.toBeUndefined();
  });

  test("the cron cannot start an import that already waits or runs here", async () => {
    const slots = new ImportSlots(1);
    const first = job();
    let runs = 0;
    const work = () => {
      runs += 1;
      return first.done;
    };
    const running = slots.run("a", work);
    await slots.run("a", work);
    expect(runs).toBe(1);
    first.finish();
    await running;

    await slots.run("a", work);
    expect(runs).toBe(2);
  });
});
