// SPDX-License-Identifier: GPL-3.0-or-later
// Terrain names to materials (for the Plain and Tiles painters) and to the art kit's room kinds.
// The last recognised word wins, so "Deep Forest" is forest and "City Sewers" is sewer.

const WORDS = {
  floor: "indoor indoors inside building metal house hall room shop inn temple library cellar tower",
  street: "city town road path trail street bridge lane village market square castle fort yard gate",
  ruins: "ruins ruin",
  grass: "field plateau grass plain plains meadow farm garden park steppe moss orchard",
  hills: "hill hills",
  forest: "forest lightforest darkforest thickforest jungle taiga wood woods grove thicket tree trees",
  swamp: "swamp marsh mire bog fen",
  water: "water river stream swim noswim lake shallow pool pond coast shore",
  deep: "ocean underwater sea abyss",
  sand: "desert dunes dune sandy sand beach wasteland waste barren",
  snow: "tundra ice snow glacier frozen arctic",
  rock: "mountain mountains rock stone cliff cliffs peak crag",
  cave: "cave caves underground shadow crystal cavern grotto tunnel mine mineshaft burrow subterranean underdark",
  sewer: "sewer sewers cistern drain",
  catacomb: "catacomb catacombs crypt tomb ossuary necropolis",
  lava: "lava magma fire volcano molten brimstone inferno",
  sky: "air cloud sky astral void",
};
const BY_WORD = new Map();
for (const [material, words] of Object.entries(WORDS)) for (const w of words.split(" ")) BY_WORD.set(w, material);

const KIT = {
  floor: "indoor", street: "city", ruins: "city", grass: "field", hills: "hills", forest: "forest",
  swamp: "forest", water: "water", deep: "water", sand: "desert", snow: "mountain", rock: "mountain",
  cave: "cave", sewer: "cave", catacomb: "cave", lava: "cave", sky: "unknown",
};

// Default fills, used where no art is drawn. They sit well on dark and light themes.
const FILL = {
  floor: "#6f7d86", street: "#8b9493", ruins: "#8a8172", grass: "#5f9466", hills: "#8c9a5b", forest: "#3f7356",
  swamp: "#617257", water: "#3f7f9e", deep: "#2c5874", sand: "#b7a06d", snow: "#b9cbd0", rock: "#7d7f88",
  cave: "#5d5568", sewer: "#58675c", catacomb: "#6b6070", lava: "#b45a3c", sky: "#7fa4b8",
};

export function materialFor(terrain) {
  const words = String(terrain ?? "").toLowerCase().replace(/^sect_/, "").split(/[^a-z]+/);
  for (let i = words.length - 1; i >= 0; i--) {
    const m = BY_WORD.get(words[i]);
    if (m) return m;
  }
  return "floor";
}

export const kitFor = (material) => KIT[material] ?? "unknown";
export const fillFor = (material) => FILL[material] ?? FILL.floor;
