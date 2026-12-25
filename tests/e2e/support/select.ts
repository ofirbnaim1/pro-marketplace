import type { Locator } from "@playwright/test";

/** Chooses an option of the design system's Select: open the combobox, click the option by its label. */
export async function chooseOption(combobox: Locator, label: string) {
  await combobox.click();
  await combobox.page().getByRole("option", { name: label, exact: true }).click();
}
