# Wraithweave

A multiplayer mage game: mages weave the emotions of the dead (Rage, Fear,
Grief, Hope, Envy, Calm) into spells, in co-op dungeons and PvP, on PC and
console.

It is built on [gravemind](https://github.com/gustavares/gravemind-engine),
imported from a sibling checkout's source, the same way Revenant does it:

```
parent/
  gravemind-engine/   (git clone https://github.com/gustavares/gravemind-engine)
  wraithweave/        (this repo)
```

```
npm install
npm run check   # typecheck + tests
npm run dev     # the game in Vite, port 5190
npm run build   # dist/game/
```
