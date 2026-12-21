-- Leads capturados pelos nodes save_lead.
-- Os campos coletados pelo fluxo variam de um fluxo para outro e ficam em `data`.
CREATE TABLE leads (
    id          uuid        PRIMARY KEY,
    flow_id     text        NOT NULL,
    contact_id  text        NOT NULL,
    data        jsonb       NOT NULL DEFAULT '{}'::jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);

-- Listagem do mais recente para o mais antigo, com ou sem filtro por fluxo.
CREATE INDEX leads_created_at_idx ON leads (created_at DESC, id DESC);
CREATE INDEX leads_flow_created_at_idx ON leads (flow_id, created_at DESC, id DESC);
