import {
  type Ref,
  createContext,
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  type AriaAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";
import { cx } from "./cx";

interface FieldContextValue {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldProps {
  label: ReactNode;
  /** A hint under the control. */
  help?: ReactNode;
  /** Replaces the hint and marks the control invalid. */
  error?: ReactNode;
  required?: boolean;
  className?: string;
  /** One Input, Select or Textarea: it is wired to the label, the hint and the error. */
  children: ReactNode;
}

export function Field({ label, help, error, required = false, className, children }: FieldProps) {
  const id = useId();
  const invalid = Boolean(error);
  const message = invalid ? error : help;
  const messageId = `${id}-message`;

  return (
    <FieldContext.Provider value={{ id, describedBy: message ? messageId : undefined, invalid, required }}>
      <div className={cx("tp-field", invalid && "tp-field--invalid", className)}>
        <label className="tp-field__label" htmlFor={id}>
          {label}
          {required && (
            <span className="tp-req" aria-hidden="true">
              *
            </span>
          )}
        </label>
        {children}
        {message && (
          // An error is announced when it appears (WCAG 4.1.3); a hint is read with the control (aria-describedby).
          <p id={messageId} className="tp-field__help" role={invalid ? "alert" : undefined}>
            {message}
          </p>
        )}
      </div>
    </FieldContext.Provider>
  );
}

interface ControlProps extends AriaAttributes {
  id?: string;
  required?: boolean;
}

/** Inside a Field, the control takes the Field's id, description, validity and required flag. */
export function useFieldControl<P extends ControlProps>(props: P): P {
  const field = useContext(FieldContext);
  if (!field) return props;
  return {
    ...props,
    id: props.id ?? field.id,
    required: props.required ?? field.required,
    "aria-describedby": cx(field.describedBy, props["aria-describedby"]) || undefined,
    "aria-invalid": field.invalid || props["aria-invalid"] || undefined,
  };
}

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** The search look, with a magnifier on the leading side. */
  search?: boolean;
  /** To focus the field from outside (a keyboard shortcut). */
  ref?: Ref<HTMLInputElement>;
}

export function Input({ search = false, className, ...rest }: InputProps) {
  return <input className={cx("tp-input", search && "tp-input--search", className)} {...useFieldControl(rest)} />;
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grows with its text up to this many pixels, then scrolls (a chat composer starts at `rows` and grows). */
  growTo?: number;
}

export function Textarea({ growTo, className, ...rest }: TextareaProps) {
  const control = useFieldControl(rest);
  const ref = useRef<HTMLTextAreaElement>(null);
  const { value } = control;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !growTo) return;
    element.style.height = "auto";
    // jsdom has no layout: scrollHeight is 0 there, and the rows attribute keeps the size.
    if (element.scrollHeight > 0) element.style.height = `${Math.min(element.scrollHeight, growTo)}px`;
    element.style.overflowY = element.scrollHeight > growTo ? "auto" : "hidden";
  }, [growTo, value]);
  return (
    <textarea ref={ref} className={cx("tp-textarea", Boolean(growTo) && "tp-textarea--grow", className)} {...control} />
  );
}
