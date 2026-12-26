import { activeMemberships, useAccount } from "../../account/account";
import { DropdownMenu, Icon } from "../../shared/design-system";
import type { Studio } from "./studio";
import { chooseStudio } from "./studioChoice";
import styles from "./member.module.css";

/**
 * The business switcher, for a member of two or more businesses (docs/35 W-5): the business's name opens the list of
 * businesses, and the choice stays on this device. A member of one business sees the name only.
 */
export function StudioSwitcher({ studio }: { studio: Studio }) {
  const memberships = useSwitchableStudios();
  if (!memberships) return null;
  return (
    <DropdownMenu
      label={studio.name}
      variant="ghost"
      size="sm"
      className={styles.switcher}
      items={memberships.map(({ organization }) => ({
        label: organization.displayName,
        icon: organization.id === studio.id ? "check" : undefined,
        onSelect: () => chooseStudio(organization.id),
      }))}
    >
      <span className="tp-sr-only">, החלפת עסק</span>
      <Icon name="chevron-down" />
    </DropdownMenu>
  );
}

/** The member's studios when the switcher shows; null when it does not. */
export function useSwitchableStudios() {
  const memberships = activeMemberships(useAccount());
  return memberships.length < 2 ? null : memberships;
}
