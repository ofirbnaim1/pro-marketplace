import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { BackHeader } from "./index";

describe("BackHeader", () => {
  it("puts the back button first, then the title, and calls back", async () => {
    const onBack = vi.fn();
    render(
      <div dir="rtl">
        <BackHeader label="חזרה להפניות שלי" onBack={onBack}>
          <h1>מיזוג השרון</h1>
        </BackHeader>
      </div>,
    );
    const back = screen.getByRole("button", { name: "חזרה להפניות שלי" });
    const title = screen.getByRole("heading", { level: 1, name: "מיזוג השרון" });
    // The button comes before the title in the document, so it sits at the start (right in Hebrew).
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(back);
    expect(onBack).toHaveBeenCalledOnce();
  });
});
