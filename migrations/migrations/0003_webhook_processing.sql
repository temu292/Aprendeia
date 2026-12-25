-- Añade el estado de procesamiento de webhooks.
-- Los eventos antiguos se consideran ya procesados.

ALTER TABLE webhook_events
ADD COLUMN processing_status TEXT NOT NULL DEFAULT 'processed'
CHECK (processing_status IN ('processing', 'processed'));
