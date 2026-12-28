// TODO Pixel Dictionaries (pet itself, water cup, calendar tools, and all other pixel-like sprites)
// Read docs/STRUCTURE.md for details
export const CAMPUS_DUCK_SPRITE = {
  id: "campus-duck",
  frameSize: { width: 24, height: 24 },
  assetBase: "./assets/duck",

  // for personalities
  personalities: {
    default: { tint: 0xffffff },
    calm: { tint: 0xe0f2fe },
    energetic: { tint: 0xfffbeb },
  },

  // Status and their png
  animations: {
    idle: ["./assets/duck/idle-0.png", "./assets/duck/idle-1.png"],
    walking: [
      "./assets/duck/walk-0.png",
      "./assets/duck/walk-1.png",
      "./assets/duck/walk-2.png",
      "./assets/duck/walk-3.png",
      "./assets/duck/walk-4.png",
      "./assets/duck/walk-5.png",
    ],
    walk_quack: [
      "./assets/duck/walk-0.png",
      "./assets/duck/walk-1.png",
      "./assets/duck/walk-quack-0.png",
      "./assets/duck/walk-quack-1.png",
      "./assets/duck/walk-quack-2.png",
      "./assets/duck/walk-5.png",
    ],
    sleeping: [
      "./assets/duck/sleep-0.png",
      "./assets/duck/sleep-1.png",
      "./assets/duck/sleep-2.png",
      "./assets/duck/sleep-3.png",
    ],
    interact_happy: [
      "./assets/duck/interact-trans-0.png",
      "./assets/duck/interact-trans-1.png",
      "./assets/duck/interact-0.png",
    ],
    // Index order: 0=center, 1..8=mid directions, 9=far left, 10=far up-left, 11=far down-left
    interact_eyes: [
      "./assets/duck/idle-1.png",
      "./assets/duck/interact-eyes-mid-up.png",
      "./assets/duck/interact-eyes-mid-up-right.png",
      "./assets/duck/interact-eyes-mid-right.png",
      "./assets/duck/interact-eyes-mid-down-right.png",
      "./assets/duck/interact-eyes-mid-down.png",
      "./assets/duck/interact-eyes-mid-down-left.png",
      "./assets/duck/interact-eyes-mid-left.png",
      "./assets/duck/interact-eyes-mid-up-left.png",
      "./assets/duck/interact-eyes-left.png",
      "./assets/duck/interact-eyes-left-up.png",
      "./assets/duck/interact-eyes-left-down.png",
    ],
    appease: [
      "./assets/duck/idle-1.png",
      "./assets/duck/appease-trans-0.png",
      "./assets/duck/appease-trans-1.png",
      "./assets/duck/appease-0.png",
    ],
  },

  // Expression png
  expressions: {
    happy: { src: "./assets/duck/expr-happy.png", offsetX: 0, offsetY: 0 },
    calm: { src: "./assets/duck/expr-calm.png", offsetX: 0, offsetY: 0 },
    tired: { src: "./assets/duck/expr-tired.png", offsetX: 0, offsetY: 0 },
    stressed: {
      src: "./assets/duck/expr-stressed.png",
      offsetX: 0,
      offsetY: 0,
    },
  },

  // props
  props: {
    water: { src: "./assets/duck/prop-water.png", offsetX: 14, offsetY: 8 },
    grass: { src: "./assets/duck/prop-grass.png", offsetX: 2, offsetY: 12 },
    reminder: {
      src: "./assets/duck/prop-reminder.png",
      offsetX: 13,
      offsetY: 2,
    },
  },
};
