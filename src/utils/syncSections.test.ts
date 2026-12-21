import { describe, expect, it } from "vitest";
import { changedSections, SYNC_SECTIONS } from "./syncSections";

const full = {
  user: "u1",
  ssh: "s1",
  models: "m1",
  agents: "a1",
  sessions: "c1",
  messages: "x1",
};

describe("changedSections", () => {
  it("首次连接需要全量对齐所有已下发数据域", () => {
    expect(changedSections(null, full)).toEqual(SYNC_SECTIONS);
  });

  it("指纹一致时返回空数组，不触发刷新", () => {
    expect(changedSections(full, { ...full })).toEqual([]);
  });

  it("只返回发生变化的数据域", () => {
    expect(changedSections(full, { ...full, agents: "a2", sessions: "c2" })).toEqual([
      "agents",
      "sessions",
    ]);
  });

  it("服务端未下发的分区不会被误判为变化", () => {
    const partial = { ...full };
    delete (partial as Partial<typeof full>).messages;
    expect(changedSections(partial, partial)).toEqual([]);
    expect(changedSections(null, partial)).toEqual(
      SYNC_SECTIONS.filter((section) => section !== "messages"),
    );
  });
});
