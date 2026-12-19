CREATE TABLE "search_term_counts" (
	"day" date NOT NULL,
	"locale" "locale" NOT NULL,
	"term" text NOT NULL,
	"searches" integer DEFAULT 0 NOT NULL,
	"zero_results" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "search_term_counts_day_locale_term_pk" PRIMARY KEY("day","locale","term")
);
