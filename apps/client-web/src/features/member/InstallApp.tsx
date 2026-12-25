import { useState } from "react";
import { Button, Dialog, Icon } from "../../shared/design-system";
import { useInstall } from "../../app/install";
import styles from "./member.module.css";

/** Safari's steps: an iPhone has no install prompt (board #347, P-3). */
function IosInstallSheet({ onClose }: { onClose: () => void }) {
  return (
    <Dialog
      open
      onClose={onClose}
      title="התקנה באייפון"
      description="שלושה צעדים ב-Safari, ו-ProMarket על המסך הראשי."
      actions={<Button onClick={onClose}>הבנתי</Button>}
    >
      <ol className={styles.installSteps}>
        <li>
          <Icon name="share" />
          <span>נגעו בכפתור השיתוף בתחתית המסך.</span>
        </li>
        <li>
          <Icon name="plus" />
          <span>בחרו ״הוספה למסך הבית״.</span>
        </li>
        <li>
          <Icon name="check" />
          <span>נגעו ב״הוספה״, והאייקון של ProMarket יופיע במסך הבית.</span>
        </li>
      </ol>
    </Dialog>
  );
}

/** Starts the install: the browser's prompt, or the iPhone steps. */
function useStartInstall() {
  const { way, prompt } = useInstall();
  const [steps, setSteps] = useState(false);
  const start = () => (way === "ios" ? setSteps(true) : void prompt());
  const sheet = steps && <IosInstallSheet onClose={() => setSteps(false)} />;
  return { way, start, sheet };
}

/** The profile's permanent row; hidden where the app cannot be installed or already runs installed. */
export function InstallAppRow() {
  const { way, start, sheet } = useStartInstall();
  if (!way) return null;
  return (
    <>
      <button type="button" className="tp-setting" onClick={start}>
        <span className={styles.settingText}>
          <span>התקנת האפליקציה</span>
          <span className="tp-caption">ProMarket על המסך הראשי, בלי לחפש בדפדפן</span>
        </span>
        <Icon name="chevron-left" />
      </button>
      <hr className="tp-divider" />
      {sheet}
    </>
  );
}
