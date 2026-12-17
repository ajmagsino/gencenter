# Adapter: your product and cast library

## Products: `library/products/<folder>/` (path in `library.products`)
| File | Required | What |
|---|---|---|
| `PRODUCT.md` | yes | Facts you can state (specs, counts, mechanism), the offer rule, guarantee, and a **do-not list**. The writer and the fact check treat this as the source of truth |
| `pack.png` | yes for product shots | One clean photo of the real pack/product: the reference for every frame that shows it |
| `SAYABLE.md` | strongly advised | Outcome lines the brand stands behind, one per line, tagged `[PDP]` / `[LIVE]` / `[NEW]`, ticked `[x]` by a human. Only ticked lines count as facts. Without it the clone is accurate but flat |
| `LABEL.md` | advised | The label/mark described as geometry (shapes, colours, positions), never as words for a model to draw |
| `PAGE.md` | optional | Product page copy, as a second fact source |
| `product.json` | optional | `{"name","brand","form"}`; `name` is also the cast lock key |

Drafting `SAYABLE.md` for a user: pull candidate outcome lines from their product page and live ads, tag each, leave every box `[ ]`, and have them tick what they stand behind. Never tick for them.

## Cast: `library/cast/` (path in `library.cast`), optional
- `roster.json`: `[{"code","name","casting_call","gender","age_band","set":"core|novelty","product_lock":"<product name> or null"}]`
- `<code>/master.png`: the person's reference portrait; `<code>/CHARACTER.md` (optional): their locked identity block (face, hair, build, voice).

With `cast.one_product_per_face: true` (default), a face locked to another product is never offered, unlocked faces can be used but raise a lock decision, and novelty characters are exempt. Without a roster, every character is created NEW with a full written look and a generated master (`plates`), stored in the project's `cast/` folder; promote the good ones into your library afterwards.
