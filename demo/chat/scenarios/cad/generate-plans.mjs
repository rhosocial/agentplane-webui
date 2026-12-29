// demo/chat/scenarios/cad/generate-plans.mjs
// Regenerates the drawing payloads from the structured plan sources:
//
//   node demo/chat/scenarios/cad/generate-plans.mjs
//
// Every plans/<id>.plan.json becomes plans/<id>.json (the payload the page and
// the scenario backend read); plausibility warnings print as they are found.

import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { CadPlanGenerator } from "./plan-generator.js";

class PlanFiles {
  static DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), "plans");
  static SUFFIX = ".plan.json";

  static sources() {
    return readdirSync(PlanFiles.DIRECTORY)
      .filter((name) => name.endsWith(PlanFiles.SUFFIX))
      .sort();
  }

  static generate() {
    let warnings = 0;
    for (const name of PlanFiles.sources()) {
      const plan = JSON.parse(readFileSync(join(PlanFiles.DIRECTORY, name), "utf8"));
      const result = new CadPlanGenerator(plan).generate();
      const target = name.replace(PlanFiles.SUFFIX, ".json");
      writeFileSync(
        join(PlanFiles.DIRECTORY, target),
        `${JSON.stringify(result.project, null, 2)}\n`,
        "utf8"
      );
      result.warnings.forEach((warning) => {
        warnings += 1;
        console.log(`${name}: ${warning}`);
      });
      const floors = result.project.floors
        .map((floor) => `${floor.id}:${floor.document.entities.length}`)
        .join(" ");
      console.log(`${name} -> ${target} (${floors})`);
    }
    if (warnings) console.log(`${warnings} plausibility warning(s)`);
  }
}

PlanFiles.generate();
