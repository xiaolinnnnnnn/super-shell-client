import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast, useToastStore } from "./toastStore";

beforeEach(() => {
  vi.useFakeTimers();
  useToastStore.setState({ toasts: [] });
});

afterEach(() => {
  vi.useRealTimers();
  useToastStore.setState({ toasts: [] });
});

describe("toastStore", () => {
  it("重复的标题 + 描述合并为同一条，并重置自动关闭计时", () => {
    const first = toast.success("设置已保存");
    vi.advanceTimersByTime(3000);

    const second = toast.success("设置已保存");
    expect(second).toBe(first);
    expect(useToastStore.getState().toasts).toHaveLength(1);

    /* 距第一次已 4.5s，但合并时重置过计时，仍在展示 */
    vi.advanceTimersByTime(1500);
    expect(useToastStore.getState().toasts[0]?.leaving).toBeUndefined();

    /* 从重置点起超过 4.2s 后开始退场 */
    vi.advanceTimersByTime(2800);
    expect(useToastStore.getState().toasts[0]?.leaving).toBe(true);
  });

  it("超过 3 条时让最早一条退场，最终只保留最新 3 条", () => {
    toast.info("一");
    toast.info("二");
    toast.info("三");
    toast.info("四");

    const afterPush = useToastStore.getState().toasts;
    expect(afterPush).toHaveLength(4);
    expect(afterPush.find((item) => item.title === "一")?.leaving).toBe(true);

    vi.advanceTimersByTime(200);
    expect(useToastStore.getState().toasts.map((item) => item.title)).toEqual([
      "二",
      "三",
      "四",
    ]);
  });

  it("错误通知停留 6s，普通通知停留 4.2s", () => {
    toast.error("发送失败", "AI 服务暂不可用");
    vi.advanceTimersByTime(4300);
    expect(useToastStore.getState().toasts[0]?.leaving).toBeUndefined();
    vi.advanceTimersByTime(1800);
    expect(useToastStore.getState().toasts[0]?.leaving).toBe(true);

    vi.advanceTimersByTime(200);
    useToastStore.setState({ toasts: [] });

    toast.info("已重新连接");
    vi.advanceTimersByTime(4300);
    expect(useToastStore.getState().toasts[0]?.leaving).toBe(true);
  });

  it("带操作按钮的通知不参与合并（避免撤销目标被覆盖）", () => {
    const runA = vi.fn();
    const runB = vi.fn();
    const first = useToastStore.getState().push(
      {
        tone: "warning",
        title: "已自动执行命令",
        description: "systemctl restart nginx",
        action: { label: "撤销", run: runA },
      },
      5000,
    );
    const second = useToastStore.getState().push(
      {
        tone: "warning",
        title: "已自动执行命令",
        description: "systemctl restart nginx",
        action: { label: "撤销", run: runB },
      },
      5000,
    );
    expect(second).not.toBe(first);
    expect(useToastStore.getState().toasts).toHaveLength(2);
  });
});
