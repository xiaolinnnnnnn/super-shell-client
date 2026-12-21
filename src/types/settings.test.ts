import { describe, expect, it } from "vitest";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_SETTINGS,
  normalizeSettings,
  SETTINGS_LIMITS,
} from "./settings";

describe("normalizeSettings", () => {
  it("空值回落到默认设置", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it("旧版本只有少数字段时补齐并保留原值", () => {
    const legacy = { terminalFontSize: 13 };
    const settings = normalizeSettings(legacy);
    expect(settings.terminalFontSize).toBe(13);
    /* 默认数据源是 Java 后端（mock 只作为内置演示） */
    expect(settings.apiMode).toBe("http");
    expect(settings.scrollback).toBe(DEFAULT_SETTINGS.scrollback);
  });

  it("旧 terminalFontFamily 字段被忽略（终端字体已硬编码）", () => {
    const settings = normalizeSettings({ terminalFontFamily: "Consolas, monospace" });
    expect("terminalFontFamily" in settings).toBe(false);
  });

  it("越界数值被夹到合法区间", () => {
    const settings = normalizeSettings({
      terminalFontSize: 999,
      scrollback: -5,
      minimumContrastRatio: 100,
      terminalLineHeight: 99,
    });
    expect(settings.terminalFontSize).toBe(SETTINGS_LIMITS.terminalFontSize.max);
    expect(settings.scrollback).toBe(SETTINGS_LIMITS.scrollback.min);
    expect(settings.minimumContrastRatio).toBe(
      SETTINGS_LIMITS.minimumContrastRatio.max,
    );
    expect(settings.terminalLineHeight).toBe(
      SETTINGS_LIMITS.terminalLineHeight.max,
    );
  });

  it("非法枚举值回落到默认值", () => {
    const settings = normalizeSettings({
      cursorStyle: "blocky",
      rightClickBehavior: "nope",
      bellStyle: "loud",
      rendererType: "vulkan",
      apiMode: "grpc",
    });
    expect(settings.cursorStyle).toBe(DEFAULT_SETTINGS.cursorStyle);
    expect(settings.rightClickBehavior).toBe(
      DEFAULT_SETTINGS.rightClickBehavior,
    );
    expect(settings.bellStyle).toBe(DEFAULT_SETTINGS.bellStyle);
    expect(settings.rendererType).toBe(DEFAULT_SETTINGS.rendererType);
    /* 默认数据源是 Java 后端（mock 只作为内置演示） */
    expect(settings.apiMode).toBe("http");
  });

  it("服务地址去空白并保持 http 模式", () => {
    const settings = normalizeSettings({
      apiMode: "http",
      apiBaseUrl: "  https://api.example.com/  ",
    });
    expect(settings.apiMode).toBe("http");
    expect(settings.apiBaseUrl).toBe("https://api.example.com");
  });

  it("旧版本的本地服务地址升级为线上地址", () => {
    expect(normalizeSettings({ apiBaseUrl: "http://localhost:8091" }).apiBaseUrl).toBe(
      DEFAULT_API_BASE_URL,
    );
    expect(normalizeSettings({ apiBaseUrl: "http://127.0.0.1:8091/" }).apiBaseUrl).toBe(
      DEFAULT_API_BASE_URL,
    );
    expect(DEFAULT_API_BASE_URL).toBe("https://term.xiaolin.help");
  });
});
