CREATE TABLE `test_result_items` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`result_id` text NOT NULL,
	`item_id` text NOT NULL,
	`question_id` text,
	`wrong` integer NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`result_id`) REFERENCES `test_results`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `test_result_items_item_idx` ON `test_result_items` (`result_id`,`item_id`);--> statement-breakpoint
CREATE INDEX `test_result_items_question_idx` ON `test_result_items` (`school_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `test_results` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`owner_id` text NOT NULL,
	`test_id` text,
	`label` text NOT NULL,
	`pupils` integer NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`test_id`) REFERENCES `tests`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `test_results_test_idx` ON `test_results` (`school_id`,`test_id`,`owner_id`);