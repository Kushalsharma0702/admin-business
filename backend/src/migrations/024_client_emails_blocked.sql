-- 024: a per-client switch that stops every email to that client (checked where
-- emails are sent, config/aws.js). Additive column.
ALTER TABLE users ADD COLUMN IF NOT EXISTS emails_blocked BOOLEAN NOT NULL DEFAULT FALSE;

-- The five corporate clients imported on 2026-11-20 (scripts/import-csv-clients.js):
-- no email to them in any situation until an admin turns it back on.
UPDATE users SET emails_blocked = TRUE
WHERE role = 'client' AND id IN (
  '4665bbaf-8684-4bd8-9219-cb18971e21de',  -- 4343629 Nova Scotia Ltd
  '11dcb9b7-c12e-4a88-ba0e-5ba96b6f4cb4',  -- 697735 NB INC
  '828785b2-6967-430a-9997-806063e153be',  -- AMC Kitchens Ltd
  'fca166a9-7db6-4cae-a2c3-06ea56e6bdfd',  -- BATTH FREIGHT SERVICES INC.
  'f5c4f63e-e40b-46d6-bd7f-ea3f7cc5a713'   -- Salt Air Collections Ltd
);
