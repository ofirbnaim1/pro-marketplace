import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Field, Select } from "./index";

function Role({ onChange = () => {}, initial = "staff" }: { onChange?: (value: string) => void; initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <div dir="rtl">
      <Field label="תפקיד">
        <Select
          name="role"
          value={value}
          onChange={(event) => {
            onChange(event.target.value);
            setValue(event.target.value);
          }}
        >
          <option value="admin">מנהל/ת</option>
          <option value="staff">איש/ת צוות</option>
          <option value="viewer" disabled>
            צופה
          </option>
          <option value="owner">בעלים</option>
        </Select>
      </Field>
      <button type="button">הבא</button>
    </div>
  );
}

describe("Select", () => {
  it("is a combobox named by its Field and shows the chosen option", () => {
    render(<Role />);
    const select = screen.getByRole("combobox", { name: "תפקיד" });
    expect(select).toHaveTextContent("איש/ת צוות");
    expect(select).toHaveAttribute("aria-expanded", "false");
  });

  it("opens on click and chooses an option with the mouse", async () => {
    const onChange = vi.fn();
    render(<Role onChange={onChange} />);
    await userEvent.click(screen.getByRole("combobox", { name: "תפקיד" }));
    expect(screen.getByRole("combobox", { name: "תפקיד" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByRole("option")).toHaveLength(4);
    await userEvent.click(screen.getByRole("option", { name: "בעלים" }));
    expect(onChange).toHaveBeenCalledWith("owner");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "תפקיד" })).toHaveTextContent("בעלים");
  });

  it("moves with the arrows over enabled options, chooses with Enter and closes with Escape", async () => {
    const onChange = vi.fn();
    render(<Role onChange={onChange} />);
    const select = screen.getByRole("combobox", { name: "תפקיד" });
    select.focus();
    await userEvent.keyboard("{ArrowDown}");
    const staff = screen.getByRole("option", { name: "איש/ת צוות" });
    expect(select).toHaveAttribute("aria-activedescendant", staff.id);
    await userEvent.keyboard("{ArrowDown}");
    // The disabled "צופה" is skipped.
    expect(select).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "בעלים" }).id);
    await userEvent.keyboard("{Enter}");
    expect(onChange).toHaveBeenCalledWith("owner");
    expect(select).toHaveFocus();

    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(select).toHaveFocus();
  });

  it("jumps to the option that starts with the typed letters", async () => {
    render(<Role initial="admin" />);
    const select = screen.getByRole("combobox", { name: "תפקיד" });
    select.focus();
    await userEvent.keyboard("{ArrowDown}בע");
    expect(select).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "בעלים" }).id);
  });

  it("closes when the person tabs away or clicks outside, and keeps a hidden value for a form", async () => {
    const { container } = render(<Role />);
    const select = screen.getByRole("combobox", { name: "תפקיד" });
    expect(container.querySelector('input[type="hidden"][name="role"]')).toHaveValue("staff");
    await userEvent.click(select);
    await userEvent.tab();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    await userEvent.click(select);
    await userEvent.click(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });
});
