import { screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";

/**
 * Chooses an option of the design system's Select the way a person does: open the combobox, click the option.
 * `option` is the option's Hebrew label, or the value it carries (`data-value`) when a test knows only that.
 */
export async function chooseOption(user: Pick<UserEvent, "click">, combobox: HTMLElement, option: string | RegExp) {
  await user.click(combobox);
  const list = await screen.findByRole("listbox");
  const byLabel = within(list).queryAllByRole("option", { name: option });
  const found =
    byLabel[0] ??
    within(list)
      .getAllByRole("option")
      .find((element) => element.getAttribute("data-value") === option);
  if (!found) throw new Error(`No option "${String(option)}" in the list`);
  await user.click(found);
}
