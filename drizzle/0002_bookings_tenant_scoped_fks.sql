ALTER TABLE "clients" ADD CONSTRAINT "clients_id_business_id_unique" UNIQUE("id","business_id");--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_id_business_id_unique" UNIQUE("id","business_id");--> statement-breakpoint
ALTER TABLE "staff" ADD CONSTRAINT "staff_id_business_id_unique" UNIQUE("id","business_id");--> statement-breakpoint
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_service_id_services_id_fk";
--> statement-breakpoint
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_staff_id_staff_id_fk";
--> statement-breakpoint
ALTER TABLE "bookings" DROP CONSTRAINT "bookings_client_id_clients_id_fk";
--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_business_fk" FOREIGN KEY ("service_id","business_id") REFERENCES "public"."services"("id","business_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Hand-edited: SET NULL ("staff_id") clears only staff_id when a staff member is deleted
-- (Postgres 15+). drizzle-kit emits a bare SET NULL, which would also null business_id.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_staff_business_fk" FOREIGN KEY ("staff_id","business_id") REFERENCES "public"."staff"("id","business_id") ON DELETE set null ("staff_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_client_business_fk" FOREIGN KEY ("client_id","business_id") REFERENCES "public"."clients"("id","business_id") ON DELETE restrict ON UPDATE no action;
