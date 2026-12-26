// Photos in an inquiry's chat in the console (task INQ-2, docs/56 section 1.2): picking up to N photos before an answer,
// their previews, and a photo in the thread with a full-size viewer. The same component as the customer app.
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button, Dialog, Icon, IconButton } from "../../shared/design-system";
import styles from "./inquiries.module.css";

export const photoTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export const maxPhotoBytes = 8 * 1024 * 1024;

/** Why a file can't be attached, in Hebrew, or null when it can. */
export function photoProblem(file: File): string | null {
  if (!(photoTypes as readonly string[]).includes(file.type)) return "אפשר לצרף תמונות JPEG, PNG או WebP בלבד.";
  if (file.size < 1) return "הקובץ ריק. בחרו תמונה אחרת.";
  if (file.size > maxPhotoBytes) return "התמונה גדולה מדי. הגודל המרבי הוא 8MB.";
  return null;
}

/**
 * The photos chosen for the next send: a button that opens the phone's camera roll or the computer's files, and a row
 * of previews, each with a remove button. At most `max`; extra files are left out with a note.
 */
export function PhotoPicker({
  files,
  onChange,
  max,
  disabled,
  label = "הוספת תמונות",
}: {
  files: File[];
  onChange: (files: File[]) => void;
  max: number;
  disabled?: boolean;
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [note, setNote] = useState<string | null>(null);
  // Local previews; nothing leaves the device until the send.
  const previews = useMemo(
    () => files.map((file, index) => ({ file, key: `${index}-${file.name}-${file.size}`, url: objectUrl(file) })),
    [files],
  );
  useEffect(() => () => previews.forEach((p) => p.url && URL.revokeObjectURL(p.url)), [previews]);

  const add = (chosen: FileList | null) => {
    if (!chosen) return;
    const next = [...files];
    let problem: string | null = null;
    for (const file of Array.from(chosen)) {
      const wrong = photoProblem(file);
      if (wrong) problem = wrong;
      else if (next.length >= max) problem = `אפשר לצרף עד ${max} תמונות בכל שליחה.`;
      else next.push(file);
    }
    setNote(problem);
    onChange(next);
    if (input.current) input.current.value = "";
  };

  return (
    <div className={styles.photoPicker}>
      <input
        ref={input}
        type="file"
        accept={photoTypes.join(",")}
        multiple
        className="tp-sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => add(event.target.files)}
      />
      <Button
        type="button"
        variant="secondary"
        size="sm"
        icon="camera"
        disabled={disabled || files.length >= max}
        aria-describedby={hintId}
        onClick={() => input.current?.click()}
      >
        {label}
      </Button>
      <span id={hintId} className="tp-caption tp-muted">
        עד {max} תמונות (JPEG, PNG או WebP). הן יוצגו רק ללקוח של הפנייה.
      </span>
      {note && (
        <p className={`tp-caption ${styles.photoNote}`} role="status">
          {note}
        </p>
      )}
      {previews.length > 0 && (
        <ul className={styles.photoPreviews} aria-label="תמונות שיישלחו">
          {previews.map((preview, index) => (
            <li key={preview.key} className={styles.photoPreview}>
              {preview.url ? <img src={preview.url} alt={`תמונה ${index + 1} לשליחה`} /> : <span>{index + 1}</span>}
              <IconButton
                icon="close"
                size="sm"
                label={`הסרת תמונה ${index + 1}`}
                disabled={disabled}
                onClick={() => onChange(files.filter((_, at) => at !== index))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function objectUrl(file: File): string | null {
  return typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : null;
}

/** A photo in the thread: the thumbnail, which opens the full-size photo in a dialog. */
export function MessagePhoto({
  thumbnailUrl,
  url,
  title,
}: {
  thumbnailUrl: string | null;
  url: string;
  title: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles.photoButton}
        onClick={() => setOpen(true)}
        aria-label={`פתיחה בגודל מלא: ${title}`}
      >
        <img className={styles.photo} src={thumbnailUrl ?? url} alt="" loading="lazy" />
      </button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        actions={
          <>
            <a className="tp-btn tp-btn--ghost" href={url} target="_blank" rel="noreferrer">
              <Icon name="image" />
              פתיחה בגודל מלא
            </a>
            <Button onClick={() => setOpen(false)}>סגירה</Button>
          </>
        }
      >
        <img className={styles.viewerPhoto} src={url} alt={title} />
      </Dialog>
    </>
  );
}
