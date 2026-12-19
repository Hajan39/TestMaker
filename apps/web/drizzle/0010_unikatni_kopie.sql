-- Unique copies: one export of N papers, each its own edition with a copy
-- number. Plain prints leave the columns empty.
ALTER TABLE `pdf_editions` ADD `batch_id` text;--> statement-breakpoint
ALTER TABLE `pdf_editions` ADD `copy_number` integer;--> statement-breakpoint
ALTER TABLE `pdf_editions` ADD `copy_total` integer;