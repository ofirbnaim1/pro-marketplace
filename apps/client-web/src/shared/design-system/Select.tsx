import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type AriaAttributes,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { cx } from "./cx";
import { useFieldControl } from "./Field";
import { Icon } from "./Icon";

/** What `onChange` receives: the chosen value, shaped like a native select's event so call sites read `event.target.value`. */
export interface SelectChange {
  target: { value: string };
  currentTarget: { value: string };
}

export interface SelectProps extends AriaAttributes {
  value: string;
  onChange?: (event: SelectChange) => void;
  /** `<option value="…" disabled>label</option>` elements, plain or mapped. */
  children: ReactNode;
  id?: string;
  /** When set, the choice is also written to a hidden input, so a surrounding form submits it. */
  name?: string;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
}

interface Item {
  value: string;
  label: string;
  disabled: boolean;
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function collect(children: ReactNode, into: Item[]) {
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === Fragment) {
      collect((child as ReactElement<{ children?: ReactNode }>).props.children, into);
      return;
    }
    const option = child as ReactElement<{ value?: string | number; disabled?: boolean; children?: ReactNode }>;
    const label = textOf(option.props.children);
    into.push({
      value: option.props.value === undefined ? label : String(option.props.value),
      label,
      disabled: Boolean(option.props.disabled),
    });
  });
}

/**
 * The app's one dropdown (task: a single select pattern). A button that opens a listbox in the cream panel of the menus,
 * styled like the pill fields. WAI-ARIA select-only combobox: focus stays on the button; ArrowUp/ArrowDown (or Home and
 * End) move the highlighted option (`aria-activedescendant`), Enter or Space choose it, Escape closes, and typing letters
 * jumps to the next option that starts with them. It takes native `<option>` children so a call site reads as before.
 */
export function Select(props: SelectProps) {
  const { value, onChange, children, name, required, disabled, className, style, ...rest } = useFieldControl(props);
  const items = useMemo(() => {
    const found: Item[] = [];
    collect(children, found);
    return found;
  }, [children]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const anchor = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const listId = useId();
  const optionId = (index: number) => `${listId}-${index}`;

  const selected = items.findIndex((item) => item.value === value);
  const shown = items[selected] ?? items[0];
  const enabled = items.flatMap((item, index) => (item.disabled ? [] : [index]));

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!anchor.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optionId(active))?.scrollIntoView?.({ block: "nearest" });
    // optionId is derived from listId, which never changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  function openList() {
    if (disabled) return;
    setActive(enabled.includes(selected) ? selected : (enabled[0] ?? -1));
    setOpen(true);
  }

  function choose(index: number) {
    const item = items[index];
    if (!item || item.disabled) return;
    setOpen(false);
    trigger.current?.focus();
    if (item.value !== value) onChange?.({ target: { value: item.value }, currentTarget: { value: item.value } });
  }

  function move(to: number | undefined) {
    if (to !== undefined) setActive(to);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const position = enabled.indexOf(active);
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        if (!open) {
          openList();
          return;
        }
        const step = event.key === "ArrowDown" ? 1 : -1;
        move(enabled[(position + step + enabled.length) % enabled.length]);
        return;
      }
      case "Home":
      case "End":
        if (!open) return;
        event.preventDefault();
        move(event.key === "Home" ? enabled[0] : enabled[enabled.length - 1]);
        return;
      case "Enter":
      case " ":
        event.preventDefault();
        if (open) choose(active);
        else openList();
        return;
      case "Escape":
        if (open) {
          event.preventDefault();
          setOpen(false);
        }
        return;
      case "Tab":
        setOpen(false);
        return;
      default:
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        event.preventDefault();
        typeahead(event.key);
    }
  }

  function typeahead(letter: string) {
    const now = Date.now();
    const state = typed.current;
    state.text = now - state.at > 600 ? letter : state.text + letter;
    state.at = now;
    const needle = state.text.toLocaleLowerCase();
    const from = Math.max(enabled.indexOf(open ? active : selected), 0);
    // A single repeated letter cycles; a longer word searches from the current option.
    const order = [...enabled.slice(from + (needle.length === 1 ? 1 : 0)), ...enabled.slice(0, from + 1)];
    const hit = order.find((index) => items[index]!.label.toLocaleLowerCase().startsWith(needle));
    if (hit === undefined) return;
    if (open) setActive(hit);
    else if (items[hit]!.value !== value) {
      const item = items[hit]!;
      onChange?.({ target: { value: item.value }, currentTarget: { value: item.value } });
    }
  }

  return (
    <div ref={anchor} className="tp-field__control">
      <button
        {...rest}
        ref={trigger}
        type="button"
        role="combobox"
        className={cx("tp-select", className)}
        style={style}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open && active >= 0 ? optionId(active) : undefined}
        aria-required={required || undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKeyDown}
      >
        <span className={cx("tp-select__value", shown?.disabled && "tp-select__value--placeholder")}>
          {shown?.label}
        </span>
        <Icon name="chevron-down" className="tp-select__chevron" />
      </button>
      {name && <input type="hidden" name={name} value={value} />}
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label={rest["aria-label"]}
          className="tp-popover tp-menu tp-listbox tp-select__list"
        >
          {items.map((item, index) => (
            // Keyboard use stays on the combobox (aria-activedescendant); the options are pointer targets only.
            // eslint-disable-next-line jsx-a11y/click-events-have-key-events
            <div
              key={`${item.value}-${index}`}
              id={optionId(index)}
              role="option"
              tabIndex={-1}
              aria-selected={index === selected}
              aria-disabled={item.disabled || undefined}
              data-value={item.value}
              data-active={index === active || undefined}
              className="tp-menu__item tp-select__option"
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => !item.disabled && setActive(index)}
              onClick={() => choose(index)}
            >
              <span>{item.label}</span>
              {index === selected && <Icon name="check" />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
