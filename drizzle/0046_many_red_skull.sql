ALTER TABLE `effects` ADD `spell_id` integer REFERENCES spells(id);--> statement-breakpoint
ALTER TABLE `effects` ADD `enchant_id` integer REFERENCES enchants(id);--> statement-breakpoint
ALTER TABLE `effects` ADD `duration_total` integer;--> statement-breakpoint
ALTER TABLE `effects` ADD `nr` integer;