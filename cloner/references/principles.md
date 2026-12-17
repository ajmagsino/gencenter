# Principles: why the cloner works the way it does

**A proven ad is a solved problem.** Its hook, order of beats and shot rhythm already persuade a real audience. Every "improvement" to structure is an untested change to a tested ad. So the clone keeps the beats, the shot order and each shot's share of the runtime, and changes only what must change: the words (to your product's truth), the faces (to your cast), the product (to your real pack). When a reference shot stops fitting the new words, it is replaced with a shot that does the same job at the same length, not deleted.

**Fidelity needs precision where people usually guess.**
- *What a shot shows.* A model shown a whole video recognises the content but places it in the wrong shot. A model shown one shot's first and last frame does not. So shots are found by a scene detector and read from their own frames, in batches with exact-id checks.
- *When a word lands.* Cuts and captions sit on word boundaries. A transcriber's word times drift (half a second typical, two seconds at worst); forced alignment of a known script does not. Where shots go is decided by words, never by stretching beat durations.
- *Which facts are yours.* The writer is asked to use only the product folder, and a separate pass checks every claim against it. A writer grading its own claims passes them.

**Facts-only makes a clone flat; a "what we can say" list fixes it.** Winning ads sell felt outcomes ("calmer rides home", "lasts the week"). A spec sheet has none, so a facts-only rewrite keeps the structure but loses the engine. `SAYABLE.md` is the brand's own list of outcome lines it stands behind, each ticked by a human: the writer gets its emotion back without inventing claims.

**Spend follows approval, cheapest first.** Script → elements + voice → still start frames → clips. A start frame costs a fraction of a clip and fixes most problems (wrong person, wrong product, wrong room) before they are animated. Clips are about 80% of a clone's cost, so they run only on approved frames.

**Narrated ads have no on-screen speaker.** If the reference is a voiceover over footage, nobody on screen talks: a moving mouth under a narrator reads as broken. Video models follow a speech word in a prompt over a later negation, so speech words are removed from inherited prompts, not countered.

**The machine watches first.** Generated video fails in repeatable ways: talking, a morphing pack, extra fingers, drawn letters, a clip that freezes. An automated shot-by-shot review catches most of them in minutes; the human then spends attention on taste, not defects.

**The human's direction is permanent.** When the creative director directs a shot, that note is part of the shot from then on. Automatic fixes built from an older review must never overwrite it; every clip version stays restorable.

**Mirror, then measure.** The clone is a test of "this structure, our product". Ship it to test with soft flaws listed; fix hard defects before anyone sees it.
