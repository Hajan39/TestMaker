ALTER TABLE `pdf_editions` ADD `status` text DEFAULT 'issued' NOT NULL;--> statement-breakpoint
ALTER TABLE `pdf_editions` ADD `protected` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `pdf_editions_test_idx` ON `pdf_editions` (`school_id`,`test_id`);--> statement-breakpoint
CREATE INDEX `pdf_editions_batch_idx` ON `pdf_editions` (`batch_id`);