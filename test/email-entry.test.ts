import { afterEach, describe, expect, it, vi } from "vitest";
import * as container from "../src/container";
import { GlanceService } from "../src/glance/service";
import worker from "../src/index";
import * as logging from "../src/lib/logger";
import { defaultSettings } from "../src/policy/defaults";
import { classification, eml, FakeClassifier, makeDeps } from "./helpers";

function incoming() {
  const bytes = eml();
  const forward = vi.fn(async () => {});
  const message = {
    raw: new Response(bytes).body,
    rawSize: bytes.length,
    from: "sender@example.org",
    to: "owner@example.org",
    forward,
  } as unknown as ForwardableEmailMessage;
  const deps = makeDeps({
    classifier: new FakeClassifier(classification({ needsFollowUp: true })),
  });
  const settings = defaultSettings(deps.config);
  deps.policy.settings = settings;
  deps.config.immediateDelivery = "forward";
  vi.spyOn(container, "createEmailDeps").mockResolvedValue(deps);
  vi.spyOn(logging, "createLogger").mockReturnValue(logging.silentLogger);
  const refresh = vi
    .spyOn(GlanceService.prototype, "refreshOnEmail")
    .mockRejectedValue(new Error("db down"));
  const tasks: Promise<unknown>[] = [];
  const waitUntil = vi.fn((task: Promise<unknown>) => {
    tasks.push(task);
  });
  const deliver = () =>
    worker.email(message, {} as Env, { waitUntil } as unknown as ExecutionContext);
  return { deps, settings, waitUntil, forward, refresh, deliver, tasks };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("收信入口", () => {
  it("先完成投递和落库，后台速览失败不会重新投递", async () => {
    vi.useFakeTimers();
    const { deliver, tasks, forward, refresh, deps } = incoming();
    await deliver();
    expect(deps.store.records.size).toBe(1);
    expect(tasks).toHaveLength(1);
    expect(refresh).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await Promise.all(tasks);
    expect(refresh).toHaveBeenCalledWith("id-1");
    expect(forward).toHaveBeenCalledTimes(1);
  });
  it("调度失败也不抛出收信异常", async () => {
    vi.useFakeTimers();
    const { deliver, waitUntil, forward } = incoming();
    waitUntil.mockImplementation(() => {
      throw new Error("unavailable");
    });
    await expect(deliver()).resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    expect(waitUntil).toHaveBeenCalledOnce();
    expect(forward).toHaveBeenCalledOnce();
  });
  it.each(["关闭自动更新", "未能落库", "已隔离"])("%s 时不调度速览", async (reason) => {
    const { deliver, deps, settings, waitUntil } = incoming();
    if (reason === "关闭自动更新") settings.glanceEnabled = false;
    if (reason === "未能落库") deps.store.fail = true;
    if (reason === "已隔离")
      deps.classifier = new FakeClassifier(classification({ category: "spam", confidence: 1 }));
    await deliver();
    expect(waitUntil).not.toHaveBeenCalled();
  });
});
