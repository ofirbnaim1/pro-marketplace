-- The studio reminders that survived the studio removal (docs/57 SR-7).
--
-- The class and pass reminders, the per-person reminder switches and the studio's reminder timing went with the
-- scheduling module; the baseline kept their storage until the API stopped carrying them.
--
-- 1. notifications.reminder_switches goes (a person's switch per class or pass reminder).
-- 2. notifications.studio_settings keeps the quiet hours and the version; the reminder timing columns go.
-- 3. The preference groups are `bookings` and `studio`: `reminders` and `celebrations` had no kind left.
-- 4. Templates a business wrote for the removed kinds are removed with them (the catalog is code, so they could never
--    be read again).

DROP TABLE notifications.reminder_switches;

ALTER TABLE notifications.studio_settings
    DROP COLUMN class_tomorrow_enabled,
    DROP COLUMN class_tomorrow_send_at,
    DROP COLUMN class_soon_enabled,
    DROP COLUMN class_soon_hours_before,
    DROP COLUMN pass_ending_enabled,
    DROP COLUMN pass_ending_days_before,
    DROP COLUMN entries_low_enabled,
    DROP COLUMN entries_low_left;

DELETE FROM notifications.preferences WHERE "group" IN ('reminders', 'celebrations');

ALTER TABLE notifications.preferences DROP CONSTRAINT preferences_group_check;
ALTER TABLE notifications.preferences
    ADD CONSTRAINT preferences_group_check CHECK (("group" = ANY (ARRAY['bookings'::text, 'studio'::text])));

DELETE FROM notifications.templates
WHERE kind IN (
    'booking.promoted', 'booking.promotion_failed', 'booking.moved', 'session.cancelled', 'waitlist.expired', 'pass.frozen',
    'reminder.class_tomorrow', 'reminder.class_soon', 'reminder.pass_ending', 'reminder.entries_low', 'reminder.event_week',
    'member.milestone', 'member.referral_rewarded');

-- 5. A link leads to the business's public page (`schedule`); the class, offer and prices targets are gone.
UPDATE marketing.links SET target_kind = 'schedule' WHERE target_kind <> 'schedule';
ALTER TABLE marketing.links DROP CONSTRAINT links_target_kind_check;
ALTER TABLE marketing.links ADD CONSTRAINT links_target_kind_check CHECK ((target_kind = 'schedule'::text));
