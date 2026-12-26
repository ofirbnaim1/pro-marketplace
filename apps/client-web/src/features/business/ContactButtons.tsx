import { Icon } from "../../shared/design-system";
import { useApi } from "../../api/ApiProvider";
import { phoneText, recordContactClick, telHref, whatsAppHref } from "./contact";

/**
 * "התקשרו" and "WhatsApp" beside the inquiry button (task CONTACT-1), for a business that switched its public phone on.
 * Plain links: `tel:` opens the dialer and `wa.me` opens WhatsApp in its own tab. A tap is counted anonymously.
 */
export function ContactButtons({ slug, displayName, phone }: { slug: string; displayName: string; phone: string }) {
  const api = useApi();
  return (
    <>
      <a
        className="tp-btn tp-btn--secondary"
        href={telHref(phone)}
        aria-label={`התקשרו אל ${phoneText(phone)}`}
        onClick={() => recordContactClick(api, slug, "call")}
      >
        <Icon name="phone" />
        התקשרו
      </a>
      <a
        className="tp-btn tp-btn--secondary"
        href={whatsAppHref(phone, displayName)}
        aria-label="WhatsApp (נפתח בלשונית חדשה)"
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => recordContactClick(api, slug, "whatsapp")}
      >
        <Icon name="message" />
        WhatsApp
      </a>
    </>
  );
}
