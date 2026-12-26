import { useState } from "react";
import { Link } from "react-router";
import { Avatar, Button, Card, Icon, IconButton, useToast } from "../../shared/design-system";
import { activeMemberships, contactOf, membershipRoleName, nameOf, useAccount } from "../../account/account";
import { hasCode } from "../../api/errors";
import { useSignOut } from "../../account/signOut";
import { useStudioProfile } from "../../account/studioProfile";
import { ConsentRows } from "./ConsentRows";
import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { ExportMyDataRow } from "./ExportMyData";
import { EditNameDialog } from "./EditNameDialog";
import { InstallAppRow } from "./InstallApp";
import { MyDetailsDialog } from "./MyDetailsDialog";
import { useMyProfile, useUploadPicture } from "./myProfile";
import styles from "./member.module.css";
import { StudioNotices } from "./StudioNotices";

export function ProfileScreen() {
  const toast = useToast();
  const signOut = useSignOut();
  const [signingOut, setSigningOut] = useState(false);
  const me = useAccount();
  const [editing, setEditing] = useState(false);
  const [details, setDetails] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const soon = () => toast.show({ message: "האפשרות הזו עדיין לא זמינה" });
  const studios = activeMemberships(me);
  const studio = studios[0];
  const studioProfile = useStudioProfile(studio?.organization.id);
  // A customer belongs to no business: no person record to read (it would ask for /organizations//me/profile).
  const myProfile = useMyProfile(studio?.organization.id ?? "", Boolean(studio));
  const upload = useUploadPicture(studio?.organization.id ?? "");

  const name = nameOf(me);
  return (
    <main className={`tp-page tp-page--tabbar ${styles.screen} ${styles.profile}`}>
      <header className={styles.header}>
        {studio && myProfile.data ? (
          <label className={styles.avatarPick} aria-label="החלפת התמונה שלי">
            <Avatar name={name} src={myProfile.data.avatarUrl ?? undefined} size="lg" />
            <span className={styles.avatarEdit} aria-hidden="true">
              <Icon name="camera" />
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="tp-sr-only"
              disabled={upload.isPending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file || !myProfile.data) return;
                if (file.size > 8 * 1024 * 1024) {
                  toast.show({ tone: "danger", message: "התמונה גדולה מ־8MB. נסו תמונה קטנה יותר." });
                  return;
                }
                upload.mutate(
                  { purpose: "avatar", ownerId: myProfile.data.id, file },
                  {
                    onSuccess: () => toast.show({ tone: "success", message: "התמונה עודכנה" }),
                    onError: (error) =>
                      toast.show({
                        tone: "danger",
                        // Storage itself refuses a file over the ticket's size (H-1).
                        message: hasCode(error, "media.too_large")
                          ? "התמונה גדולה מ־8MB. נסו תמונה קטנה יותר."
                          : hasCode(error, "media.empty")
                            ? "הקובץ ריק. בחרו תמונה אחרת."
                            : "לא הצלחנו לעדכן את התמונה. נסו שוב.",
                      }),
                  },
                );
              }}
            />
          </label>
        ) : (
          <Avatar name={name} size="lg" />
        )}
        <div className={styles.heading}>
          <h1 className={styles.title}>{name}</h1>
          <span className="tp-ltr tp-muted" dir="ltr">
            {contactOf(me)}
          </span>
        </div>
        <IconButton icon="edit" label="עריכת פרטים" onClick={() => setEditing(true)} />
      </header>
      <StudioNotices />

      <div className={styles.aside}>
        {/* A business's team member signed in to the customer app; a customer belongs to no business (ProMarket). */}
        {studio && (
          <Card as="section" small className={styles.studio} aria-label="העסק שלכם">
            <span className="tp-rail__logo tp-rail__logo--sm" aria-hidden="true">
              {studio.organization.displayName.charAt(0)}
            </span>
            <div className={styles.studioName}>
              <div>{studio.organization.displayName}</div>
              <div className="tp-caption">{membershipRoleName(studio)}</div>
            </div>
            {studios.length > 1 && (
              <Button variant="ghost" size="sm" onClick={soon}>
                החלפת עסק
              </Button>
            )}
          </Card>
        )}

        <Card as="section" tone="cream" className={styles.settings} aria-labelledby="notifications">
          <h2 id="notifications" className={`tp-label tp-muted ${styles.settingsTitle}`}>
            התראות
          </h2>
          {studio && (
            <ConsentRows organizationId={studio.organization.id} studioName={studio.organization.displayName} />
          )}
          <Link to="/me/notifications" className="tp-setting">
            <span className={styles.settingText}>
              <span>העדפות התראות</span>
              <span className="tp-caption">תזכורות, התראות בטלפון ושעות שקטות</span>
            </span>
            <Icon name="chevron-left" />
          </Link>
        </Card>

        <Card as="section" tone="cream" className={styles.settings} aria-labelledby="account">
          <h2 id="account" className={`tp-label tp-muted ${styles.settingsTitle}`}>
            חשבון
          </h2>
          {/* The row is there from the start (open once the record is read), so the rows below never move. */}
          {studio && (
            <>
              <button
                type="button"
                className="tp-setting"
                disabled={!studioProfile.data}
                aria-busy={!studioProfile.data}
                onClick={() => setDetails(true)}
              >
                <span>הפרטים שלי</span>
                <Icon name="chevron-left" />
              </button>
              <hr className="tp-divider" />
            </>
          )}
          <Link to="/me/favorites" className="tp-setting">
            <span>העסקים ששמרתי</span>
            <Icon name="chevron-left" />
          </Link>
          <hr className="tp-divider" />
          <InstallAppRow />
          {studio && (
            <>
              <button type="button" className="tp-setting" onClick={soon}>
                <span>קבלות ותשלומים</span>
                <Icon name="chevron-left" />
              </button>
              <hr className="tp-divider" />
            </>
          )}
          <div className="tp-setting">
            <span>שפה</span>
            <span className="tp-muted">עברית</span>
          </div>
          <hr className="tp-divider" />
          <ExportMyDataRow />
          <hr className="tp-divider" />
          <button type="button" className="tp-setting" onClick={() => setDeleting(true)}>
            <span className={styles.settingText}>
              <span>מחיקת החשבון</span>
              <span className="tp-caption">ההתחברות נמחקת, הרשומה בעסק נשארת</span>
            </span>
            <Icon name="chevron-left" />
          </button>
        </Card>

        <Button
          variant="ghost-danger"
          block
          loading={signingOut}
          onClick={() => {
            setSigningOut(true);
            void signOut();
          }}
        >
          התנתקות
        </Button>
      </div>

      <EditNameDialog open={editing} onClose={() => setEditing(false)} name={me.displayName ?? ""} />
      {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
      {details && studio && studioProfile.data && (
        <MyDetailsDialog
          organizationId={studio.organization.id}
          studioName={studio.organization.displayName}
          profile={studioProfile.data}
          onClose={() => setDetails(false)}
        />
      )}
    </main>
  );
}
