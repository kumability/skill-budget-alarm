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

Claude Code sends Claude a list of the available skills with their descriptions. The list has a budget (`skillListingBudgetFraction`, 1% of the context window by default). When the list goes over it, descriptions are dropped, starting with the skills you use least, and Claude may stop picking those skills. Claude Code reports this in `/doctor`, but nothing on screen tells you while you work. This mod keeps an alarm above the prompt until you close it or fix the cause.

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
- When a full listing contains `This list is shortened`, it shows a toast once and a band above the prompt. The siren, the face and the colors change every 0.35 seconds.
- When a later full listing is no longer shortened (after you fix the cause and the listing is sent again, for example after `/clear`), the band goes away by itself.
- Press `Close` to hide the band and stop the animation. It comes back only when a listing is shortened again after one that was not.
- With screen reader mode on, the band does not animate.
- The text follows Claude Code's `language` setting. Without one, it follows `LC_ALL`, `LC_MESSAGES` or `LANG`. It speaks English, Japanese, Chinese (Simplified and Traditional), Korean, Spanish, French, German and Portuguese, and falls back to English.

The check depends on the wording Claude Code uses for a shortened listing (checked on 2.1.348). If a later version words it differently, the mod stays quiet.

## Fixing the cause

- Run `/skill-doctor` to find skills you never use.
- For your own skills, set them to `"name-only"` (listed without a description) or `"off"` in `skillOverrides` in `~/.claude/settings.json`. Plugin skills are not affected by `skillOverrides`: turn the plugin off in `/plugin` instead.
- Or raise `skillListingBudgetFraction` (for example `0.02`). A larger budget costs more tokens every turn.

## License

MIT
