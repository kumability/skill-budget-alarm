# skill-budget-alarm (ﾟДﾟ;)

A Claude Code mod that shows an animated alarm above the prompt when the skill listing goes over its budget and some skill descriptions get cut.

```
╭────────────────────────────────────────────────╮
│ SKILLS OVER BUDGET!   🚨    (ﾟДﾟ;)              │
│ The skill listing is over budget, so some      │
│ skill descriptions are being cut. Turn off …   │
│ [Close]                                        │
╰────────────────────────────────────────────────╯
```

## Why

Claude Code sends Claude a list of the available skills with their descriptions. The list has a budget (`skillListingBudgetFraction`, 1% of the context window by default). When the list goes over it, descriptions are dropped, starting with the skills you use least, and Claude may stop picking those skills. On Claude Code 2.1.348, nothing on screen tells you while you work (checked by forcing a small budget): you only find out from `/doctor` or the debug log. This mod keeps an alarm above the prompt until you close it or fix the cause.

## Install

```
/plugin install skill-budget-alarm --marketplace kumability/skill-budget-alarm
```

Or from a shell:

```
claude plugin install skill-budget-alarm --marketplace kumability/skill-budget-alarm
```

## How it works

- It listens for the skill listing that Claude Code attaches for Claude (`prompt.attachment` of type `skill_listing`), in the main conversation only.
- A listing over budget comes in one of two shapes (checked on 2.1.348): a little over, some descriptions end in `…` and the listing says `This list is shortened`; far over, descriptions are dropped and skills are listed by name only, with no such note. The mod treats both as cut. Skills you set to `"name-only"` yourself are not counted.
- When a full listing is cut, it shows a toast once and a band above the prompt. The siren, the face and the colors change every 0.35 seconds.
- When a later full listing is no longer shortened (after you fix the cause and the listing is sent again, for example after `/clear`), the band goes away by itself.
- Press `Close` to hide the band and stop the animation. It comes back only when a listing is shortened again after one that was not.
- With screen reader mode on, the band does not animate.
- The text follows Claude Code's `language` setting. Without one, it follows `LC_ALL`, `LC_MESSAGES` or `LANG`. It speaks English, Japanese, Chinese (Simplified and Traditional), Korean, Spanish, French, German and Portuguese, and falls back to English.

The check depends on the wording and the shape of the listing on 2.1.348. If a later version changes them, the mod may stay quiet.

## Fixing the cause

- Run `/skill-doctor` to find skills you never use.
- For your own skills, set them to `"name-only"` (listed without a description) or `"off"` in `skillOverrides` in `~/.claude/settings.json`. Plugin skills ignore `skillOverrides` (checked on 2.1.348 with both `"off"` and `"name-only"`): turn the plugin off in `/plugin` instead.
- Or raise `skillListingBudgetFraction` (for example `0.02`). A larger budget costs more tokens every turn.

## License

MIT
