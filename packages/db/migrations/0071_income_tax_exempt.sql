-- IRPS (2027): trabalhador isento do imposto sobre o rendimento (ex.: deficiência comprovada), marcado na ficha.
ALTER TABLE "employees" ADD COLUMN IF NOT EXISTS "income_tax_exempt" boolean DEFAULT false NOT NULL;
