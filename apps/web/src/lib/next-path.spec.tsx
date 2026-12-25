import { afterEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { setMockSearchParams } from "../../vitest.setup";
import { useNextPath, useQueryValue } from "./next-path";

const next = (value: string) => { setMockSearchParams(`next=${encodeURIComponent(value)}`); return renderHook(() => useNextPath()).result.current; };

describe("values from the address", () => {
  afterEach(() => { setMockSearchParams(""); window.history.replaceState(null, "", "/"); });

  it("uses the page being opened, not the address the browser still shows", () => {
    window.history.replaceState(null, "", "/invite?email=old%40acme.com");
    setMockSearchParams("email=new%40acme.com");
    const seen: Array<string | null> = [];
    renderHook(() => { const v = useQueryValue("email"); seen.push(v); });
    expect(seen).toEqual(["new@acme.com"]);
  });
  it("keeps a way back on this site", () => { expect(next("/invite?token=ab#x")).toBe("/invite?token=ab#x"); });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "/a/..//evil.example", "/auth/login", "javascript:alert(1)"])("refuses %s as a way back", (value) => { expect(next(value)).toBeNull(); });
});
