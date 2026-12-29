import { useState } from "react";
import { describe, expect, it } from "vitest";
import { fireEvent, screen } from "@testing-library/react";
import { renderWithMantine } from "@/test-utils";
import { secretNeeds } from "@/lib/secret-needs";
import { NewSecret } from "./NewSecret";

const met = (value: string, asks?: Parameters<typeof secretNeeds>[1]) => secretNeeds(value, asks).map((n) => n.met);

describe("what a new password or passphrase needs", () => {
  it("nothing is met before typing starts, not even two empty fields", () => {
    expect(met("", { unlike: { value: "", name: "password" }, again: "" })).toEqual([false, false, false]);
  });

  it("counts at both edges, as the server does", () => {
    expect([11, 12, 128, 129].map((n) => met("x".repeat(n), { max: 128 })[0])).toEqual([false, true, true, false]);
    expect([15, 16, 500].map((n) => met("x".repeat(n), { min: 16 })[0])).toEqual([false, true, true]);
  });

  it("only lists what the form asks for", () => {
    expect(secretNeeds("").map((n) => n.text)).toEqual(["At least 12 characters"]);
    expect(met("same-secret-123", { unlike: { value: "same-secret-123", name: "password" }, again: "same-secret-12" })).toEqual([true, false, false]);
  });

  it("follows the typing and says it in words too", () => {
    function Form() {
      const [value, setValue] = useState("");
      return <NewSecret label="Password" needs={secretNeeds(value)} value={value} onChange={(e) => setValue(e.currentTarget.value)} />;
    }
    renderWithMantine(<Form />);
    expect(screen.getByRole("listitem").textContent).toBe("At least 12 characters: not yet");
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "long enough now" } });
    expect(screen.getByRole("listitem").textContent).toBe("At least 12 characters: done");
    expect(screen.getByRole("status").textContent).toBe("It has everything it needs.");
  });
});
