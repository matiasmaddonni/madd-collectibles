-- ============================================================
-- 022 — Track checkout notification email delivery errors
--
-- Stores the latest Resend error message on checkout_intents so
-- /admin/orders can distinguish failed deliveries from skipped dev sends
-- and let admins retry failed emails.
--
-- Rollout: apply BEFORE deploying code that expects email_error.
-- Idempotent: safe to re-run.
-- ============================================================

alter table public.checkout_intents
  add column if not exists email_error text;

-- Re-assert RLS and explicit grants (service_role only; anon/authenticated denied).
alter table public.checkout_intents enable row level security;
grant all on public.checkout_intents to service_role;
revoke all on public.checkout_intents from anon, authenticated;
