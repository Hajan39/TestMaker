-- PDF protection (watermark, background, microtext, QR, edition id): a school
-- switch, off by default, and the minimal record of each issued edition.
CREATE TABLE `pdf_editions` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`test_id` text NOT NULL,
	`variant` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `pdf_editions_school_idx` ON `pdf_editions` (`school_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `schools` ADD `pdf_protection` integer DEFAULT false NOT NULL;