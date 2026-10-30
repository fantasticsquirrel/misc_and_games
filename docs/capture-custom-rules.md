# Capture the Globe: per-game custom rules

The Custom rules section in offline new-game setup and LAN room creation enables Commanders, Classic setup, Capital Cities, and Tactical deck for that game only. Standard (automatic setup with no optional rules) is the built-in starting point. You may save named presets and choose one as the default for future games on this device. The in-game Custom rules menu shows the active rules to players and spectators.

## Rule presets

The preset picker lists each preset's name, rules summary, selected status and Default badge. Choose a preset, then adjust the switches for the current game; edits do not silently modify saved presets. Save as preset creates a new snapshot. Select an unmodified saved preset and choose Set as default to load it automatically next time. Rename and confirmed deletion are available for custom presets; Standard cannot be renamed or deleted. Removing the default restores Standard for future games while preserving the current form's choices. Presets are local device preferences, not shared room settings or account-synced data. Started games retain their own immutable rule snapshot.

Names must be unique ignoring case, nonempty, single-line, and at most 32 characters; up to 20 custom presets are supported. Missing or malformed data falls back safely to Standard. The form waits for defaults before allowing rule edits or game creation, preventing late storage reads from overwriting choices.

## Classic setup

Automatic assignment remains the default. Enable Classic setup for turn-by-turn territory selection and initial reinforcement. The engine randomly chooses the starting player once, using its persisted random stream. Players cycle through the same order, each claiming one unclaimed territory and placing one troop there. Once every territory is claimed, they cycle placing one remaining starting troop on an owned territory until their initial allotments are exhausted. Claims count against that allotment.

The existing totals are 40 troops for two players, 35 for three, 30 for four, 25 for five, 20 for six or seven, and 18 for eight. Classic two-player setup claims all territories without the automatic mode's neutral buffer. All currently supported maps fit these budgets. If Capital Cities is enabled, players choose their fixed capitals after initial reinforcement. Commander placement follows if enabled. The randomly selected starting player takes the first normal turn.

Individual resignation is unavailable during territory claiming and initial reinforcement, because removing players would invalidate fixed starting budgets. Players can still leave the screen and resume. No human choices are made automatically after a disconnect. Computer players make their own legal choices.

## Commanders

- Before ordinary play, each player chooses two different territories they own for their commanders. Computer players choose their own placements automatically.
- A commander is a separate marker, not a troop. Its gold badge and zoomed officer artwork are distinct from soldier, cavalry and cannon troop figures.
- When attacking from a commander's territory, add one to the highest attacking die. When defending its territory, add one to the highest defending die. Six becomes seven, and defenders still win ties.
- A defending commander is removed when its territory is defeated. An attacking commander must move into the conquered territory when its troops occupy it.
- Fortification follows normal owned-route and troop-count rules. Select or deselect Move commander to move it with those troops. A destination cannot contain two commanders.
- A player with no surviving commanders chooses one replacement at the start of their next turn. This restores one commander, not the original pair. Eliminated players cannot replace commanders.

Rules and commander positions are authoritative game state and survive saves/reconnections. Historical games without custom rules retain standard behavior. Settings cannot be changed during an existing game.

## Capital Cities

Each player chooses one owned territory as their fixed capital after troop allocation, before commander placement. At the start of each ordinary turn, receive two additional reinforcement troops only if you still own your original capital. Capturing another player's capital gives no capital bonus; recapturing your own restores yours. Capitals never move, remain marked when conquered, and do not introduce an elimination or victory condition. The option defaults off and cannot change mid-game.

## Tactical deck

The optional independent deck contains 65 cards: 10 Fortresses, 15 Critical Hits, 10 Impervious Defenses, 10 Ambushes 10 Reinforcements and 10 Forced Marches. Starting hands are empty. Older saved tactical games retain their original 55-card deck without Forced March; only newly created tactical games use the versioned 65-card deck. At the normal end-of-turn conquest reward, draw one tactical card in addition to the territory card. Multiple conquests still earn just one of each. Exhausted draw piles reshuffle their discards; deployed fortresses are unavailable until destroyed. If every card is held or deployed, no card is drawn until a discard is available.

- Fortress: during deployment, select an owned territory without a fortress. Add one to its lowest defense die on every roll. Destroy and discard it when conquered. A fortress is a marker, not troops. The deployment phase remains available at zero reinforcement troops when a fortress can still be placed; Finish deploy advances without using it.
- Critical Hit: choose before attacking; set the highest natural attack die to six. A natural six remains six.
- Impervious Defense: choose in the defender's response; set the highest natural defense die to six.
- Ambush: choose before attacking; immediately add two troops to the attacking source. The boosted army can roll the corresponding legal dice count, still capped at three. An attack needs an already eligible source with at least two troops.
- Forced March: once per turn during the attack phase, spend this card to move troops between adjacent friendly territories, leaving at least one behind. It works before or between attacks, but not while a combat response is pending. Optionally move a commander with the troops, provided the destination has no commander. It does not consume normal end-of-turn fortification. A rejected move does not spend the card.
- Reinforce: choose in the defender's response; add two troops to the attacked territory before defense dice are chosen and rolled.

Each side may combine different combat card types in a roll, but may play no more than one of each type. Used combat cards are discarded even when their die replacement would not improve the rolled six. Dice are rolled only after the response: natural dice, six replacement, commander highest-die bonus, then fortress lowest-die bonus. One defending die with a commander and fortress can reach eight. Defenders still win ties.

A defender with any tactical hand receives the same mandatory private response opportunity, including when the only legal option is Continue. A defender without cards or a neutral territory resolves immediately. The attacker cannot answer for the defender. Pending battles, selected attacker cards and consumed-card state persist through save/reconnect and host restart; retries cannot replay troop boosts. Local hotseat uses the private handoff before showing the defender's choices. Spectators see only public counts and cards actually played, never hands or draw order.

Unused tactical cards are discarded on elimination or resignation without revealing their identities; unlike territory cards they are not transferred. Resignation is unavailable during a pending defense response. AI players use their own cards and the same legal response protocol without inspecting opponents' hands.

## Deferred ideas

Secret Objectives is saved as a possible future option, not implemented. Supply Lines and Entrenchment were declined and are not part of these rules.

## Network compatibility

Clients and servers advertise `capture-commanders-v1`, `capture-classic-setup-v1` and `capture-tactical-deck-v1` for the respective options. The existing bounded `supportedCaptureMaps` request capability list carries `commanders-v1`, `classic-setup-v1` and `tactical-deck-v1` alongside map IDs. Capital Cities additionally uses `capture-capital-cities-v1` / `capital-cities-v1`. New 65-card tactical games use `capture-forced-march-v1` / `forced-march-v1`; legacy persisted 55-card games do not require that additional token. These are capability tokens, not selectable maps. A client without this capability cannot create, join, watch or open games using that rule. A new client refuses to enable a custom rule against a server without the capability, rather than silently dropping the rule.

Deployment requires a rebuilt APK, including its embedded Android-host runtime. Ubuntu-hosted LAN games require an updated host runtime too. Source implementation alone does not update installed applications or servers.
