-- Wiring inquiries (M-5), reviews (M-8) and the directory (M-3) together, on the integration stack.
--
-- - The Worker's daily run (platform role) finds inquiries whose review request is due (docs/55 section 3.1: 7 days
--   after the business marked the job won, 14 days after an inquiry nobody marked) and issues one account-bound review
--   link per inquiry. It reads only the columns it needs: never the description, the neighbourhood or the chat.
-- - The directory's daily rebuild (platform role) computes the median minutes to the first reply from the same rows
--   (docs/54 section 4, response_score).

CREATE POLICY inquiries_platform_select ON marketplace.inquiries FOR SELECT TO $platform_role$ USING (true);
GRANT SELECT (organization_id, id, customer_account_id, customer_person_id, status, first_reply_at, done_at, created_at)
    ON marketplace.inquiries TO $platform_role$;

-- The inquiry link itself, written by the daily run (the platform policy on review_requests already covers every row).
GRANT SELECT (inquiry_id) ON marketplace.review_requests TO $platform_role$;
GRANT INSERT (organization_id, id, source, token_hash, customer_account_id, inquiry_id, sent_at, expires_at)
    ON marketplace.review_requests TO $platform_role$;

-- The due-request scan: won jobs by done_at, unmarked ones by created_at.
CREATE INDEX ix_inquiries_review_due ON marketplace.inquiries (done_at) WHERE status = 'won';

-- The daily run looks up whether an inquiry already has its request.
CREATE INDEX ix_review_requests_inquiry ON marketplace.review_requests (organization_id, inquiry_id) WHERE inquiry_id IS NOT NULL;
