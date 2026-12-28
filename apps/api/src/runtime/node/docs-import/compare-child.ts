import { comparePages, type ComparePagesInput } from "@doxahq/docs-import/compare";
import { runJobMain } from "@doxahq/utility-kit/job";
import { jobSuccess } from "@doxahq/utility-kit/outcome";

/**
 * The comparer in its own process: pages on stdin, their differences on
 * stdout. The parent gives it no environment, no write access and no secrets.
 */
await runJobMain((bytes) => jobSuccess(comparePages(JSON.parse(new TextDecoder().decode(bytes)) as ComparePagesInput)));
