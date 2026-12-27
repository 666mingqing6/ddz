// Node 22 strips TypeScript but ESM needs the extension on relative imports.
// Limit the hook to loading the project's shared engine and T3 test simulator.
import { registerHooks } from "node:module";
import { extname } from "node:path";

const hook = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.endsWith(".ts") && specifier.startsWith(".") && !extname(specifier)) {
      return next(specifier + ".ts", context);
    }
    return next(specifier, context);
  }
});
export const { autoAction, chooseBid } = await import("../../shared/ai.ts");
export const { createDeck, sortCards, takeCards } = await import("../../shared/cards.ts");
export const { canBeat, detectCombo, isBomb } = await import("../../shared/rules.ts");
export const { VARIANTS } = await import("../../shared/types.ts");
export const { settle, simulateGame } = await import("../shared/ai-sim.ts");
hook.deregister();
