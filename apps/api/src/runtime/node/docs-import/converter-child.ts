import { convertDocs } from "@doxahq/docs-import";
import type { ConvertInput } from "@doxahq/docs-import/types";
import { runJobMain } from "@doxahq/utility-kit/job";
import { jobSuccess } from "@doxahq/utility-kit/outcome";

/**
 * The converter in its own process: the repository text on stdin, the site on
 * stdout. The parent gives it no environment, no write access and no secrets.
 */
await runJobMain((bytes) => jobSuccess(convertDocs(JSON.parse(new TextDecoder().decode(bytes)) as ConvertInput)));
