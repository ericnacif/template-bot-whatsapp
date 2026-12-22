-- Leads capturados pelos nodes save_lead.
-- Fields collected by the flow differ from flow to flow and go in `data`.
CREATE TABLE leads (
    id          uuid        PRIMARY KEY,
    flow_id     text        NOT NULL,
    contact_id  text        NOT NULL,
    data        jsonb       NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Listing from newest to oldest, with or without a flow filter.
CREATE INDEX leads_created_at_idx ON leads (created_at DESC, id DESC);
CREATE INDEX leads_flow_created_at_idx ON leads (flow_id, created_at DESC, id DESC);
