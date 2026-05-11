#!/usr/bin/env node
import { runMain } from "./commands/main.js";

runMain(process.argv).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
