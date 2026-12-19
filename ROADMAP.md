# Roadmap

Planned work. See [DEV.md](DEV.md) for current architecture.

## Data safety

Local-only app, no cloud, no backup — losing the SQLite DB means losing every character. These items harden that.

- [x] **Back up before migrating.** Snapshots `prophecy.db` → `prophecy.db.bak` (via `VACUUM INTO`) before `useMigrations` runs; prod restores it on failure instead of wiping, and drops it on success. See [src/db/backup.ts](src/db/backup.ts).
- [x] **Export / import characters.** Versioned JSON export (share sheet) + import (document picker); adds imported characters as new entries. Pure serialize/validate core is unit-tested. _Media (avatar/portrait) not embedded yet — a future version can base64-embed them._
- [ ] **Production migration-failure UX.** Replace the bare error screen with actionable options: retry, restore backup, export-then-reset. Avoid leaving the user stuck.

## Migration process

- [x] **Forward-migration tests.** Seeds a DB at each prior schema version and replays the remaining `drizzle/*.sql` against better-sqlite3, asserting success. Catches NOT-NULL-without-default, CHECK violations against existing rows, and journal/`.sql` drift. See [src/db/migrations.test.ts](src/db/migrations.test.ts).
- [ ] **Migration authoring guidelines.** Document the safe-change rules in DEV.md: additive columns with defaults, avoid tightening constraints on existing columns, never hand-edit `drizzle/` artifacts.
- [ ] **Add a `db:generate` script** to `package.json` wrapping `drizzle-kit generate` (currently a bare `bunx` command).

## Performance

- [ ] **Cache prepared statements in the driver.** Every non-`run` query in
  [src/db/client.ts](src/db/client.ts) does `prepareAsync` → `executeForRawResultAsync`
  → `finalizeAsync`, so identical SQL is re-compiled on every call. That matters
  because the app is subscription-heavy: a character tab holds seven to nine
  `useLiveQuery` subscriptions, and drizzle refetches on any write to a watched
  table — one wound tap re-runs, re-prepares and re-finalizes the lot.
  _Sketch:_ a `Map<sqlText, SQLiteStatement>` in front of `execute`, finalizing
  on `closeConnection()` so a restore can still swap the file underneath.
  _Why it is not done yet:_ **nobody has measured it.** It was inferred from
  reading the driver, not from a profile, and it sits on the path every single
  query in the app takes — the worst place to trade correctness for a win of
  unknown size. The failure modes are real: a statement outliving its
  connection across the lock-retry reopen, and cache growth on the parameterized
  `inArray` queries, whose SQL text varies with the number of ids.
  _Do this in order:_ profile a real device first (a stat stepper on a character
  with a full sheet is the loudest case), and only then cache — the repository
  harness added in [test-db.ts](src/repositories/test-db.ts) can now cover the
  lifecycle. **If a tester reports the sheet feeling sluggish on a low-end
  Android while everything else is fine, this is the first suspect.**

## Game content

- [x] **Manage spells** — spellbook with catalogue + editor, disciplines, reserve & spheres.
- [x] **Money** — the four Drac coins tracked on the sheet.
- [x] **Armor & shield catalogues.** Armor gained weapon-level fields (category, prerequisites, creation, encombrement) and a real catalogue picker (was a blank-only inline editor). Shields added end-to-end: table, catalogue, editor/card, independent equip slot, enchant target, export/import. `data-src/armor.csv` / `shield.csv` are seeded with real rulebook rows; extend them as more gear is added.
- [~] **Avantages & désavantages.** The sheet half is done end-to-end: the
  `traits` table (one table, `kind` discriminates), the point pool
  ([lib/trait-pool.ts](src/lib/trait-pool.ts) — désavantages grant, avantages
  spend, the balance may go negative), a catalogue picker with a tier dialog for
  the entries the rulebook prices at several levels, the editor modal, and
  export/import. Deliberately NOT in the campaign projection: what a character is
  bad at is not roster data.
  _Remaining, in order:_
  1. [x] **The rulebook rows — DONE.** All 83 entries of the base rulebook are in
     `data-src/traits.csv`: 50 désavantages (15 communs, 15 rares, 10 enfants,
     10 anciens) and 33 avantages (22 généraux, 5 enfants, 6 anciens), each with
     its `effetJeu` summary, its `precision` prompt where the entry is a blank
     the player fills, and its `evolutif` flag. Supplements would extend the same
     CSV.
  2. **The Augures — a table the app should own, not print.**
     « Augure favorable » (avantage général, 3 points) grants **cercles de
     Tendance** and **Compétence bonuses** according to the character's Augure of
     birth. Today the whole table is inlined into that entry's `effetJeu` as
     prose and the pick dialog only asks which Augure, as free text — enough to
     read, useless to compute.
     _Why it deserves its own model:_ an Augure is not trait data. It is a
     **property of the character** (every character has one, whether or not they
     took this avantage), it feeds character CREATION — the bonuses land after
     the base profile and before the Points de Compétence are spent — and the
     tendance cercles it grants are the same `dragonSub` / `fataliteSub` /
     `hommeSub` columns the sheet already has. The natural shape is an `AUGURES`
     constant in `constants/prophecy.ts` (key + label + cercles + bonuses), a
     `characters.augure` column, and the avantage merely pointing at it.
     _The table, as parsed from the rulebook_ — cercles first, then the
     Compétence bonuses:

     | Augure | Cercles de Tendance | Bonus |
     |---|---|---|
     | Le fataliste | Fatalité +5 | +1 à une Compétence d'Influence, +1 à une Compétence de Communication |
     | Le volcan | Dragon +4, Fatalité +1 | +1 à deux Compétences de Combat |
     | Le métal | Dragon +3, Homme +2 | +1 à une Compétence de Combat, +1 à une Compétence de Technique |
     | La cité | Dragon +1, Homme +4 | +1 à deux Compétences de Communication |
     | Le vent | Dragon +4, Homme +1 | +1 à deux Compétences de Mouvement |
     | L'océan | Dragon +5 | +1 à une Compétence de Théorie, +1 à une Compétence de Pratique |
     | La chimère | Dragon +3, Homme +1, Fatalité +1 | +1 à une Sphère, +1 en Magie instinctive |
     | La nature | Dragon +4, Fatalité +1 | +1 à une Compétence de Mouvement, +1 à une Compétence de Pratique |
     | La pierre | Dragon +5 | +1 à une Compétence de Combat, +1 à une Compétence d'Influence |
     | L'homme | Homme +5 | +1 à une Compétence de Communication, +1 à une Compétence au choix (sauf Sphères et Disciplines) |

     Le volcan and La nature carry the SAME cercles (Dragon +4, Fatalité +1) and
     differ only in their bonuses — checked against the book, not a transcription
     slip.
     The same treatment is owed to **« Héritage draconique »** (avantage général,
     6 points), whose Faveur is rolled on a D10 table currently inlined into its
     `effetJeu` the same way — nine Faveurs, one per Great Dragon, plus a reroll.
     `GREAT_DRAGONS` already exists in `constants/prophecy.ts`, so that table is
     a Faveur label per dragon key away from being real data.
     Every bonus is « à une Compétence de <catégorie> » — a CHOICE, not an
     assignment — so applying one means asking the player which compétence, from
     a category taxonomy the app does not model yet (Combat, Mouvement, Théorie,
     Pratique, Technique, Communication, Influence). That taxonomy is also what
     « Incompétence » (désavantage rare) needs, so the two land together.
  3. **Mechanical effects.** Traits are descriptive today: nothing computes from
     one. Once the full list exists, the shape of what they actually do is
     knowable, and the ones granting a flat bonus/malus should write an `effects`
     row rather than grow a second modifier engine. Some of them are `RollContext`
     work instead («&nbsp;2 dés sur tout ce qui touche au MENTAL&nbsp;» — see the
     dice roller entry, whose `dice` / `diceMode` fields exist for exactly this).
  4. **Creation-time quotas.** The rulebook's rules — an « Ancien » takes two
     Communs and one Rare, a minimum point count per age bracket — need a
     character age the sheet does not record, and belong to a creation flow.
     Nothing is enforced today, on purpose.
  5. **Catalogue propagation.** Picked rows carry `presetId` + `presetRevision`
     like spells do, and nothing consumes them yet (same flow, same blocker).
- [~] **Statuts de caste.** All 40 rungs are in. The ladder each caste climbs (« Statuts et
  expérience »), 1 through 5. Done: `characters.statut` (0 = aucun Statut),
  the generated catalogue (`data-src/statuses.csv` → `status-catalog.gen.ts`,
  keyed by caste + niveau, carrying the rung's `requis`, its bénéfice, the named
  Technique the rulebook prints in italics and the level's asterisk note), the
  lookup ([lib/statut.ts](src/lib/statut.ts)), the chip + rung dialog beside the
  caste on the character home, the field next to the caste on the Identité form,
  a Catalogues tab, and `STATUT` as a formula variable. Off the campaign wire on
  purpose, like the traits. _Remaining:_
  1. **Mechanical bénéfices.** Descriptive today, like the traits — « bonus de 2
     à tous ses jets d'attaque et de parade » (Maître d'armes) and « la
     Difficulté de tous ses jets de combat est réduite de 5 » (Grand maître
     d'armes) are `RollContext` work, and land with the traits' own mechanical
     pass rather than as a second engine.
  2. **Prerequisites are prose and stay prose.** Half of a `requis` names no
     particular column (« une Compétence d'arme à 6 » is any of them, « 40 points
     dans les Compétences Physiques » is a sum) and most of them count Privilèges
     de caste, which the app does not model. Checking one against the sheet waits
     on both.
  3. ~~**Les Ordres Noirs — black ladders.**~~ Done. `characters.darkOrders`
     switches the lookup to the caste's black ladder (`statuses.csv`
     `ordresNoirs` = oui), and a caste with none falls back to the normal one.
     Typed in from *Les Secrets de Kalimsshar*: Combattant, Érudit, Protecteur,
     Mage, Artisan, Commerçant, with their black privilèges. The Voyageurs and
     the Prodiges have NO black ladder by the book, so the fallback is the rule
     there, not a gap.
  4. **Hidden values survive a caste change.** Clearing the caste hides the
     Statut field and the « Rejoindre Les Ordres Noirs » checkbox but keeps what
     was stored, so choosing a caste again brings both back. Harmless today —
     every reader returns nothing without a caste. If « Sans Caste » should never
     carry them, `fromFormValues` resets both when the caste is empty.
- [~] **Privilèges de caste.** Per-caste capabilities, counted by the Statut
  ladder's `requis` (« 2 Privilèges de caste »). The CATALOGUE half is done:
  `data-src/privileges.csv` → `privilege-catalog.gen.ts`, one row per (caste,
  privilège) under the rulebook's two headings (`famille` = `caste` | `annexe`),
  browsable on its own Catalogues tab. ALL EIGHT castes typed in, 86 entries:
  most run 8 + 3, the Prodiges 9 + 3 (one « don » per Great Dragon, matching
  `GREAT_DRAGONS` exactly), three castes 7 + 3 (see below). Every row carries
  `rulebook`, so a supplement's privilèges sort in beside these.
  _Remaining, and blocked on rules rather than on code:_
  1. **Two entries still missing.** The Érudits and the Protecteurs each carry 7 privilèges de caste where the other non-Prodige
     castes carry 8, and in both cases the gap falls on a page boundary in the
     scan — between « Calligraphie officielle » and « Linguistique » for the
     Érudits (an entry starting D–K), between « Défense » and « Influences » for
     the Protecteurs (E–H).
  2. **The currency.** The bracketed number is a cost, but NOT out of the
     avantages' pool — privilèges are paid for with expérience, which the sheet
     tracks as two bare counters (`xpTotal` / `xpSpent`) and nothing else. A
     character cannot take a privilège until that budget has a shape, which is
     why there is no table and no acquisition flow yet.
  3. **Does an « annexe » count toward « X Privilèges de caste »?** The rulebook
     names the family explicitly in the Statut requirement, which reads as "no".
     Undecided until more castes are transcribed.
  4. **The Statut counter.** Showing « 3 / 4 privilèges » against the next rung
     is the one place the two systems meet; it needs the required number as a
     real column rather than parsed out of the `requis` prose.
  5. **Renommée.** « Notoriété » (Commerçant) raises it by 1 — a stat the sheet
     does not have at all.
- [ ] **Wire `encombrementMalus` into rolls.** Currently stored/displayed only — not folded into `lib/modifiers` like the wound malus is.
- [~] **Dice roller in context.** Done for **compétences**: tapping a skill's TOT
  opens the roller against it and rolls a D10 at once, with the difficulté
  prefilled at 15, « Confirmer » for a 10 or a 1, and the tendance trio selectable
  so the kept die becomes the roll. The rules live in [lib/roll.ts](src/lib/roll.ts)
  and the header button still opens the free-form roller — context arrives ONLY by
  tapping a value and dies with the dialog, like the results.
  Done too for **caractéristiques and attributs**: tapping a tile on the Fiche
  rolls it, adding the modifier the tile's badge deliberately doesn't show in
  full (the wound malus is badged once per character, not per stat). Every
  context is built in [lib/roll-context.ts](src/lib/roll-context.ts) so the
  confirm rule lives in one place. **An attribut confirms on itself** — the rule
  names the compétence or the caractéristique, and a bare attribut roll has
  neither.
  A test can throw **several D10** — a « Dés » field plus a Garder / Sommer
  toggle, since effects grant both readings and the sheet models neither yet.
  `RollContext.dice` / `.diceMode` are the hooks for when traits land («&nbsp;2 dés
  sur tout ce qui touche au MENTAL&nbsp;»): the builder will set them and no screen
  will learn the rule twice.
  Done for **weapons** as well: the attack total in a weapon's detail is the roll
  button, going through `weaponRollContext` — an attack IS its compétence's roll,
  so the weapon only names it. A weapon with no compétence linked, or naming one
  that no longer exists, has no total and stays unrollable.
  The attack total rides on the collapsed row as a [`<TotalBadge>`](src/components/ui/total-badge.tsx)
  — the very component a spell's score uses, so the two rows can't drift — and
  the badge IS the roll button: it rolls, the row around it still expands. The
  GM's NPC weapon cards roll the same way, being the GM's own local rows.
  **Spells** roll from the same badge, through `spellRollContext`: the score's
  terms each become a part (sphère, discipline, wound, clé), the difficulté
  prefills from `spells.difficulty` — falling back to 15 when the spell carries
  none — and **the discipline is what confirms** a 10 or a 1.
  For gear the badge is the ONLY roll button: an expanded card shows its
  breakdown as a reading and offers no second control, since two ways to make one
  roll on one card is a question the player shouldn't have to answer.
  A **cast** follows the magic rules on top: Miracle / Contrecoup naming, no +5,
  and on the tendance trio the discarded dice can backlash — see the `readDice`
  paragraph in [CLAUDE.md](CLAUDE.md). Each die owing a reroll gets its own
  « Confirmer » row, because which die produced which outcome is the whole point.
  _Remaining:_ the stat tiles on the dashboard, which stay a reading for
  now; plus the UI that builds
  a multi-part context (MEN + VOL, optionally + a tendance die) — `RollContext.parts`
  is already a list precisely so that needs no type change. Whatever gets added
  must name its own `confirm` value: no rule says which part of a sum a 10 is
  confirmed against. Still no roll history — results are forgotten on close.
- [x] **« Lancer le sort » — the cast flow.** _Landed:_ « Lancer le sort » in
  `<SpellDetail>` opens [cast-spell-dialog.tsx](src/components/magic/cast-spell-dialog.tsx):
  the player types the RESULT (the NR follows from the one rule in `lib/roll`),
  durée and cibles resolve, and the two boxes stay off by default. The pool
  question is answered by asking every time — sphère, réserve or a reserve
  object ([lib/cast.ts](src/lib/cast.ts) `castPools`). The effect is an `effects`
  row linked by `spell_id` with its `nr`, pre-filled from the spell's `modificateurs`; « Déclencher »
  on an enchant row is the same flow off the enchanter's stored roll. Both
  writes are one transaction ([repositories/cast.ts](src/repositories/cast.ts)).
  The original brief follows. The last piece of the spell
  breakdown layer; everything it needs is already in place. Today a durée renders
  symbolically (« 1 + NR jours ») because NR belongs to a *cast*, not to a spell:
  `FormulaVars.nr` is the one resolver nothing fills. An earlier inline "NR
  obtenu" field on `<SpellDetail>` was **removed on purpose** — the number is
  worth entering as part of casting, not as a stray field, so don't re-add it
  standalone.
  _Agreed flow:_ a button on the spell card opens a `<DsDialog>` showing `total`
  vs `difficulté` → the player enters the NR they rolled → durée / cibles resolve
  through `spellFormulaResult` → **two checkboxes, both OFF by default**:
  ☐ déduire le coût de la réserve, ☐ créer l'effet. Nothing fires on its own; a
  player who prefers doing it by hand ignores the button entirely.
  _Why the pieces fit:_ `TIME_UNITS` was merged into one list ([src/constants/prophecy.ts](src/constants/prophecy.ts))
  precisely so a durée in semaines or cycles can become an `effects` row with no
  conversion step. 70% of catalogue spells carry a machine-readable `duration`;
  the rest state it in `inGameEffect` and the dialog should simply not offer the
  effect checkbox for those.
  _Open questions:_ **which pool the coût comes from** — `reserveMagiqueCurrent`,
  the per-sphere current, or a `magic_reserves` row — is a real rules choice, not
  an implementation detail, so the dialog asks: the player taps one pool or
  several, the coût is split in tap order (lib/cast `splitCost`), and a shortfall
  is shown, never blocked, never taken. And the deferred
  `bonus` column (« +5 à Discrétion ») was left out on purpose, so the created
  effect starts from prefilled, editable text rather than a parsed target.
- [ ] **Authored modifiers — one grammar for every catalogue.** Agreed design;
  supersedes the deferred `bonus` column above. 84 of 338 spells grant a
  bonus/malus in `effetJeu`; faveurs, statut rungs, avantages, privilèges and
  manœuvres do too. They all share ONE `modificateurs` CSV column, one pure
  parser in `lib/`, and one generator validation:
  `skill:Discretion=+5`, `all=1+NR ; init=+1`, `attribut:?=+1` (`?` = the
  player picks the target when the effect is created, like PF2e's ChoiceSet),
  `combat:difficulte=-5` (a new Difficulté target, which reaches `lib/roll`).
  Values are `lib/formula` formulas with each source's opt-ins (NR for spells
  and enchants, NR + TENDANCE for faveurs, STATUT for rungs). **Authored, never
  scraped** — the same rule as `duration`; what the grammar cannot hold
  (immunities, conditions, damage, « la moitié de la Sphère ») stays prose in
  `inGameEffect` and gets no modifier.
  _Three lifetimes, decided by the source, not the grammar:_ **timed** (a cast,
  a trigger, « Utiliser la faveur ») → an `effects` row with its durée, the NR
  frozen at cast time; **while held** (statut, avantages, privilèges, equipped
  items) → derived at read time and merged into the effects every reader
  already takes, never stored — `syncItemBonus`'s stored row is the odd one out
  and can move over later; **one roll** (manœuvres, conditional bonuses
  « en milieu urbain ») → a toggle in the dice roller, never auto-applied.
  _Add and multiply, in one fixed order:_ `physique=x3` exists (spells and
  faveurs that triple an attribut), so a modifier is `+n` or `xk`. To stay
  order-free a multiplier applies to the **sheet value only**, then the flat
  ones add: `effective = base × Πk + Σn`. Nothing is written back to the sheet
  (the row keeps its op, an `effects.op` column, default `add`), and because
  modifiers already fold into a caractéristique before a formula's multiplier,
  a tripled attribut reaches skill totals and `FOR x2` formulas with no extra
  case. Two multipliers compound (×3 ×2 = ×6) — rare, and the player decides,
  as below. A halving (« divisée par deux, arrondie au supérieur ») and a
  « passe à 10 » override wait for a real catalogue entry before getting a
  syntax. _No stacking rule:_ everything adds up and **the
  player decides** — they delete or zero an effect the table rules out; there
  are too many cases for the app to arbitrate. _Source link:_ deletable rows
  keep their FK column (`spellId`, `enchantId`, `itemId`); catalogue-identified
  sources (a faveur, a technique) get one text `sourceRef` (`favor:brorne-3`)
  rather than a column each. _Targets other than the caster_ (`ally`/`enemy`
  tags) are advisory: « Sur moi » off by default; on a GM device it could land
  on an NPC. An enchant on an object targets that object
  (`weapon:<id>:damage`). _Order:_ grammar + spells (the cast dialog pre-fills
  its effect) → faveurs → while-held passives → roller toggles.
  _Landed:_ the grammar, the spells' column (35 sortilèges authored) and the
  pre-fill. A situation note rides after the value — `skill:Orientation=+5
  [en milieu urbain]` — and lands in the effect's label: the bonus counts, the
  player judges when. Left out on purpose until targeting lands: maluses on a
  victim. Left as prose: protection, initiative, attack rolls, difficulties
  imposed on others, the Chance attribut, piecewise values (Force de la nature).
- [x] **« Mettre à jour depuis le catalogue » — propagate rulebook corrections
  to spells players already picked.** Provenance (`spells.preset_id` +
  `preset_revision`, the preset's content fingerprint from `lib/preset-revision`)
  is the signal; a row with no `preset_id` is the player's own and is never a
  candidate — that asymmetry is the safety property, and provenance is **never
  inferred from a name match**. `planSpellSync(rows, presets)`
  ([lib/spell-sync.ts](src/lib/spell-sync.ts), pure + tested) splits the
  difference two ways: a column the sheet left EMPTY that the catalogue now
  fills is applied without a question (nothing of the player's is at stake),
  while two values that disagree are a conflict. The decision is **per
  sortilège, not per column** — a spell is read as one paragraph, and "my effect
  but their durée" is a state nobody can check afterwards. `cleParfaite` and
  every in-play value stay outside it. The current revision is stamped on
  decline as well as on accept, so a refused change stops being offered until
  the entry actually moves again.
  The sweep is **app-wide** ([catalog-sync.tsx](src/app/catalog-sync.tsx),
  reached from the Catalogues tab's overflow): a correction lands for every
  sheet at once, and a GM holding a dozen NPCs would otherwise walk the same
  dialog a dozen times. One transaction for the whole plan
  ([repositories/spell-sync.ts](src/repositories/spell-sync.ts)).
  _Agreed non-goals:_ no undo beyond `prophecy.db.bak`; a spell newly added to
  the catalogue does nothing (the player picks it); a spell removed from the
  catalogue leaves the row alone.
  _Deliberately absent:_ **no backfill for rows predating the columns.** They
  read as hand-made forever. Beta sheets hold a handful of spells and re-adding
  them is cheaper than a name-matching heuristic that quietly mis-classifies the
  spells renamed during the rework.
  _Same gap, not addressed:_ weapons / armor / shields carry no revision at all,
  so a correction there is unpropagatable by any means. Adding one is the same
  three lines in the generator, if it ever matters.
- [ ] **Re-test the catalogue previews on web/desktop after the PWA merge.** The
  expandable preview rows (`<CatalogRow>` + the shared `*Detail` bodies) were
  verified by typecheck, the test suite and a full **web bundle**, but not by
  clicking them in a browser: on this base expo-sqlite's *sync* web bridge dies
  at boot (`SharedArrayBuffer is not defined`, then `Sync operation timeout`), so
  the exported app never reaches a screen. Once the async sqlite-proxy / PWA work
  lands, re-check on web specifically: the `+` `IconButton` nested inside the
  row's `Pressable` (that both fire correctly and the tap targets don't overlap),
  and the Snackbar's « Modifier » action.

## Web target

- [x] **`Alert.alert` is a no-op on web.** react-native-web ships `class Alert { static alert() {} }`,
  so on the web build every confirmation and every error popup silently did nothing: the
  destructive confirms (supprimer un personnage / une table / une arme, relancer
  l'initiative) never appeared, so their `onPress` never ran and the button read as dead,
  and the `Alert.alert('Erreur', …)` surfaces (join campaign, `attachServer`) swallowed the
  message.
  _Shipped:_ [`@/lib/alert`](src/lib/alert.ts) — react-native's exact signature, so each of
  the 26 call sites changed **one import line**. It renders a
  [`<DsDialog>`](src/components/ui/ds-dialog.tsx) on **every** platform rather than
  platform-splitting: a `Platform.OS` branch leaves one half that the other platform's
  developer never exercises, which is how the web half rotted unnoticed in the first place.
  The queue + the button split are pure and unit-tested; `<AlertHost>` renders them under
  `<PaperProvider>`; an ESLint `no-restricted-imports` rule blocks the react-native `Alert`
  from creeping back; `e2e/alerts.spec.ts` proves the confirm on the real web export.
  _Traded away, knowingly:_ iOS's free destructive-red (re-applied as `colors.error`) and the
  OS alert's focus trap / VoiceOver announcement — Paper's `Portal` sets the roles but is not
  equal to a native alert. **If a screen ever needs an alert over react-native's `Modal`**
  (only `qr-scanner.tsx` uses one), it will not show: that is a real window, not a portal.

## Campaign mode

A GM's table is local-first (NPCs, sheets, initiative — no network); the relay
server (see [docs/campaign-protocol.md](docs/campaign-protocol.md)) is the
optional bonus that adds the players' characters. Shipped: DB tables, wire
protocol + socket client, app-level live-broadcast provider, local+remote roster
merge, character detail sheet, join disclaimer, privacy policy.

- [x] **Local-first table (phase 1).** `createLocalTable` (no server, no code),
  `attachServer` later; roster = `mergeRoster(local, remote)` with the local
  entry winning; `characters.kind` PC/NPC + "Nouveau PNJ" straight from the
  salon; GM NPCs no longer round-trip through the server (`campaigns.share_npcs`,
  off by default).
- [x] **Phase 2 — full local NPC sheet.** The GM sheet renders the local rows
  for its own NPCs on top of the projection: armes (damage formulas resolved
  with the wound/effects modifier), armures, boucliers, sorts. Remote players
  stay projection-limited by protocol.
- [x] **Adding a bonus/malus to a PNJ from the table.** Creating AND editing an
  effect now happen in [`<EffectDialog>`](src/components/effect-dialog.tsx), owned
  by `<EffectsCard>` — so both callers (the Fiche, `<NpcInPlayEditor>`) get the
  same surface and the GM never leaves the campaign screen. The `effect/[eid]`
  modal route is gone with it. The dialog **drafts**: nothing is written until
  « Enregistrer », where the old flow inserted a blank row up front and left a +0
  effect behind whenever the editor was backed out of.
- [ ] **A quick-created PNJ has no wound boxes and no initiative dice.**
  `createNpc` ([src/repositories/campaigns.ts](src/repositories/campaigns.ts))
  builds the character with a name only, so every `*Max` column keeps its `0`
  default. `<HealthSection>` then draws `Bullets count={0}` (a bare `—`), so the
  GM can never tick a wound and `woundMalus` is pinned at 0 for that PNJ; with
  `initiativeMax` 0, `rollInitiativeFor` skips it and it never enters the turn
  order. The malus plumbing itself is fine — there is simply nothing to fill.
  _Fix:_ seed rulebook defaults in `createNpc` (needs the per-level box counts
  from the rulebook — **to check**), and/or let `<NpcInPlayEditor>` set the
  maxes inline so the GM doesn't have to leave the table for the full sheet.
- [ ] **Phase 3 — co-GM.** `share_npcs` publishes the NPCs already; a second GM
  seat needs server-side work (a second gmToken, ownership rules).
  - [ ] **Per-die icons stay local — revisit for the co-GM.** Each initiative die
    can carry an icon saying what granted it (off hand, sort, action retardée).
    Deliberately NOT projected: a GM doesn't need it for a *player's* character,
    and it would widen the wire for people who never asked. A co-GM reading the
    host's PNJs is the one case that wants it — at which point the icon key (an
    enum, never free text) joins the projection and `SHARED_SCHEMA_VERSION` goes
    to 4 (v3 went to `initiative.usage`). Until then the column is device-local.
- [ ] **The turn number on the wire.** `campaigns.round` (« Nouveau tour ») is
  GM-local. Sending it to the players would let a player's Fiche show « Tour 3 »
  and free its spent dice when the GM starts a new turn — the first GM → player
  frame, since the protocol is one-way today.
- [ ] **Parade reads as an attack in the roller.** The cumul is applied on its
  own to weapon rolls (attaque) and to Esquive (défense); a parade is a weapon
  roll, so the player raises its Difficulté by hand for now.
- [ ] **A one-tap « Engagement » button.** Suspending the wound malus is a
  generic effect today (target « Malus de blessures annulés », ended by hand).
  The Combattant/Mage/Prodige/Protecteur privilège — every malus, one full turn,
  once per combat — could become a button on the Blessures section that creates
  that effect pre-filled. Nothing tracks the « once per combat » on purpose.
- [ ] **Server: `initiative.usage`.** Mirror the optional field in the relay's
  pydantic `app/schemas.py` (tolerant reader — only needed if it validates nested keys).
- [x] **Phase 4 — docs.** `docs/campaign-protocol.md` gained a Scope section (the
  relay is optional, the roster is a local-first merge, NPCs are opt-in);
  PRIVACY.md and README describe the serverless table. PRIVACY's permissions
  section was also wrong — it claimed none were requested, while the QR scanner
  uses the camera and the avatar picker the media library.

- [x] **Ghost roster entry when a player switches shared character while live.**
  Fixed by protocol v2 (multi-share): the broadcaster
  ([src/hooks/use-campaign-live.tsx](src/hooks/use-campaign-live.tsx)) diffs the
  shared set on every run (`diffShares`) and sends `unshare` for removed uuids
  on the live socket; unchecking while paused purges via
  `unshareFromServer` ([src/repositories/campaigns.ts](src/repositories/campaigns.ts)).
- [ ] **GM device holds two sockets while broadcasting PNJs.** The screen-scoped
  roster socket ([src/hooks/use-gm-roster.ts](src/hooks/use-gm-roster.ts), via
  `GmRosterProvider`) and the app-level live-broadcast socket
  ([src/hooks/use-campaign-live.tsx](src/hooks/use-campaign-live.tsx)) both
  connect with the gmToken, so the server fans every roster/update frame out to
  both — harmless duplicate traffic on a private server, but wasteful. _Fix
  later:_ merge them (one GM socket serving both the roster UI and the PNJ
  broadcast), or teach the broadcaster to feed the roster context.
- [ ] **Auto-resume broadcasts on launch** (current behaviour, by choice): the
  app reconnects and pushes on startup if it was live. Revisit if a "start
  paused, confirm to resume" step is wanted for privacy.
- [ ] **Watch: swipeable tabs keep three roster lists mounted.** The Compagnie's
  Attributs / Compétences / Tendances tabs are three pages of a
  [`<TabPager>`](src/components/ui/tab-pager.tsx), so each has its own
  `FlatList` over the same roster ([roster-list.tsx](src/components/campaign/roster-list.tsx)).
  Pages mount lazily, but once a GM has visited all three they stay mounted —
  three windowed lists of tall cards (rings + skill groups) instead of one.
  Fine on the tables tested so far; **if a GM with a big table (approaching the
  server's 16-projection cap, or many spawned NPCs) reports stutter when
  swiping, this is the first suspect.** Fixes, cheapest first: drop
  `initialNumToRender` on inactive pages, unmount pages more than one away from
  the active one, or hoist the list so the three tabs share one instance and
  only the card BODY swipes. Same shape applies to Magie and Inventaire, but
  their pages are far lighter.
