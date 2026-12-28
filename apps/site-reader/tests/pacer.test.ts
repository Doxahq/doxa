import { describe, expect, test } from "vitest";

import { createPacer } from "../src/pacer";

function gauge() {
  let now = 0;
  let max = 0;
  return {
    enter() {
      now += 1;
      max = Math.max(max, now);
    },
    leave() {
      now -= 1;
    },
    max: () => max,
  };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 1));

describe("createPacer", () => {
  test("runs at most perOrigin tasks of one origin at a time", async () => {
    const pacer = createPacer({ perOrigin: 4, total: 8 });
    const origin = gauge();
    await Promise.all(
      Array.from({ length: 16 }, () =>
        pacer.run("https://a.com", async () => {
          origin.enter();
          await tick();
          origin.leave();
        }),
      ),
    );
    expect(origin.max()).toBe(4);
  });

  test("runs at most total tasks at a time, and keeps each origin under its own limit", async () => {
    const pacer = createPacer({ perOrigin: 4, total: 8 });
    const all = gauge();
    const byOrigin = new Map<string, ReturnType<typeof gauge>>();
    const origins = ["https://a.com", "https://b.com", "https://c.com", "https://d.com"];
    await Promise.all(
      Array.from({ length: 32 }, (_, index) => {
        const origin = origins[index % origins.length]!;
        const own = byOrigin.get(origin) ?? gauge();
        byOrigin.set(origin, own);
        return pacer.run(origin, async () => {
          all.enter();
          own.enter();
          await tick();
          own.leave();
          all.leave();
        });
      }),
    );
    expect(all.max()).toBe(8);
    for (const own of byOrigin.values()) expect(own.max()).toBeLessThanOrEqual(4);
  });

  test("frees the slot when a task throws", async () => {
    const pacer = createPacer({ perOrigin: 1, total: 1 });
    await expect(pacer.run("https://a.com", async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    await expect(pacer.run("https://a.com", async () => "next")).resolves.toBe("next");
  });
});
