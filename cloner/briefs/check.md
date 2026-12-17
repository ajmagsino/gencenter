# Task: fact-check an ad script against the product's source of truth

You check; you do not edit. Read `script.md` (the script), and the only allowed facts: `product/PRODUCT.md` and `product/PAGE.md` (if present){{sayable_check}}.

List every statement in the script (body beats and hooks) that states a specific fact or claim NOT supported by those sources: numbers, timeframes, studies, statistics, customer counts, stock counts, discounts, ingredients, specs, mechanisms of action, outcomes promised, guarantees, testimonials or names. Also list anything that breaks the product's do-not list. Ordinary persuasion and emotion with no factual claim is fine; do not list it.

Write `flags.json`: a JSON array, each
{"where":"B03 or H2","quote":"exact words from the script","issue":"invented|contradicts source|do-not list","detail":"one line: what the source says, or that it says nothing"}
An empty array if nothing.
