import { createLibrary } from "@openuidev/react-lang";
import { CookFlow, Dish, DishIdeas, Ingredient, Intake, Loading, Notice, Pantry, Recipe, Step } from "./components";

/**
 * What the model is allowed to draw. This is the library the spec and the system prompt come from.
 * Add or reorder props only at the end, so older generations keep rendering.
 */
export const library = createLibrary({
  id: "cook-with-me",
  root: "CookFlow",
  components: [CookFlow, Recipe, Pantry, Ingredient, Step, DishIdeas, Dish],
});

/**
 * What the browser can render: the model's library plus three screens only the app itself writes
 * (landing, loading, notice). The model never sees those three.
 */
export const appLibrary = createLibrary({
  id: "cook-with-me-app",
  root: "CookFlow",
  components: [CookFlow, Recipe, Pantry, Ingredient, Step, DishIdeas, Dish, Intake, Loading, Notice],
});
