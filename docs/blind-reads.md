# Species readability — blind-read record (2026-11-30 – 2026-12-01)

Method: the rendered image alone (production build, wilted state) was shown to a
fresh, unprimed AI conversation (ChatGPT, new conversation each time) with one
question: "What does this creature look like? List candidates with the reasons
for each." No species name or project context was given. The pass criterion,
set before the tests: the intended animal type must be the FIRST candidate
named. These are AI reviewers, not human user tests, and the identification is
at the animal-type level (e.g. "owl"), not the exact species.

| City | Intended | First candidate (blind) | Result |
|---|---|---|---|
| Tokyo | seahorse (Hippocampus kuda) | seahorse — three consecutive reads on successive builds; the final build also reproduced independently by the project owner with a second AI tool (Gemini), first answer seahorse | PASS |
| Osaka | octopus (Octopus vulgaris) | octopus, readability 90/100, "no hesitation" | PASS |
| Sapporo | brown bear (Ursus arctos) | bear ("if I must name one animal: bear"); muzzle emphasis added afterwards | PASS |
| Fukuoka | Eurasian eagle-owl (Bubo bubo) | owl / eagle-owl, 85/100 | PASS |
| Reykjavik | common raven (Corvus corax) | round 1: platypus (beak read as a flat bill) — FAIL; after rebuilding the beak as tapered tubes: raven, strongest candidate | PASS (round 2) |
| Sydney | koala (Phascolarctos cinereus) | koala, 90/100, "almost no hesitation about the head" | PASS |
| Naha | monarch butterfly (Danaus plexippus) | butterfly ("if asked what it is, I would answer: a butterfly character") | PASS |

Earlier failures that motivated this standard (2026-11-30, pre-rebuild builds):
the seahorse was read as "a pickle combined with a platypus" (Gemini) and as
"a giraffe, a kiwi and a kangaroo combined" (another chat) — zero of the early
blind reads named the seahorse. The rebuilds were iterated against this test.
