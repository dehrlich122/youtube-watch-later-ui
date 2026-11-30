import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useHashPage } from "./useHashPage";

afterEach(() => window.history.replaceState(null, "", "/"));

describe("useHashPage", () => {
  it("starts on the list, or on the Import page when the address says #import", () => {
    expect(renderHook(() => useHashPage()).result.current[0]).toBe("list");
    window.history.replaceState(null, "", "/?q=moon#import");
    expect(renderHook(() => useHashPage()).result.current[0]).toBe("import");
  });

  it("goes there and back, keeping the query, and follows back and forward", () => {
    window.history.replaceState(null, "", "/?q=moon");
    const { result } = renderHook(() => useHashPage());
    act(() => result.current[1]("import"));
    expect(result.current[0]).toBe("import");
    expect(window.location.search).toBe("?q=moon");
    expect(window.location.hash).toBe("#import");
    act(() => result.current[1]("list"));
    expect(result.current[0]).toBe("list");
    expect(window.location.search).toBe("?q=moon");
    expect(window.location.hash).toBe("");
    act(() => window.history.pushState(null, "", "/?q=moon#import"));
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(result.current[0]).toBe("import");
  });
});
