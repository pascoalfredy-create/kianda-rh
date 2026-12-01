-- Falhas de ligação vistas pelos aparelhos (ecrã «Não foi possível ligar ao Kianda»), enviadas quando a ligação volta.
-- Sem IP nem identidade: só hora, duração, página, operadora e centro de dados do Cloudflare, para diagnóstico.
CREATE TABLE IF NOT EXISTS "connectivity_reports" (
  "id" text PRIMARY KEY DEFAULT gen_random_uuid()::text NOT NULL,
  "started_at" timestamp with time zone NOT NULL,
  "recovered_at" timestamp with time zone,
  "path" text NOT NULL,
  "device_online" boolean NOT NULL,
  "server_status" text,
  "tries" integer NOT NULL DEFAULT 0,
  "device" text NOT NULL,
  "network" text,
  "asn" integer,
  "colo" text,
  "country" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE INDEX IF NOT EXISTS "connectivity_reports_started_idx" ON "connectivity_reports" ("started_at");
