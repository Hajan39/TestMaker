CREATE TABLE `outcomes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`grade_id` text NOT NULL,
	`code` text DEFAULT '' NOT NULL,
	`text` text NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`grade_id`) REFERENCES `grades`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `outcomes_grade_idx` ON `outcomes` (`school_id`,`grade_id`);--> statement-breakpoint
CREATE TABLE `topic_outcomes` (
	`id` text PRIMARY KEY NOT NULL,
	`school_id` text NOT NULL,
	`topic_id` text NOT NULL,
	`outcome_id` text NOT NULL,
	FOREIGN KEY (`school_id`) REFERENCES `schools`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`outcome_id`) REFERENCES `outcomes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `topic_outcomes_pair_idx` ON `topic_outcomes` (`topic_id`,`outcome_id`);--> statement-breakpoint
CREATE INDEX `topic_outcomes_outcome_idx` ON `topic_outcomes` (`outcome_id`);