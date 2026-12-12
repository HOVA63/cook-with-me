/** OpenUI Lang programs the app writes itself, so even the landing screen is drawn by OpenUI. */

const clean = (s: string) => s.replace(/["\\\r\n]+/g, " ").replace(/\s+/g, " ").trim();

export const INTAKE_PROGRAM = `root = Intake()`;

export function loadingProgram(message: string, hint?: string): string {
  const h = hint ? `, "${clean(hint)}"` : "";
  return `root = Loading("${clean(message)}"${h})`;
}

export function noticeProgram(title: string, message: string, actionLabel?: string): string {
  const a = actionLabel ? `, "${clean(actionLabel)}"` : "";
  return `root = Notice("${clean(title)}", "${clean(message)}"${a})`;
}

/** A ready-made recipe, used by "Try a sample" so the app can be shown with no network at all. */
export const DEMO_PROGRAM = `root = CookFlow(recipe, pantry, [s1, s2, s3, s4, s5, s6])
recipe = Recipe("Shakshuka", "Eggs poached in a spiced tomato and pepper sauce. One pan, thirty minutes.", 2, "30 min", "easy", "🍳", 310, 18, 19, 5)
pantry = Pantry([i1, i2, i3, i4, i5, i6, i7, i8])
i1 = Ingredient("olive oil", "3 tbsp", false, "or any cooking oil")
i2 = Ingredient("onion", "1 medium")
i3 = Ingredient("garlic", "3 cloves")
i4 = Ingredient("red pepper", "1", false, "or 2 tbsp tomato paste for sweetness")
i5 = Ingredient("canned tomatoes", "400 g", false, "or 4 ripe tomatoes, chopped")
i6 = Ingredient("cumin", "1 tsp", false, "or paprika")
i7 = Ingredient("eggs", "4")
i8 = Ingredient("parsley", "a small handful", true)
s1 = Step("Dice the onion", "Halve and peel the onion, then dice it into small, even pieces about 1 cm wide.", null, "dice", "onion", ["onion"], "Leave the root end on while you cut so the onion holds together.")
s2 = Step("Mince the garlic", "Crush each clove with the flat of the knife, then mince it finely.", null, "mince", "garlic", ["garlic"])
s3 = Step("Soften the base", "Heat the oil in a wide pan over medium heat. Cook the onion and sliced pepper until soft and sweet, stirring often.", 420, null, null, ["olive oil", "onion", "red pepper"], "If the onion starts to brown, turn the heat down.")
s4 = Step("Build the sauce", "Stir in the garlic and cumin for 30 seconds until fragrant, then add the tomatoes and simmer until thick and jammy.", 600, null, null, ["garlic", "cumin", "canned tomatoes"], "Season now. The sauce should taste good before the eggs go in.")
s5 = Step("Poach the eggs", "Make four wells in the sauce and crack an egg into each. Cover and cook until the whites are set but the yolks still wobble.", 300, null, null, ["eggs"])
s6 = Step("Finish and serve", "Scatter over the parsley and bring the pan straight to the table with bread for dipping.", null, null, null, ["parsley"], "Eat it while the yolks are still runny.")`;
