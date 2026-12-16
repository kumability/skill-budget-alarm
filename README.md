# skill-budget-alarm (ﾟДﾟ;)

A Claude Code mod that shows an animated alarm above the prompt when the skill listing goes over its budget and skill descriptions get shortened.

```
╭──────────────────────────────────────────────╮
│ SKILLS OVER BUDGET!   🚨    (ﾟДﾟ;)            │
│ The skill listing is over budget, so skill … │
│ [Close]                                      │
╰──────────────────────────────────────────────╯
```

## Why

Claude Code sends Claude a list of the available skills with their descriptions. The list has a budget (`skillListingBudgetFraction`, 1% of the context window by default). When the list goes over it, descriptions are shortened, least-used skills first, and Claude may stop picking those skills. Claude Code warns once at startup and in `/doctor`, but the warning is easy to miss. This mod keeps an alarm on screen until you close it.

## Install

```
/plugin install skill-budget-alarm --marketplace kumability/skill-budget-alarm
```

Answer `y` to add the marketplace, then pick a scope.

## How it works

- At the end of each turn, until it finds one, it reads the session transcript and looks at the last `skill_listing` attachment.
- If that attachment contains `This list is shortened`, it shows a toast once and a band above the prompt. The siren, the face and the colors change every 0.35 seconds.
- Press `Close` to hide the band and stop the animation.
- The message follows Claude Code's `language` setting, then `LC_ALL` / `LC_MESSAGES` / `LANG`. It speaks English, Japanese, Chinese, Korean, Spanish, French, German and Portuguese, and falls back to English.

The check depends on how Claude Code writes the transcript (checked on 2.1.348). If a later version writes it differently, the mod stays quiet.

## Fixing the cause

- Turn off skills you don't use with `skillOverrides` in `~/.claude/settings.json` (`"off"`, or `"user-invocable-only"` to keep `/name`).
- Or raise `skillListingBudgetFraction` (for example `0.02`). A larger budget costs more tokens every turn.

## License

MIT
