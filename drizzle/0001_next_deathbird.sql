ALTER TABLE "bookings" ADD CONSTRAINT "bookings_ends_after_starts" CHECK ("bookings"."ends_at" > "bookings"."starts_at");--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_price_kes_non_negative" CHECK ("bookings"."price_kes" >= 0);--> statement-breakpoint
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_deposit_kes_non_negative" CHECK ("businesses"."deposit_kes" >= 0);--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_kes_non_negative" CHECK ("payments"."amount_kes" >= 0);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_duration_minutes_positive" CHECK ("services"."duration_minutes" > 0);--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_price_kes_non_negative" CHECK ("services"."price_kes" >= 0);