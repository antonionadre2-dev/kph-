/** Deterministic crops/resizes of the user-provided ZIP assets; no generated/redrawn media. */
export const HOME_ACCOUNT_ASSETS = {
  "house": {
    "src": "/home-account-showcase/house-370-0e89fa3ac36a.webp",
    "width": 370,
    "height": 218,
    "bytes": 19376,
    "sourceFile": "kraken-access-homes-v2.png",
    "sourceSha256": "87f4e8e65728a33cced454245df8997fd640afcb7d14ddd59ce9b03b1aeb4b09",
    "crop": {
      "left": 153,
      "top": 185,
      "width": 370,
      "height": 218
    }
  },
  "kai": {
    "src": "/home-account-showcase/kai-188-9a5d06b4955b.webp",
    "width": 188,
    "height": 188,
    "bytes": 10546,
    "sourceFile": "kai.webp",
    "sourceSha256": "865a8003c20f966534aaf2a195a674d39bfce8d5dc88e10dec643b6c6ccbb128"
  },
  "logo": {
    "src": "/home-account-showcase/logo-224-9f044b144630.webp",
    "width": 224,
    "height": 96,
    "bytes": 18404,
    "sourceFile": "logo.webp",
    "sourceSha256": "8821afc66d10704dfa5adc9c1ed28aa1fb15d92e6dfe293a0d85cddf0fe21a68",
    "crop": {
      "left": 4,
      "top": 283,
      "width": 1016,
      "height": 436
    }
  }
} as const;
