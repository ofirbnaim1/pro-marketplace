import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "../../api/errors";
import {
  Banner,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  Chip,
  Dialog,
  EmptyState,
  Field,
  Icon,
  IconButton,
  Input,
  Skeleton,
  Textarea,
  Toggle,
  useToast,
} from "../../shared/design-system";
import { useUploadPicture } from "../console/media";
import { useStudio } from "../console/studio";
import styles from "./business.module.css";
import {
  gapText,
  limits,
  priceText,
  publicPageUrl,
  useArrangePictures,
  useBusinessPictures,
  useOrganization,
  useReferenceData,
  useRemoveBusinessPicture,
  useRenameBusiness,
  useSavePage,
  useSetCities,
  useResumeListing,
  useSetPublished,
  useSetTrades,
  type BusinessPage,
  type BusinessPicture,
  type ListingGap,
} from "./businessPage";

/** The page's own fields as PUT /business/page replaces them: every save sends all three. */
function pageBody(page: BusinessPage) {
  return {
    about: page.about,
    yearsInBusiness: page.yearsInBusiness,
    priceLines: page.priceLines.map(({ label, priceFromIls, priceToIls }) => ({ label, priceFromIls, priceToIls })),
  };
}

/** Whole shekels from a field: empty is none, anything else must be a whole number in range. */
function parsePrice(text: string): number | null | "invalid" {
  const value = text.trim().replace(/[,₪\s]/g, "");
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return "invalid";
  const number = Number(value);
  return number > limits.price ? "invalid" : number;
}

interface SectionProps {
  page: BusinessPage;
  /** After a successful save, e.g. to move on to the next onboarding step. */
  onSaved?: () => void;
  /** Hides the section's own heading where the step already names it. */
  bare?: boolean;
}

function SectionHead({ id, title, hint, bare }: { id: string; title: string; hint?: string; bare?: boolean }) {
  if (bare) return null;
  return (
    <div className="tp-stack" style={{ gap: 4 }}>
      <h2 id={id}>{title}</h2>
      {hint && <p className="tp-caption tp-muted">{hint}</p>}
    </div>
  );
}

// ------------------------------------------------------------------ Details

export function DetailsSection({ page, onSaved, bare }: SectionProps) {
  const toast = useToast();
  const headingId = useId();
  const organization = useOrganization();
  const rename = useRenameBusiness();
  const save = useSavePage();
  const [name, setName] = useState(page.displayName);
  const [about, setAbout] = useState(page.about ?? "");
  const [years, setYears] = useState(page.yearsInBusiness?.toString() ?? "");
  const [submitted, setSubmitted] = useState(false);

  const trimmedName = name.trim();
  const nameError = trimmedName.length < 2 ? "שם של 2 תווים לפחות" : trimmedName.length > 100 ? "עד 100 תווים" : null;
  const yearsValue = years.trim() === "" ? null : Number(years);
  const yearsError =
    yearsValue !== null && (!Number.isInteger(yearsValue) || yearsValue < 0 || yearsValue > limits.years)
      ? "מספר שלם בין 0 ל־80"
      : null;
  const aboutError = about.trim().length > limits.about ? `עד ${limits.about} תווים` : null;
  const nameChanged = trimmedName !== page.displayName;
  const pageChanged = (about.trim() || null) !== page.about || yearsValue !== page.yearsInBusiness;
  const busy = rename.isPending || save.isPending;
  const failure = rename.error ?? save.error;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (nameError || yearsError || aboutError) return;
    if (!nameChanged && !pageChanged) {
      onSaved?.();
      return;
    }
    try {
      if (nameChanged) {
        const version = organization.data?.version;
        if (!version) return;
        await rename.mutateAsync({ displayName: trimmedName, version });
      }
      if (pageChanged) {
        await save.mutateAsync({
          ...pageBody(page),
          about: about.trim() || null,
          yearsInBusiness: yearsValue,
          version: page.version,
        });
      }
      toast.show({ tone: "success", icon: "check", message: "הפרטים נשמרו" });
      onSaved?.();
    } catch {
      // Shown below from the mutation's error.
    }
  };

  return (
    <Card as="section" aria-labelledby={bare ? undefined : headingId} aria-label={bare ? "פרטי העסק" : undefined}>
      <form className="tp-stack" onSubmit={(event) => void submit(event)} noValidate>
        <SectionHead id={headingId} title="פרטי העסק" hint="מה שלקוחות קוראים בראש הדף" bare={bare} />
        <Field label="שם העסק" required error={submitted ? nameError : undefined}>
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={100}
            autoComplete="organization"
          />
        </Field>
        <Field
          label="על העסק"
          help={`ספרו במה אתם מתמחים, איך אתם עובדים ומה מייחד אתכם. ${about.trim().length} / ${limits.about}`}
          error={submitted ? aboutError : undefined}
        >
          <Textarea
            value={about}
            onChange={(event) => setAbout(event.target.value)}
            rows={6}
            maxLength={limits.about + 50}
          />
        </Field>
        <Field label="שנות ניסיון" help="לא חובה" error={submitted ? yearsError : undefined}>
          <Input
            value={years}
            onChange={(event) => setYears(event.target.value)}
            inputMode="numeric"
            dir="ltr"
            className={styles.short}
            maxLength={2}
          />
        </Field>
        {failure && (
          <Banner tone="danger" icon="info">
            {errorMessage(failure, "לא הצלחנו לשמור. נסו שוב.")}
          </Banner>
        )}
        <div>
          <Button type="submit" loading={busy} disabled={!organization.data && nameChanged}>
            {onSaved ? "שמירה והמשך" : "שמירת הפרטים"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ Trades and cities

export function AreasSection({ page, onSaved, bare }: SectionProps) {
  const toast = useToast();
  const headingId = useId();
  const { trades, cities } = useReferenceData();
  const setTrades = useSetTrades();
  const setCities = useSetCities();
  const [tradeIds, setTradeIds] = useState(() => page.trades.map((t) => t.id));
  const [cityIds, setCityIds] = useState(() => page.cities.map((c) => c.id));
  const [submitted, setSubmitted] = useState(false);

  const same = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id));
  const tradesChanged = !same(
    tradeIds,
    page.trades.map((t) => t.id),
  );
  const citiesChanged = !same(
    cityIds,
    page.cities.map((c) => c.id),
  );
  const failure = setTrades.error ?? setCities.error;

  const toggle = (list: string[], id: string, on: boolean) => (on ? [...list, id] : list.filter((x) => x !== id));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (tradeIds.length === 0 || cityIds.length === 0) return;
    try {
      if (tradesChanged) await setTrades.mutateAsync(tradeIds);
      if (citiesChanged) await setCities.mutateAsync(cityIds);
      if (tradesChanged || citiesChanged)
        toast.show({ tone: "success", icon: "check", message: "התחומים והערים נשמרו" });
      onSaved?.();
    } catch {
      // Shown below.
    }
  };

  if (trades.isError || cities.isError) {
    return (
      <Banner tone="danger" icon="info">
        {errorMessage(trades.error ?? cities.error, "לא הצלחנו לטעון את רשימת התחומים והערים. נסו שוב.")}
      </Banner>
    );
  }
  if (!trades.data || !cities.data) return <Skeleton height={220} />;

  // Cities by area, in the reference order (the launch area first).
  const areas = [...new Set(cities.data.items.map((c) => c.area))];

  return (
    <Card as="section" aria-labelledby={bare ? undefined : headingId} aria-label={bare ? "תחומים וערים" : undefined}>
      <form className="tp-stack" onSubmit={(event) => void submit(event)} noValidate>
        <SectionHead id={headingId} title="תחומים וערים" hint="הלקוחות מחפשים לפי תחום ועיר" bare={bare} />
        <fieldset className={styles.choices}>
          <legend className="tp-field__label">
            תחומים <span className="tp-caption tp-muted">(עד {limits.trades})</span>
          </legend>
          <div className={styles.choiceGrid}>
            {trades.data.items.map((trade) => {
              const on = tradeIds.includes(trade.id);
              return (
                <Checkbox
                  key={trade.id}
                  label={trade.licensed ? `${trade.name} (דורש רישיון)` : trade.name}
                  checked={on}
                  disabled={!on && tradeIds.length >= limits.trades}
                  onChange={(event) => setTradeIds((list) => toggle(list, trade.id, event.target.checked))}
                />
              );
            })}
          </div>
          {submitted && tradeIds.length === 0 && <p className={styles.error}>בחרו לפחות תחום אחד.</p>}
        </fieldset>
        {areas.map((area) => (
          <fieldset key={area} className={styles.choices}>
            <legend className="tp-field__label">{areas.length > 1 ? `ערים (${area})` : "ערים שבהן אתם עובדים"}</legend>
            <div className={styles.choiceGrid}>
              {cities.data.items
                .filter((city) => city.area === area)
                .map((city) => {
                  const on = cityIds.includes(city.id);
                  return (
                    <Checkbox
                      key={city.id}
                      label={city.name}
                      checked={on}
                      disabled={!on && cityIds.length >= limits.cities}
                      onChange={(event) => setCityIds((list) => toggle(list, city.id, event.target.checked))}
                    />
                  );
                })}
            </div>
          </fieldset>
        ))}
        {submitted && cityIds.length === 0 && <p className={styles.error}>בחרו לפחות עיר אחת.</p>}
        {failure && (
          <Banner tone="danger" icon="info">
            {errorMessage(failure, "לא הצלחנו לשמור. נסו שוב.")}
          </Banner>
        )}
        <div>
          <Button type="submit" loading={setTrades.isPending || setCities.isPending}>
            {onSaved ? "שמירה והמשך" : "שמירת התחומים והערים"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ Price lines

interface DraftLine {
  key: string;
  label: string;
  from: string;
  to: string;
}

let lineCounter = 0;
const newKey = () => `line-${++lineCounter}`;

function lineErrors(line: DraftLine): { label?: string; from?: string; to?: string } {
  const errors: { label?: string; from?: string; to?: string } = {};
  const label = line.label.trim();
  if (!label) errors.label = "כתבו מה כלול";
  else if (label.length > limits.label) errors.label = `עד ${limits.label} תווים`;
  const from = parsePrice(line.from);
  const to = parsePrice(line.to);
  if (from === "invalid") errors.from = "מספר שלם בש״ח";
  if (to === "invalid") errors.to = "מספר שלם בש״ח";
  if (typeof from === "number" && typeof to === "number" && from > to) errors.to = "גבוה מהמחיר ההתחלתי";
  return errors;
}

export function PricesSection({ page, onSaved, bare }: SectionProps) {
  const toast = useToast();
  const headingId = useId();
  const save = useSavePage();
  const [lines, setLines] = useState<DraftLine[]>(() =>
    page.priceLines.map((line) => ({
      key: newKey(),
      label: line.label,
      from: line.priceFromIls?.toString() ?? "",
      to: line.priceToIls?.toString() ?? "",
    })),
  );
  const [submitted, setSubmitted] = useState(false);
  const list = useRef<HTMLOListElement | null>(null);
  // Set by "add a line": once the new line is drawn, its label takes focus.
  const focusNew = useRef(false);

  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    list.current?.querySelector<HTMLInputElement>("li:last-child input")?.focus();
  }, [lines.length]);

  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((all) => all.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  const move = (index: number, by: -1 | 1) =>
    setLines((all) => {
      const next = [...all];
      const [line] = next.splice(index, 1);
      next.splice(index + by, 0, line!);
      return next;
    });
  const add = () => {
    setLines((all) => [...all, { key: newKey(), label: "", from: "", to: "" }]);
    focusNew.current = true;
  };

  const invalid = lines.some((line) => Object.keys(lineErrors(line)).length > 0);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSubmitted(true);
    if (invalid) return;
    const priceLines = lines.map((line) => ({
      label: line.label.trim(),
      priceFromIls: parsePrice(line.from) as number | null,
      priceToIls: parsePrice(line.to) as number | null,
    }));
    try {
      await save.mutateAsync({ ...pageBody(page), priceLines, version: page.version });
      toast.show({ tone: "success", icon: "check", message: "המחירון נשמר" });
      onSaved?.();
    } catch {
      // Shown below.
    }
  };

  return (
    <Card as="section" aria-labelledby={bare ? undefined : headingId} aria-label={bare ? "מחירון" : undefined}>
      <form className="tp-stack" onSubmit={(event) => void submit(event)} noValidate>
        <SectionHead
          id={headingId}
          title="מחירון"
          hint="מחירים בש״ח כולל מע״מ. בלי מחיר: ״לפי הצעת מחיר״. מחיר התחלתי בלבד: ״החל מ־״."
          bare={bare}
        />
        {lines.length === 0 ? (
          <p className="tp-muted">עוד אין שורות מחיר. לקוחות פונים יותר כשהמחיר ידוע מראש.</p>
        ) : (
          <ol ref={list} className={styles.lines} aria-label="שורות המחיר">
            {lines.map((line, index) => {
              const errors = submitted ? lineErrors(line) : {};
              const name = line.label.trim() || `שורה ${index + 1}`;
              return (
                <li key={line.key} className={styles.line} aria-label={name}>
                  <Field label="מה כלול" error={errors.label} className={styles.lineLabel}>
                    <Input
                      value={line.label}
                      onChange={(event) => update(line.key, { label: event.target.value })}
                      maxLength={limits.label}
                      placeholder="למשל: התקנת מזגן עילי"
                    />
                  </Field>
                  <Field label="מחיר התחלתי (₪)" error={errors.from} className={styles.linePrice}>
                    <Input
                      value={line.from}
                      onChange={(event) => update(line.key, { from: event.target.value })}
                      inputMode="numeric"
                      dir="ltr"
                    />
                  </Field>
                  <Field label="מחיר עד (₪)" error={errors.to} className={styles.linePrice}>
                    <Input
                      value={line.to}
                      onChange={(event) => update(line.key, { to: event.target.value })}
                      inputMode="numeric"
                      dir="ltr"
                    />
                  </Field>
                  <div className={styles.lineActions}>
                    <IconButton
                      icon="arrow-up"
                      size="sm"
                      label={`העברת ${name} למעלה`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      size="sm"
                      label={`העברת ${name} למטה`}
                      disabled={index === lines.length - 1}
                      onClick={() => move(index, 1)}
                    />
                    <IconButton
                      icon="close"
                      size="sm"
                      label={`מחיקת ${name}`}
                      onClick={() => setLines((all) => all.filter((x) => x.key !== line.key))}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <div>
          <Button
            type="button"
            variant="secondary"
            icon="plus"
            onClick={add}
            disabled={lines.length >= limits.priceLines}
          >
            הוספת שורת מחיר
          </Button>
        </div>
        {save.error && (
          <Banner tone="danger" icon="info">
            {errorMessage(save.error, "לא הצלחנו לשמור את המחירון. נסו שוב.")}
          </Banner>
        )}
        <div>
          <Button type="submit" loading={save.isPending}>
            {onSaved ? "שמירה והמשך" : "שמירת המחירון"}
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ------------------------------------------------------------------ Pictures of work

const accepted = ["image/jpeg", "image/png", "image/webp"];
const maxBytes = 8 * 1024 * 1024;

interface DraftPicture {
  mediaId: string;
  caption: string;
  smallUrl: string | null;
}

function toDraft(items: BusinessPicture[]): DraftPicture[] {
  return items.map((p) => ({ mediaId: p.mediaId, caption: p.caption ?? "", smallUrl: p.smallUrl }));
}

export function PicturesSection({ onSaved, bare }: Omit<SectionProps, "page"> & { page?: BusinessPage }) {
  const toast = useToast();
  const headingId = useId();
  const { organizationId } = useStudio();
  const pictures = useBusinessPictures();
  const upload = useUploadPicture();
  const arrange = useArrangePictures();
  const remove = useRemoveBusinessPicture();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<DraftPicture[] | null>(null);
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<DraftPicture | null>(null);

  if (pictures.isError) {
    return (
      <Banner tone="danger" icon="info">
        {errorMessage(pictures.error, "לא הצלחנו לטעון את התמונות. נסו שוב.")}
      </Banner>
    );
  }
  if (!pictures.data) return <Skeleton height={220} />;

  const server = toDraft(pictures.data.items);
  const items = draft ?? server;
  const dirty =
    draft !== null &&
    (draft.length !== server.length ||
      draft.some((p, i) => p.mediaId !== server[i]?.mediaId || p.caption.trim() !== server[i]?.caption.trim()));
  const max = pictures.data.maxPictures;
  const room = max - items.length;
  const captionTooLong = items.some((p) => p.caption.trim().length > limits.caption);

  const edit = (next: DraftPicture[]) => setDraft(next);
  const move = (index: number, by: -1 | 1) => {
    const next = [...items];
    const [picture] = next.splice(index, 1);
    next.splice(index + by, 0, picture!);
    edit(next);
  };

  const choose = async (files: FileList | null) => {
    const list = Array.from(files ?? []);
    if (input.current) input.current.value = "";
    if (list.length === 0) return;
    const wrong = list.find((file) => !accepted.includes(file.type));
    if (wrong) return setProblem("אפשר להעלות תמונות JPEG, PNG או WebP.");
    if (list.some((file) => file.size > maxBytes)) return setProblem("תמונה גדולה מדי. אפשר עד 8 מגה לתמונה.");
    if (list.length > room) return setProblem(`אפשר להוסיף עוד ${room} תמונות לכל היותר.`);
    setProblem(null);
    setUploading({ done: 0, total: list.length });
    try {
      for (const [index, file] of list.entries()) {
        await upload.mutateAsync({ purpose: "business_picture", ownerId: organizationId, file });
        setUploading({ done: index + 1, total: list.length });
      }
      toast.show({
        tone: "success",
        icon: "check",
        message: list.length === 1 ? "התמונה נוספה" : `${list.length} תמונות נוספו`,
      });
    } catch (error) {
      setProblem(errorMessage(error, "לא הצלחנו להעלות את התמונה. נסו שוב."));
    } finally {
      setUploading(null);
    }
  };

  const save = async () => {
    if (captionTooLong) return;
    try {
      await arrange.mutateAsync(items.map((p) => ({ mediaId: p.mediaId, caption: p.caption.trim() || null })));
      setDraft(null);
      toast.show({ tone: "success", icon: "check", message: "הסדר והכיתובים נשמרו" });
    } catch {
      // Shown below.
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    try {
      await remove.mutateAsync(removing.mediaId);
      setDraft((current) => current?.filter((p) => p.mediaId !== removing.mediaId) ?? null);
      setRemoving(null);
      toast.show({ tone: "success", icon: "check", message: "התמונה נמחקה" });
    } catch {
      // Shown in the dialog.
    }
  };

  return (
    <Card as="section" aria-labelledby={bare ? undefined : headingId} aria-label={bare ? "תמונות עבודה" : undefined}>
      <div className="tp-stack">
        <SectionHead
          id={headingId}
          title="תמונות עבודה"
          hint={`עד ${max} תמונות. הראשונה היא תמונת השער בתוצאות החיפוש.`}
          bare={bare}
        />
        {items.length === 0 ? (
          <EmptyState title="עוד אין תמונות" icon="camera">
            נדרשת לפחות תמונה אחת כדי שהדף יופיע בחיפוש. כדאי לצלם עבודות לפני ואחרי.
          </EmptyState>
        ) : (
          <ol className={styles.pictures} aria-label="התמונות לפי הסדר">
            {items.map((picture, index) => {
              const name = `תמונה ${index + 1}`;
              const tooLong = picture.caption.trim().length > limits.caption;
              return (
                <li key={picture.mediaId} className={styles.picture} aria-label={name}>
                  <div className={styles.thumb}>
                    {picture.smallUrl ? (
                      <img src={picture.smallUrl} alt={picture.caption.trim() || name} loading="lazy" />
                    ) : (
                      <Icon name="image" />
                    )}
                    {index === 0 && (
                      <Chip tone="brand" className={styles.coverChip}>
                        שער
                      </Chip>
                    )}
                  </div>
                  <Field label={`כיתוב ל${name}`} error={tooLong ? `עד ${limits.caption} תווים` : undefined}>
                    <Input
                      value={picture.caption}
                      onChange={(event) =>
                        edit(
                          items.map((p) => (p.mediaId === picture.mediaId ? { ...p, caption: event.target.value } : p)),
                        )
                      }
                      placeholder="למשל: התקנת מזגן בסלון"
                      maxLength={limits.caption + 20}
                    />
                  </Field>
                  <div className={styles.lineActions}>
                    <IconButton
                      icon="arrow-up"
                      size="sm"
                      label={`העברת ${name} קדימה`}
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    />
                    <IconButton
                      icon="arrow-down"
                      size="sm"
                      label={`העברת ${name} אחורה`}
                      disabled={index === items.length - 1}
                      onClick={() => move(index, 1)}
                    />
                    <IconButton
                      icon="close"
                      size="sm"
                      label={`מחיקת ${name}`}
                      disabled={dirty}
                      onClick={() => setRemoving(picture)}
                    />
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <input
          ref={input}
          type="file"
          accept={accepted.join(",")}
          multiple
          hidden
          onChange={(event) => void choose(event.target.files)}
          aria-label="בחירת תמונות להעלאה"
          data-testid="business-pictures-input"
        />
        <div className="tp-row">
          <Button
            type="button"
            variant={items.length === 0 ? "primary" : "secondary"}
            icon="upload"
            loading={uploading !== null}
            disabled={room <= 0 || dirty}
            onClick={() => input.current?.click()}
          >
            {uploading ? `מעלים ${uploading.done + 1} מתוך ${uploading.total}` : "העלאת תמונות"}
          </Button>
          {dirty && (
            <>
              <Button type="button" loading={arrange.isPending} disabled={captionTooLong} onClick={() => void save()}>
                שמירת הסדר והכיתובים
              </Button>
              <Button type="button" variant="ghost" onClick={() => setDraft(null)}>
                ביטול השינויים
              </Button>
            </>
          )}
        </div>
        {dirty && <p className="tp-caption tp-muted">שמרו את הסדר והכיתובים לפני העלאה או מחיקה.</p>}
        {room <= 0 && <p className="tp-caption tp-muted">הגעתם ל־{max} תמונות. מחקו תמונה כדי להעלות חדשה.</p>}
        {problem && (
          <Banner tone="danger" icon="info">
            {problem}
          </Banner>
        )}
        {arrange.error && (
          <Banner tone="danger" icon="info">
            {errorMessage(arrange.error, "לא הצלחנו לשמור את הסדר. נסו שוב.")}
          </Banner>
        )}
        {onSaved && (
          <div>
            <Button type="button" disabled={items.length === 0 || dirty} onClick={onSaved}>
              המשך
            </Button>
          </div>
        )}
      </div>

      <Dialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title="למחוק את התמונה?"
        description="התמונה תימחק מהדף ואי אפשר יהיה לשחזר אותה."
        actions={
          <>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              ביטול
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => void confirmRemove()}>
              מחיקה
            </Button>
          </>
        }
      >
        {remove.error && (
          <Banner tone="danger" icon="info">
            {errorMessage(remove.error, "לא הצלחנו למחוק. נסו שוב.")}
          </Banner>
        )}
      </Dialog>
    </Card>
  );
}

// ------------------------------------------------------------------ Listing status and publishing

/** Where the owner fixes each gap of rule R-1. */
function gapAction(gap: ListingGap, base: string, editor: string) {
  switch (gap) {
    case "verification":
      return { to: `${base}/verification`, label: "לאימות העסק" };
    case "licence":
      return { to: `${base}/verification`, label: "לשליחת רישיון" };
    case "subscription":
      return { to: `${base}/plans`, label: "לתוכניות ולמנוי" };
    case "name":
      return { to: `${editor}#details`, label: "לפרטי העסק" };
    case "trade":
    case "city":
      return { to: `${editor}#areas`, label: "לתחומים וערים" };
    case "picture":
      return { to: `${editor}#pictures`, label: "להעלאת תמונות" };
    case "published":
    case "paused":
      return null;
  }
}

/**
 * Rule R-1 (docs/51 section 4) as the owner reads it: whether the business is in the directory and, when it is not,
 * each reason with where to fix it (verification, plans, the page's own sections), plus the publish switch.
 */
export function ListingStatus({ page, headingLevel = 2 }: { page: BusinessPage; headingLevel?: 2 | 3 }) {
  const { slug } = useStudio();
  const base = `/o/${slug}`;
  const editor = `${base}/business`;
  const url = publicPageUrl(page.slug);
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const headingId = useId();

  return (
    <Card as="section" aria-labelledby={headingId} className="tp-stack">
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <Heading id={headingId}>מצב הדף</Heading>
        {page.listing.listed ? (
          <Chip tone="success">מופיע בחיפוש</Chip>
        ) : page.published ? (
          <Chip tone="warning">עוד לא בחיפוש</Chip>
        ) : (
          <Chip>מוסתר</Chip>
        )}
      </div>
      {page.listing.listed ? (
        <p>
          הדף שלכם מופיע בחיפוש של ProMarket לפי התחומים והערים שבחרתם.
          {url && (
            <>
              {" "}
              <a href={url} target="_blank" rel="noreferrer">
                לצפייה בדף הציבורי
              </a>
            </>
          )}
        </p>
      ) : (
        <>
          <p className="tp-muted">כדי שהדף יופיע בחיפוש חסר עוד:</p>
          <ul className={styles.gaps} aria-label="מה חסר כדי להופיע בחיפוש">
            {page.listing.missing.map((gap) => {
              const action = gapAction(gap, base, editor);
              return (
                <li key={gap} className={styles.gap}>
                  <Icon name="info" />
                  <span className="tp-stack" style={{ gap: 2, flex: 1, minWidth: 0 }}>
                    <strong>{gapText[gap].title}</strong>
                    <span className="tp-caption tp-muted">{gapText[gap].hint}</span>
                  </span>
                  {action && (
                    <ButtonLink to={action.to} size="sm" variant="secondary">
                      {action.label}
                    </ButtonLink>
                  )}
                  {gap === "paused" && <ResumeButton />}
                  {gap === "paused" && (
                    <ButtonLink to={`${base}/rules#replies`} size="sm" variant="ghost">
                      מה הכלל
                    </ButtonLink>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <PublishSwitch page={page} />
    </Card>
  );
}

/** Rule R-7 (docs/56 section 1.3): the owner puts a paused business back in the directory. */
function ResumeButton() {
  const resume = useResumeListing();
  const toast = useToast();
  return (
    <span className="tp-stack" style={{ gap: 4 }}>
      <Button
        type="button"
        size="sm"
        loading={resume.isPending}
        onClick={() =>
          resume.mutate(undefined, {
            onSuccess: () => toast.show({ tone: "success", icon: "check", message: "העסק חזר לחיפוש" }),
          })
        }
      >
        חזרה לחיפוש
      </Button>
      {resume.error && (
        <span className="tp-caption" role="alert">
          {errorMessage(resume.error, "לא הצלחנו להחזיר את העסק לחיפוש. נסו שוב.")}
        </span>
      )}
    </span>
  );
}

/** The owner's switch: a published page is listed once R-1 holds; a hidden one never is. */
export function PublishSwitch({ page }: { page: BusinessPage }) {
  const setPublished = useSetPublished();
  const toast = useToast();
  return (
    <div className="tp-stack" style={{ gap: 6 }}>
      <Toggle
        label="הדף מפורסם"
        checked={page.published}
        disabled={setPublished.isPending}
        onChange={(event) => {
          const published = event.target.checked;
          setPublished.mutate(published, {
            onSuccess: () =>
              toast.show({
                tone: "success",
                icon: "check",
                message: published ? "הדף פורסם" : "הדף הוסתר מהחיפוש",
              }),
          });
        }}
      />
      <p className="tp-caption tp-muted">
        {page.published
          ? "כשהכול מוכן, הדף מופיע בחיפוש מעצמו. אפשר להסתיר אותו בכל רגע, למשל בחופשה."
          : "הדף מוסתר: הוא לא מופיע בחיפוש והקישור אליו לא נפתח."}
      </p>
      {setPublished.error && (
        <Banner tone="danger" icon="info">
          {errorMessage(setPublished.error, "לא הצלחנו לשנות את מצב הפרסום. נסו שוב.")}
        </Banner>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ Preview

/**
 * The public page (`/p/<slug>`, client-web) as a customer sees it on a phone, drawn from what is saved: the same
 * fields and order, at 360 px. A preview only; the customer app renders the real one.
 */
export function PagePreview({ page }: { page: BusinessPage }) {
  const pictures = useBusinessPictures();
  const items = pictures.data?.items ?? [];
  const cover = items[0]?.url ?? items[0]?.smallUrl;
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className="tp-stack">
      <div className="tp-row" style={{ justifyContent: "space-between" }}>
        <h2 id={headingId}>תצוגה מקדימה</h2>
        <span className="tp-caption tp-muted" dir="ltr">
          /p/{page.slug}
        </span>
      </div>
      <div className={styles.phone} aria-label="תצוגה מקדימה של הדף הציבורי" role="figure">
        <div className={styles.phoneCover}>{cover ? <img src={cover} alt="" /> : <Icon name="image" />}</div>
        <div className={styles.phoneBody}>
          <div className="tp-stack" style={{ gap: 6 }}>
            <strong className={styles.phoneTitle}>{page.displayName}</strong>
            <div className="tp-row" style={{ gap: 6, flexWrap: "wrap" }}>
              {page.verificationStatus === "approved" && <Chip tone="success">עסק מאומת</Chip>}
              {page.yearsInBusiness !== null && <Chip plain>{page.yearsInBusiness} שנות ניסיון</Chip>}
            </div>
            {page.trades.length > 0 && (
              <p className="tp-caption">{page.trades.map((trade) => trade.name).join(" · ")}</p>
            )}
            {page.cities.length > 0 && (
              <p className="tp-caption tp-muted">
                <Icon name="map-pin" /> {page.cities.map((city) => city.name).join(", ")}
              </p>
            )}
          </div>
          <div className="tp-stack" style={{ gap: 4 }}>
            <strong>על העסק</strong>
            {page.about ? (
              <p className={styles.about}>{page.about}</p>
            ) : (
              <p className="tp-caption tp-muted">עוד לא כתבתם על העסק.</p>
            )}
          </div>
          {page.priceLines.length > 0 && (
            <div className="tp-stack" style={{ gap: 4 }}>
              <strong>מחירון</strong>
              <ul className={styles.priceList}>
                {page.priceLines.map((line) => (
                  <li key={line.id}>
                    <span>{line.label}</span>
                    <span className="tp-num">{priceText(line)}</span>
                  </li>
                ))}
              </ul>
              <p className="tp-caption tp-muted">המחירים כוללים מע״מ.</p>
            </div>
          )}
          {items.length > 0 && (
            <div className="tp-stack" style={{ gap: 4 }}>
              <strong>תמונות עבודה</strong>
              <div className={styles.gallery}>
                {items.map((picture) => (
                  <figure key={picture.mediaId}>
                    {picture.smallUrl ? (
                      <img src={picture.smallUrl} alt={picture.caption?.trim() ? "" : "תמונת עבודה"} />
                    ) : (
                      <Icon name="image" />
                    )}
                    {picture.caption && <figcaption className="tp-caption">{picture.caption}</figcaption>}
                  </figure>
                ))}
              </div>
            </div>
          )}
          <Button block disabled>
            פנייה לבעל המקצוע
          </Button>
        </div>
      </div>
    </section>
  );
}
