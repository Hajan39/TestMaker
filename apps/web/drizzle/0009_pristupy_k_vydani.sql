-- Access log of the public notice page behind the QR on a protected test:
-- thin events (type, coarse source, coarse agent), no address, no raw user
-- agent. Kept for a limited time (`lib/editionAccess.ts`).
CREATE TABLE `pdf_edition_events` (
	`id` text PRIMARY KEY NOT NULL,
	`edition_id` text NOT NULL,
	`school_id` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	`event_type` text NOT NULL,
	`source` text NOT NULL,
	`agent` text NOT NULL,
	`dedup_key` text,
	FOREIGN KEY (`edition_id`) REFERENCES `pdf_editions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pdf_edition_events_edition_idx` ON `pdf_edition_events` (`edition_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `pdf_edition_events_dedup_idx` ON `pdf_edition_events` (`dedup_key`,`created_at`);--> statement-breakpoint
CREATE INDEX `pdf_edition_events_created_idx` ON `pdf_edition_events` (`created_at`);